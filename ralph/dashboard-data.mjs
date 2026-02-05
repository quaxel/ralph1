import { promises as fs } from "node:fs";
import path from "node:path";
import {
  addReferenceKeys as addReferenceKeysCore,
  buildFeatureRecord as buildFeatureRecordCore,
  buildLookups as buildLookupsCore,
  compareEligible as compareEligibleCore,
  normalizeText as normalizeTextCore,
  resolveDependency as resolveDependencyCore,
  toSlug as toSlugCore
} from "./pipeline-core.mjs";

const PLANS_DIR = "plans";
const BACKLOG_DIR = path.join(PLANS_DIR, "backlog");
const PRD_FILE = path.join(PLANS_DIR, "prd.json");
const DONE_DIR = path.join(PLANS_DIR, "done");
const DONE_INDEX_FILE = path.join(DONE_DIR, "index.json");
const AGENTS_DIR = path.join(PLANS_DIR, "agents");
const CURRENT_PROMPT_FILE = "CURRENT_PROMPT.md";
const PROGRESS_FILE = "progress.txt";
const STOP_REPORT_FILE = "STOP_REPORT.md";

function toSlug(value) {
  return toSlugCore(value);
}

function normalizeText(value) {
  return normalizeTextCore(value);
}

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function readTextFile(filePath) {
  try {
    return await fs.readFile(filePath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") {
      return "";
    }
    throw error;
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

function addReferenceKeys(set, value) {
  addReferenceKeysCore(set, value);
}

function parseDoneTimestampFromFilename(fileName) {
  const firstPart = fileName.split("_")[0] || "";
  if (!/^\d{8}T\d{6}Z$/.test(firstPart)) {
    return "";
  }
  const year = firstPart.slice(0, 4);
  const month = firstPart.slice(4, 6);
  const day = firstPart.slice(6, 8);
  const hour = firstPart.slice(9, 11);
  const minute = firstPart.slice(11, 13);
  const second = firstPart.slice(13, 15);
  return `${year}-${month}-${day}T${hour}:${minute}:${second}Z`;
}

function inferOriginalFilename(doneFileName) {
  const underscoreIndex = doneFileName.indexOf("_");
  if (underscoreIndex === -1) {
    return doneFileName;
  }
  return doneFileName.slice(underscoreIndex + 1);
}

async function listJsonFiles(dirPath) {
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b));
  } catch (error) {
    if (error.code === "ENOENT") {
      return [];
    }
    throw error;
  }
}

function resolveDependency(dep, lookups) {
  return resolveDependencyCore(dep, lookups);
}

function compareEligible(a, b) {
  return compareEligibleCore(a, b);
}

function buildLookups(activeFeatures, doneReferences) {
  return buildLookupsCore(activeFeatures, doneReferences);
}

async function loadFeatures(rootDir) {
  const errors = [];
  const features = [];
  const prdPath = path.join(rootDir, PRD_FILE);
  if (await fileExists(prdPath)) {
    const { data, error } = await readJsonSafely(prdPath);
    if (error) {
      errors.push({ file: PRD_FILE, message: error.message });
    } else if (data) {
      features.push({ filePath: prdPath, data, isPrd: true });
    }
  }

  const backlogPath = path.join(rootDir, BACKLOG_DIR);
  const backlogFiles = await listJsonFiles(backlogPath);
  for (const fileName of backlogFiles) {
    const filePath = path.join(backlogPath, fileName);
    const { data, error } = await readJsonSafely(filePath);
    if (error) {
      errors.push({ file: path.join(BACKLOG_DIR, fileName), message: error.message });
    } else if (data) {
      features.push({ filePath, data, isPrd: false });
    }
  }

  return { features, errors };
}

