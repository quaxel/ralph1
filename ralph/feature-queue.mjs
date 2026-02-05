import { promises as fs } from "node:fs";
import path from "node:path";
import {
  appendDoneIndexRecord,
  getDoneFeatureReferences,
  writeDoneIndex
} from "./done-index.mjs";

const PLANS_DIR = "plans";
const BACKLOG_DIR = path.join(PLANS_DIR, "backlog");
const PRD_FILE = path.join(PLANS_DIR, "prd.json");
const DONE_DIR = path.join(PLANS_DIR, "done");
const DONE_INDEX_FILE = path.join(DONE_DIR, "index.json");
const STOP_REPORT_FILE = "STOP_REPORT.md";
const PROGRESS_FILE = "progress.txt";

function normalizeText(value) {
  if (typeof value !== "string") {
    return "";
  }
  return value.trim().toLowerCase();
}

function normalizeReference(value) {
  const text = normalizeText(value);
  if (!text) {
    return "";
  }
  return text.endsWith(".json") ? text.slice(0, -5) : text;
}

function normalizeFileReference(value) {
  const text = normalizeText(value);
  if (!text) {
    return "";
  }
  const base = path.basename(text);
  return base.endsWith(".json") ? base.slice(0, -5) : base;
}

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function readJsonFile(filePath) {
  const raw = await fs.readFile(filePath, "utf8");
  return JSON.parse(raw);
}

async function writeFile(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content, "utf8");
}

function getStories(featureData) {
  if (!featureData || typeof featureData !== "object") {
    return [];
  }
  return Array.isArray(featureData.stories) ? featureData.stories : [];
}

function isStoryPending(story) {
  if (!story || typeof story !== "object") {
    return true;
  }
  if (story.done === true || story.passes === true) {
    return false;
  }
  if (story.done === false || story.passes === false) {
    return true;
  }
  return true;
}

function getPendingStories(featureData) {
  return getStories(featureData).filter(isStoryPending);
}

