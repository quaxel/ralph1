import { promises as fs } from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { appendProgress } from "./feature-queue.mjs";
import { toProjectSlug } from "./app-project.mjs";

function shellQuote(value) {
  const safeText = String(value ?? "");
  return `'${safeText.replace(/'/g, `'"'"'`)}'`;
}

function normalizeString(value, fallback = "") {
  if (typeof value !== "string") {
    return fallback;
  }
  const text = value.trim();
  return text || fallback;
}

function normalizeDependsOn(value) {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter((item) => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizeStory(story, index, featurePrefix) {
  const fallbackId = `${featurePrefix}-${index + 1}`;
  const acceptanceCriteria = Array.isArray(story?.acceptance_criteria)
    ? story.acceptance_criteria.filter((item) => typeof item === "string" && item.trim())
    : [];

  return {
    id: normalizeString(story?.id, fallbackId),
    story: normalizeString(story?.story, `Story ${index + 1}`),
    acceptance_criteria: acceptanceCriteria,
    passes: false
  };
}

function normalizeFeature(payload, options = {}) {
  const defaultPriority = Number.isInteger(options.defaultPriority) ? options.defaultPriority : 0;
  const featureName = normalizeString(payload?.feature, options.fallbackFeatureName ?? "Feature");
  const featurePrefix = toProjectSlug(featureName).toUpperCase().replace(/-/g, "_");
  const storiesRaw = Array.isArray(payload?.stories) ? payload.stories : [];
  const stories = storiesRaw.map((story, index) => normalizeStory(story, index, featurePrefix));

  return {
    feature: featureName,
    feature_priority: Number.isInteger(payload?.feature_priority)
      ? payload.feature_priority
      : defaultPriority,
    depends_on: normalizeDependsOn(payload?.depends_on),
    stories
  };
}

function buildPlanningPrompt(brief) {
  return [
    "Generate a Ralph mobile delivery plan from the project brief.",
    "Output ONLY valid JSON, no markdown.",
    "",
    "Required JSON shape:",
    "{",
    '  "project_name": "string",',
    '  "prd": { "feature": "string", "feature_priority": number, "stories": [...] },',
    '  "backlog": [',
    '    { "file_name": "string-without-extension", "feature": "string", "feature_priority": number, "depends_on": ["..."], "stories": [...] }',
    "  ]",
    "}",
    "",
    "Rules:",
    "- `prd` should be a foundation feature with at least 3 actionable stories.",
    "- backlog should have 4 to 8 features with realistic dependencies.",
    "- each story should include `id`, `story`, and `acceptance_criteria`.",
    "- use clear English for file names and IDs.",
    "- do not include fields outside the requested shape.",
    "",
    "Project brief:",
    brief
  ].join("\n");
}

function extractFirstJsonObject(rawText) {
  const text = String(rawText ?? "").trim();
  if (!text) {
    throw new Error("Planner output is empty.");
  }

  try {
    return JSON.parse(text);
  } catch {
    // keep trying other parsing strategies
  }

  const fencedMatch = text.match(/```json\s*([\s\S]*?)```/i) || text.match(/```\s*([\s\S]*?)```/);
  if (fencedMatch) {
    const candidate = fencedMatch[1].trim();
    return JSON.parse(candidate);
  }

  const firstBrace = text.indexOf("{");
  const lastBrace = text.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    const candidate = text.slice(firstBrace, lastBrace + 1);
    return JSON.parse(candidate);
  }

  throw new Error("Planner output does not contain a valid JSON object.");
}

function normalizeGeneratedPayload(payload) {
  if (!payload || typeof payload !== "object") {
    throw new Error("Generated payload must be an object.");
  }

  const projectName = normalizeString(payload.project_name, "Mobile App");
  const prd = normalizeFeature(payload.prd, {
    defaultPriority: 100,
    fallbackFeatureName: "Mobile Foundation"
  });

  if (prd.stories.length === 0) {
    throw new Error("Generated PRD must include at least one story.");
  }

  const backlogRaw = Array.isArray(payload.backlog) ? payload.backlog : [];
  const backlog = backlogRaw.map((item, index) => {
    const fileStem = normalizeString(item?.file_name, toProjectSlug(item?.feature || `feature-${index + 1}`));
    return {
      fileName: `${toProjectSlug(fileStem)}.json`,
      data: normalizeFeature(item, {
        defaultPriority: 50 - index,
        fallbackFeatureName: `Feature ${index + 1}`
      })
    };
  });

  return {
    projectName,
    prd,
    backlog
  };
}

function runCommandWithCapturedOutput(command, options = {}) {
  const cwd = options.cwd ?? process.cwd();
  const input = options.input ?? "";
  const env = {
    ...process.env,
    ...(options.env ?? {})
  };

  return new Promise((resolve, reject) => {
    const child = spawn(command, {
      cwd,
      env,
      shell: true,
      stdio: ["pipe", "pipe", "pipe"]
    });

    const stdoutChunks = [];
    const stderrChunks = [];

    child.stdout.on("data", (chunk) => {
      stdoutChunks.push(chunk);
      process.stdout.write(chunk);
    });

    child.stderr.on("data", (chunk) => {
      stderrChunks.push(chunk);
      process.stderr.write(chunk);
    });

    if (input) {
      child.stdin.write(input);
    }
    child.stdin.end();

    child.on("error", reject);
    child.on("exit", (code) => {
      const stdout = Buffer.concat(stdoutChunks).toString("utf8");
      const stderr = Buffer.concat(stderrChunks).toString("utf8");
      if (code === 0) {
        resolve({ stdout, stderr });
        return;
      }
      reject(new Error(`Planner command failed (${code}): ${command}\n${stderr}`));
    });
  });
}

async function clearDirectoryJsonFiles(directoryPath, keepNames = new Set()) {
  let entries = [];
  try {
    entries = await fs.readdir(directoryPath, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") {
      return;
    }
    throw error;
  }

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) {
      continue;
    }
    if (keepNames.has(entry.name)) {
      continue;
    }
    await fs.unlink(path.join(directoryPath, entry.name));
  }
}