async function loadDoneRecords(rootDir) {
  const doneErrors = [];
  const doneRecords = [];
  const doneReferences = new Set();
  let doneIndexMissing = false;
  let doneIndexInvalid = false;

  const indexPath = path.join(rootDir, DONE_INDEX_FILE);
  const indexResult = await readJsonSafely(indexPath);
  if (indexResult.error) {
    doneIndexInvalid = true;
    doneErrors.push({ file: DONE_INDEX_FILE, message: indexResult.error.message });
  }
  if (!indexResult.data) {
    doneIndexMissing = true;
  }

  const indexRecords = Array.isArray(indexResult.data) ? indexResult.data : [];
  for (const record of indexRecords) {
    const safeRecord = {
      done_feature_name: record?.done_feature_name ?? "",
      original_filename: record?.original_filename ?? "",
      done_at: record?.done_at ?? ""
    };
    doneRecords.push({
      ...safeRecord,
      source: "index"
    });
    addReferenceKeys(doneReferences, safeRecord.done_feature_name);
    addReferenceKeys(doneReferences, safeRecord.original_filename);
  }

  const doneDir = path.join(rootDir, DONE_DIR);
  const doneFiles = await listJsonFiles(doneDir);
  for (const doneFileName of doneFiles) {
    if (doneFileName === "index.json") {
      continue;
    }
    const doneFilePath = path.join(doneDir, doneFileName);
    const inferredOriginalFilename = inferOriginalFilename(doneFileName);
    const doneAt = parseDoneTimestampFromFilename(doneFileName);
    const fallbackFeatureName = path.basename(inferredOriginalFilename, ".json");
    let parsedFeatureName = fallbackFeatureName;

    const { data, error } = await readJsonSafely(doneFilePath);
    if (error) {
      doneErrors.push({ file: path.join(DONE_DIR, doneFileName), message: error.message });
    }
    if (data && typeof data.feature === "string" && data.feature.trim()) {
      parsedFeatureName = data.feature.trim();
    }

    addReferenceKeys(doneReferences, doneFileName);
    addReferenceKeys(doneReferences, inferredOriginalFilename);
    addReferenceKeys(doneReferences, fallbackFeatureName);
    addReferenceKeys(doneReferences, parsedFeatureName);

    const hasRecord = doneRecords.some((record) => {
      return (
        normalizeText(record.original_filename) ===
          normalizeText(inferredOriginalFilename) &&
        normalizeText(record.done_feature_name) === normalizeText(parsedFeatureName)
      );
    });

    if (!hasRecord) {
      doneRecords.push({
        done_feature_name: parsedFeatureName,
        original_filename: inferredOriginalFilename,
        done_at: doneAt,
        source: "file"
      });
    }
  }

  doneRecords.sort((a, b) => (b.done_at || "").localeCompare(a.done_at || ""));

  return {
    doneRecords,
    doneReferences,
    doneErrors,
    doneIndexMissing,
    doneIndexInvalid
  };
}

async function loadAgents(rootDir) {
  const agentsPath = path.join(rootDir, AGENTS_DIR);
  try {
    const entries = await fs.readdir(agentsPath, { withFileTypes: true });
    const agents = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) {
        continue;
      }
      const agentFile = path.join(agentsPath, entry.name, "AGENTS.md");
      if (await fileExists(agentFile)) {
        const stats = await fs.stat(agentFile);
        agents.push({
          name: entry.name,
          file: path.join(AGENTS_DIR, entry.name, "AGENTS.md"),
          updatedAt: stats.mtime.toISOString()
        });
      }
    }
    agents.sort((a, b) => a.name.localeCompare(b.name));
    return agents;
  } catch (error) {
    if (error.code === "ENOENT") {
      return [];
    }
    throw error;
  }
}

function parseProgressLines(content, limit = 50) {
  if (!content) {
    return [];
  }
  const lines = content.trim().split("\n");
  const entries = [];
  for (const line of lines) {
    const match = line.match(/^\[(.+?)\]\s+(.*)$/);
    if (match) {
      entries.push({
        timestamp: match[1],
        message: match[2],
        type: classifyProgressMessage(match[2])
      });
    }
  }
  return entries.slice(-limit);
}

function classifyProgressMessage(message) {
  const text = normalizeText(message);
  if (text.includes("error")) {
    return "error";
  }
  if (text.includes("stop")) {
    return "stop";
  }
  if (text.includes("idle")) {
    return "idle";
  }
  if (text.includes("selected feature")) {
    return "run";
  }
  return "info";
}

function buildTextSummary(data) {
  const lines = [];
  lines.push("Ralph Pipeline Dashboard");
  lines.push(`Generated: ${data.generatedAt}`);
  lines.push("");
  lines.push("Overview");
  lines.push(`- Eligible: ${data.overview.eligibleCount}`);
  lines.push(`- Blocked: ${data.overview.blockedCount}`);
  lines.push(`- Done: ${data.overview.doneCount}`);
  lines.push(`- Last run: ${data.overview.lastRunAt || "unknown"}`);
  if (data.overview.selectedFeature) {
    lines.push(
      `- Selected: ${data.overview.selectedFeature.featureName} (${data.overview.selectedFeature.fileName})`
    );
  }
  if (data.overview.warnings.length > 0) {
    lines.push(`- Warnings: ${data.overview.warnings.join(", ")}`);
  }
  lines.push("");
  lines.push("Queue");
  for (const feature of data.queue.eligible) {
    lines.push(
      `- ${feature.featureName} (${feature.fileName}) priority=${feature.featurePriority} pending=${feature.pendingStoryCount}`
    );
  }
  if (data.queue.eligible.length === 0) {
    lines.push("- (none)");
  }
  lines.push("");
  lines.push("Blocked");
  for (const blocked of data.blocked.items) {
    lines.push(`- ${blocked.featureName} (${blocked.fileName})`);
    lines.push(`  depends_on: ${blocked.dependsOn.join(", ") || "(none)"}`);
    lines.push(`  missing: ${blocked.missing.join(", ") || "(none)"}`);
    lines.push(`  not_done: ${blocked.notDone.join(", ") || "(none)"}`);
  }
  if (data.blocked.items.length === 0) {
    lines.push("- (none)");
  }
  lines.push("");
  lines.push("Done");
  for (const record of data.done.items) {
    lines.push(
      `- ${record.done_feature_name} (${record.original_filename}) at ${record.done_at || "unknown"}`
    );
  }
  if (data.done.items.length === 0) {
    lines.push("- (none)");
  }
  lines.push("");
  lines.push("Timeline");
  for (const entry of data.timeline.items) {
    lines.push(`- [${entry.type}] ${entry.timestamp} ${entry.message}`);
  }
  if (data.timeline.items.length === 0) {
    lines.push("- (none)");
  }
  return lines.join("\n");
}