function getDependsOn(featureData) {
  if (!featureData || typeof featureData !== "object") {
    return [];
  }
  if (!Array.isArray(featureData.depends_on)) {
    return [];
  }
  return featureData.depends_on
    .filter((item) => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
}

function getFeatureName(featureData, fallbackName) {
  if (featureData && typeof featureData.feature === "string" && featureData.feature.trim()) {
    return featureData.feature.trim();
  }
  return fallbackName;
}

function getFeaturePriority(featureData, isPrdFeature) {
  if (featureData && Number.isInteger(featureData.feature_priority)) {
    return featureData.feature_priority;
  }
  return isPrdFeature ? -1 : 0;
}

function timestampForFilename(date = new Date()) {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

async function listCandidateFiles(rootDir) {
  const files = [];
  const prdPath = path.join(rootDir, PRD_FILE);
  if (await fileExists(prdPath)) {
    files.push(prdPath);
  }

  const backlogPath = path.join(rootDir, BACKLOG_DIR);
  try {
    const backlogEntries = await fs.readdir(backlogPath, { withFileTypes: true });
    for (const entry of backlogEntries) {
      if (entry.isFile() && entry.name.endsWith(".json")) {
        files.push(path.join(backlogPath, entry.name));
      }
    }
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw error;
    }
  }

  files.sort((a, b) => a.localeCompare(b));
  return files;
}

async function ensureDoneIndexExists(rootDir) {
  const doneDir = path.join(rootDir, DONE_DIR);
  await fs.mkdir(doneDir, { recursive: true });
  const doneIndexPath = path.join(rootDir, DONE_INDEX_FILE);
  if (!(await fileExists(doneIndexPath))) {
    await writeDoneIndex(rootDir, []);
  }
}

async function archiveCompletedFeature(rootDir, featureRecord) {
  const doneDir = path.join(rootDir, DONE_DIR);
  await fs.mkdir(doneDir, { recursive: true });

  const originalFilename = path.basename(featureRecord.filePath);
  const doneAt = new Date().toISOString();
  const basePrefix = `${timestampForFilename(new Date())}_${originalFilename}`;
  let targetName = basePrefix;
  let counter = 1;
  let targetPath = path.join(doneDir, targetName);

  while (await fileExists(targetPath)) {
    const stem = path.basename(originalFilename, ".json");
    targetName = `${timestampForFilename(new Date())}_${stem}_${counter}.json`;
    targetPath = path.join(doneDir, targetName);
    counter += 1;
  }

  await fs.rename(featureRecord.filePath, targetPath);
  await appendDoneIndexRecord(rootDir, {
    done_feature_name: featureRecord.featureName,
    original_filename: originalFilename,
    done_at: doneAt
  });

  return targetPath;
}

function resolveDependency(dep, lookups) {
  const normalizedDep = normalizeReference(dep);
  const normalizedDepFile = normalizeFileReference(dep);

  if (
    (normalizedDep && lookups.doneReferences.has(normalizedDep)) ||
    (normalizedDepFile && lookups.doneReferences.has(normalizedDepFile))
  ) {
    return { status: "satisfied" };
  }

  const activeMatch =
    lookups.activeByFeatureName.get(normalizedDep) ||
    lookups.activeByFileName.get(normalizedDepFile);

  if (activeMatch) {
    return {
      status: "not_done",
      reason: `${activeMatch.featureName} (${activeMatch.fileName})`
    };
  }

  return { status: "missing" };
}

function formatBlockedSummary(blockedFeatures) {
  const generatedAt = new Date().toISOString();
  const lines = [];
  lines.push("# STOP REPORT");
  lines.push(`Generated at: ${generatedAt}`);
  lines.push("");
  lines.push("No eligible features found. Pending features are blocked by dependencies.");
  lines.push("");
  lines.push("## Blocked features");

  for (const blocked of blockedFeatures) {
    const depsText = blocked.dependsOn.length ? blocked.dependsOn.join(", ") : "(none)";
    const missingText = blocked.missing.length ? blocked.missing.join(", ") : "(none)";
    const notDoneText = blocked.notDone.length ? blocked.notDone.join(", ") : "(none)";
    lines.push(`- ${blocked.featureName} (${blocked.fileName})`);
    lines.push(`  depends_on: ${depsText}`);
    lines.push(`  missing dependencies: ${missingText}`);
    lines.push(`  not done yet: ${notDoneText}`);
  }

  return lines.join("\n");
}

export async function appendProgress(rootDir, summary) {
  const progressPath = path.join(rootDir, PROGRESS_FILE);
  const stampedSummary = `[${new Date().toISOString()}] ${summary}\n`;
  await fs.appendFile(progressPath, stampedSummary, "utf8");
}

function toFeatureRecord(rootDir, filePath, featureData) {
  const fileName = path.basename(filePath);
  const fileStem = path.basename(filePath, ".json");
  const relativePath = path.relative(rootDir, filePath).split(path.sep).join("/");
  const isPrdFeature = relativePath === PRD_FILE;
  const featureName = getFeatureName(featureData, fileStem);
  const pendingStories = getPendingStories(featureData);
  const dependsOn = getDependsOn(featureData);

  return {
    filePath,
    relativePath,
    fileName,
    fileStem,
    featureName,
    featureData,
    dependsOn,
    pendingStories,
    pendingStoryCount: pendingStories.length,
    featurePriority: getFeaturePriority(featureData, isPrdFeature),
    markedDone: featureData?.done === true
  };
}

function buildLookups(activeFeatures, doneReferences) {
  const activeByFeatureName = new Map();
  const activeByFileName = new Map();
  for (const feature of activeFeatures) {
    activeByFeatureName.set(normalizeReference(feature.featureName), feature);
    activeByFileName.set(normalizeFileReference(feature.fileName), feature);
    activeByFileName.set(normalizeFileReference(feature.fileStem), feature);
  }
  return {
    activeByFeatureName,
    activeByFileName,
    doneReferences
  };
}

function compareEligible(a, b) {
  if (a.featurePriority !== b.featurePriority) {
    return b.featurePriority - a.featurePriority;
  }
  return a.fileName.localeCompare(b.fileName);
}

export async function selectNextFeature(options = {}) {
  const rootDir = options.rootDir ?? process.cwd();
  await fs.mkdir(path.join(rootDir, PLANS_DIR), { recursive: true });
  await fs.mkdir(path.join(rootDir, BACKLOG_DIR), { recursive: true });
  await ensureDoneIndexExists(rootDir);

  const candidates = await listCandidateFiles(rootDir);
  const activePendingFeatures = [];
  const archivedFeatures = [];

  for (const candidatePath of candidates) {
    const payload = await readJsonFile(candidatePath);
    const feature = toFeatureRecord(rootDir, candidatePath, payload);
    const isCompleted = feature.markedDone || feature.pendingStoryCount === 0;
    if (isCompleted) {
      const donePath = await archiveCompletedFeature(rootDir, feature);
      archivedFeatures.push({
        featureName: feature.featureName,
        originalFileName: feature.fileName,
        donePath
      });
      continue;
    }
    activePendingFeatures.push(feature);
  }

  const { references: doneReferences } = await getDoneFeatureReferences(rootDir);
  const lookups = buildLookups(activePendingFeatures, doneReferences);

  const eligible = [];
  const blocked = [];

  for (const feature of activePendingFeatures) {
    const missing = [];
    const notDone = [];
    for (const dep of feature.dependsOn) {
      const resolution = resolveDependency(dep, lookups);
      if (resolution.status === "missing") {
        missing.push(dep);
      } else if (resolution.status === "not_done") {
        notDone.push(`${dep} -> ${resolution.reason}`);
      }
    }

    if (missing.length === 0 && notDone.length === 0) {
      eligible.push(feature);
    } else {
      blocked.push({
        featureName: feature.featureName,
        fileName: feature.fileName,
        dependsOn: feature.dependsOn,
        missing,
        notDone
      });
    }
  }

  eligible.sort(compareEligible);

  if (eligible.length > 0) {
    const selected = eligible[0];
    return {
      status: "run",
      selection: {
        filePath: selected.filePath,
        relativePath: selected.relativePath,
        fileName: selected.fileName,
        featureName: selected.featureName,
        featurePriority: selected.featurePriority,
        dependsOn: selected.dependsOn,
        pendingStoryCount: selected.pendingStoryCount,
        featureData: selected.featureData
      },
      stats: {
        eligibleCount: eligible.length,
        blockedCount: blocked.length,
        archivedCount: archivedFeatures.length
      }
    };
  }

  if (blocked.length > 0) {
    const report = formatBlockedSummary(blocked);
    const reportPath = path.join(rootDir, STOP_REPORT_FILE);
    await writeFile(reportPath, `${report}\n`);
    await appendProgress(
      rootDir,
      `STOP: blocked features detected.\n${report.replace(/^# STOP REPORT\n?/, "")}`
    );
    return {
      status: "stop",
      reportPath,
      blocked
    };
  }

  await appendProgress(rootDir, "No pending features remain.");
  return {
    status: "idle",
    archivedFeatures
  };
}
