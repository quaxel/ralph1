import { promises as fs } from "node:fs";
import path from "node:path";
import { buildCodexPrompt } from "./codex-prompt.mjs";
import { writeFeatureAgentsFile } from "./feature-agent-file.mjs";
import { appendProgress, selectNextFeature } from "./feature-queue.mjs";

const CURRENT_PROMPT_FILE = "CURRENT_PROMPT.md";

function readMaxIterations() {
  const raw = process.env.MAX_ITERATIONS ?? "1";
  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed) || parsed < 1) {
    return 1;
  }
  return parsed;
}

function formatParseErrorSummary(parseErrors = []) {
  if (!Array.isArray(parseErrors) || parseErrors.length === 0) {
    return "";
  }
  return parseErrors.map((item) => `${item.file}: ${item.message}`).join(" | ");
}

async function runPipeline(rootDir) {
  const maxIterations = readMaxIterations();

  for (let iteration = 1; iteration <= maxIterations; iteration += 1) {
    const result = await selectNextFeature({ rootDir });
    if (Array.isArray(result.parseErrors) && result.parseErrors.length > 0) {
      await appendProgress(
        rootDir,
        `Iteration ${iteration}: skipped invalid plan file(s): ${formatParseErrorSummary(result.parseErrors)}`
      );
    }

    if (result.status === "run") {
      const prompt = buildCodexPrompt(result.selection);
      const promptPath = path.join(rootDir, CURRENT_PROMPT_FILE);
      await fs.writeFile(promptPath, `${prompt}\n`, "utf8");
      const agentsPath = await writeFeatureAgentsFile(rootDir, result.selection);
      await appendProgress(
        rootDir,
        `Iteration ${iteration}: selected feature ${result.selection.featureName} (${result.selection.fileName}); agents file: ${path.relative(rootDir, agentsPath)}.`
      );
      return;
    }

    if (result.status === "stop") {
      await appendProgress(rootDir, `Iteration ${iteration}: stopped due to blocked dependencies.`);
      return;
    }

    if (result.status === "idle") {
      await appendProgress(rootDir, `Iteration ${iteration}: idle, no pending feature.`);
      return;
    }
  }
}

runPipeline(process.cwd()).catch(async (error) => {
  const message = error && error.stack ? error.stack : String(error);
  await appendProgress(process.cwd(), `ERROR: ${message}`);
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