export async function writePlanFromPayload(rootDir, payload) {
  const plansDir = path.join(rootDir, "plans");
  const backlogDir = path.join(plansDir, "backlog");
  const doneDir = path.join(plansDir, "done");
  const agentsDir = path.join(plansDir, "agents");

  await fs.mkdir(backlogDir, { recursive: true });
  await fs.mkdir(doneDir, { recursive: true });

  const normalized = normalizeGeneratedPayload(payload);

  await fs.writeFile(path.join(plansDir, "prd.json"), `${JSON.stringify(normalized.prd, null, 2)}\n`, "utf8");

  const keepBacklogNames = new Set(normalized.backlog.map((item) => item.fileName));
  await clearDirectoryJsonFiles(backlogDir, keepBacklogNames);

  for (const item of normalized.backlog) {
    await fs.writeFile(path.join(backlogDir, item.fileName), `${JSON.stringify(item.data, null, 2)}\n`, "utf8");
  }

  await clearDirectoryJsonFiles(doneDir, new Set(["index.json"]));
  await fs.writeFile(path.join(doneDir, "index.json"), "[]\n", "utf8");

  try {
    await fs.rm(agentsDir, { recursive: true, force: true });
  } catch {
    // ignore cleanup errors
  }

  return {
    projectName: normalized.projectName,
    backlogFiles: normalized.backlog.map((item) => path.join("plans", "backlog", item.fileName)),
    prdPath: path.join("plans", "prd.json")
  };
}

export async function generatePlanFromBrief(rootDir, brief, options = {}) {
  const briefText = normalizeString(brief);
  if (!briefText) {
    throw new Error("Project brief cannot be empty.");
  }

  const fixturePath = normalizeString(options.fixturePath ?? process.env.AUTOPILOT_PLAN_PAYLOAD_FILE);
  let rawOutput = "";

  if (fixturePath) {
    rawOutput = await fs.readFile(path.resolve(rootDir, fixturePath), "utf8");
  } else {
    const planningPrompt = buildPlanningPrompt(briefText);
    const plannerCommand = [
      "codex exec",
      "--dangerously-bypass-approvals-and-sandbox",
      "--skip-git-repo-check",
      `-C ${shellQuote(rootDir)}`,
      "-"
    ].join(" ");

    await appendProgress(rootDir, "Planner: generating plan files from project brief.");
    const response = await runCommandWithCapturedOutput(plannerCommand, {
      cwd: rootDir,
      input: planningPrompt
    });
    rawOutput = response.stdout;
  }

  const parsed = extractFirstJsonObject(rawOutput);
  const result = await writePlanFromPayload(rootDir, parsed);
  await appendProgress(
    rootDir,
    `Planner: plan files generated for ${result.projectName}. PRD=${result.prdPath}; backlog=${result.backlogFiles.length} files.`
  );
  return result;
}

export { extractFirstJsonObject, normalizeGeneratedPayload };