export async function loadDashboardData(options = {}) {
  const rootDir = options.rootDir ?? process.cwd();
  const timelineLimit = Number.isInteger(options.timelineLimit)
    ? options.timelineLimit
    : 50;

  const { features, errors: featureErrors } = await loadFeatures(rootDir);
  const doneState = await loadDoneRecords(rootDir);

  const featureRecords = features.map((feature) =>
    buildFeatureRecordCore({
      rootDir,
      filePath: feature.filePath,
      featureData: feature.data,
      isPrdFeature: feature.isPrd
    })
  );

  const activePending = featureRecords.filter((feature) => !feature.isDone);
  const lookups = buildLookups(activePending, doneState.doneReferences);

  const eligible = [];
  const blocked = [];
  for (const feature of activePending) {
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
  const selected = eligible[0] ?? null;

  const progressContent = await readTextFile(path.join(rootDir, PROGRESS_FILE));
  const timelineItems = parseProgressLines(progressContent, timelineLimit);
  const lastRunAt = timelineItems.length ? timelineItems[timelineItems.length - 1].timestamp : "";

  const currentPrompt = await readTextFile(path.join(rootDir, CURRENT_PROMPT_FILE));
  const promptSummary = currentPrompt
    ? currentPrompt.split("\n").slice(0, 12).join("\n")
    : "";

  const stopReport = await readTextFile(path.join(rootDir, STOP_REPORT_FILE));
  const agents = await loadAgents(rootDir);
  const selectedAgentSlug = selected ? toSlug(selected.featureName || selected.fileName) : "";
  const selectedAgent = selectedAgentSlug
    ? agents.find((agent) => agent.name === selectedAgentSlug)
    : null;

  const warnings = [];
  const now = Date.now();
  if (lastRunAt) {
    const lastRunTime = Date.parse(lastRunAt);
    if (!Number.isNaN(lastRunTime) && now - lastRunTime > 24 * 60 * 60 * 1000) {
      warnings.push("stale_progress");
    }
  }
  if (eligible.length === 0 && blocked.length > 0) {
    warnings.push("blocked_queue");
  }
  if (doneState.doneIndexInvalid) {
    warnings.push("done_index_invalid");
  }

  const errors = [...featureErrors, ...doneState.doneErrors];
  const data = {
    meta: {
      rootDir
    },
    generatedAt: new Date().toISOString(),
    overview: {
      eligibleCount: eligible.length,
      blockedCount: blocked.length,
      doneCount: doneState.doneRecords.length,
      lastRunAt,
      selectedFeature: selected
        ? {
            featureName: selected.featureName,
            fileName: selected.fileName,
            featurePriority: selected.featurePriority,
            dependsOn: selected.dependsOn,
            pendingStoryCount: selected.pendingStoryCount,
            isPrd: selected.isPrd
          }
        : null,
      warnings
    },
    queue: {
      rule: "feature_priority DESC, filename ASC (prd.json defaults to -1)",
      selected,
      eligible
    },
    blocked: {
      items: blocked
    },
    done: {
      items: doneState.doneRecords,
      indexMissing: doneState.doneIndexMissing,
      indexInvalid: doneState.doneIndexInvalid
    },
    timeline: {
      items: timelineItems
    },
    files: {
      rootDir,
      currentPromptSummary: promptSummary,
      stopReportSummary: stopReport ? stopReport.split("\n").slice(0, 12).join("\n") : "",
      agents,
      selectedAgent: selectedAgent
        ? {
            name: selectedAgent.name,
            file: selectedAgent.file,
            updatedAt: selectedAgent.updatedAt
          }
        : null
    },
    errors
  };

  return { data, textSummary: buildTextSummary(data) };
}
