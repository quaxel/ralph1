import { promises as fs } from "node:fs";
import path from "node:path";
import {
  appendDoneIndexRecord,
  getDoneFeatureReferences,
  writeDoneIndex
} from "./done-index.mjs";
import {
  buildFeatureRecord,
  buildLookups,
  compareEligible,
  resolveDependency
} from "./pipeline-core.mjs";

const PLANS_DIR = "plans";
const BACKLOG_DIR = path.join(PLANS_DIR, "backlog");
const PRD_FILE = path.join(PLANS_DIR, "prd.json");
const DONE_DIR = path.join(PLANS_DIR, "done");
const DONE_INDEX_FILE = path.join(DONE_DIR, "index.json");
const STOP_REPORT_FILE = "STOP_REPORT.md";
const PROGRESS_FILE = "progress.txt";

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function readJsonSafely(filePath) {
  try {
    const raw = await fs.readFile(filePath, "utf8");
    return { data: JSON.parse(raw), error: null };
  } catch (error) {
    if (error.code === "ENOENT") {
      return { data: null, error: null };
    }
    return { data: null, error };
  }
}

async function writeFile(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content, "utf8");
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

function formatBlockedSummary(blockedFeatures, parseErrors = []) {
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

  if (parseErrors.length > 0) {
    lines.push("");
    lines.push("## Parse errors (ignored)");
    for (const error of parseErrors) {
      lines.push(`- ${error.file}: ${error.message}`);
    }
  }

  return lines.join("\n");
}

export async function appendProgress(rootDir, summary) {
  const progressPath = path.join(rootDir, PROGRESS_FILE);
  const stampedSummary = `[${new Date().toISOString()}] ${summary}\n`;
  await fs.appendFile(progressPath, stampedSummary, "utf8");
}

export async function selectNextFeature(options = {}) {
  const rootDir = options.rootDir ?? process.cwd();
  await fs.mkdir(path.join(rootDir, PLANS_DIR), { recursive: true });
  await fs.mkdir(path.join(rootDir, BACKLOG_DIR), { recursive: true });
  await ensureDoneIndexExists(rootDir);

  const candidates = await listCandidateFiles(rootDir);
  const parseErrors = [];
  const activePendingFeatures = [];
  const archivedFeatures = [];

  for (const candidatePath of candidates) {
    const relativeFile = path.relative(rootDir, candidatePath).split(path.sep).join("/");
    const { data, error } = await readJsonSafely(candidatePath);

    if (error) {
      parseErrors.push({ file: relativeFile, message: error.message });
      continue;
    }
    if (!data || typeof data !== "object") {
      parseErrors.push({ file: relativeFile, message: "Invalid feature payload." });
      continue;
    }

    const feature = buildFeatureRecord({
      rootDir,
      filePath: candidatePath,
      featureData: data
    });
    if (feature.isDone) {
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
      },
      parseErrors
    };
  }

  if (blocked.length > 0) {
    const report = formatBlockedSummary(blocked, parseErrors);
    const reportPath = path.join(rootDir, STOP_REPORT_FILE);
    await writeFile(reportPath, `${report}\n`);
    await appendProgress(
      rootDir,
      `STOP: blocked features detected.\n${report.replace(/^# STOP REPORT\n?/, "")}`
    );
    return {
      status: "stop",
      reportPath,
      blocked,
      parseErrors
    };
  }

  await appendProgress(rootDir, "No pending features remain.");
  return {
    status: "idle",
    archivedFeatures,
    parseErrors
  };
}
