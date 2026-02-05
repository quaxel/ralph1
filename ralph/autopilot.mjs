import { promises as fs } from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import { buildCodexPrompt } from "./codex-prompt.mjs";
import { writeFeatureAgentsFile } from "./feature-agent-file.mjs";
import { appendProgress, selectNextFeature } from "./feature-queue.mjs";
import { ensureAppProjectRepo, resolveAppProjectContext } from "./app-project.mjs";

const CURRENT_PROMPT_FILE = "CURRENT_PROMPT.md";

function readPositiveInt(value, fallbackValue) {
  const parsed = Number.parseInt(value ?? "", 10);
  if (Number.isNaN(parsed) || parsed < 1) {
    return fallbackValue;
  }
  return parsed;
}

function formatParseErrorSummary(parseErrors = []) {
  if (!Array.isArray(parseErrors) || parseErrors.length === 0) {
    return "";
  }
  return parseErrors.map((item) => `${item.file}: ${item.message}`).join(" | ");
}

function shellQuote(value) {
  const safeText = String(value ?? "");
  return `'${safeText.replace(/'/g, `'"'"'`)}'`;
}

function buildDefaultAgentCommand(projectDir, rootDir) {
  return [
    "codex exec",
    "--dangerously-bypass-approvals-and-sandbox",
    "--skip-git-repo-check",
    `-C ${shellQuote(projectDir)}`,
    `--add-dir ${shellQuote(rootDir)}`,
    "-"
  ].join(" ");
}

function buildAutopilotPrompt(basePrompt, meta) {
  const instructionLines = [
    "You are running inside Ralph autopilot.",
    `Iteration: ${meta.iteration}/${meta.maxIterations}`,
    `Application project: ${meta.projectName}`,
    `Application repository path: ${meta.projectDir}`,
    `Pipeline repository path: ${meta.pipelineRoot}`,
    `Plan file to update: ${meta.planFilePath}`,
    "",
    "Hard requirements:",
    "- Implement only the pending stories listed below for the selected feature.",
    "- Code changes for the app must be done inside the application repository path.",
    "- Update story completion fields (`passes` or `done`) in the source plan file when criteria are met.",
    "- Do not edit any `depends_on` field values.",
    "- Run relevant tests/checks after code changes.",
    "- Keep changes scoped and production-ready.",
    "",
    "Selected feature prompt:",
    ""
  ];

  return `${instructionLines.join("\n")}${basePrompt}\n`;
}

export function runShellCommand(command, options = {}) {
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
      stdio: ["pipe", "inherit", "inherit"]
    });

    if (input) {
      child.stdin.write(input);
    }
    child.stdin.end();

    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(new Error(`Command failed (${code}): ${command}`));
    });
  });
}

export async function runAutopilot(rootDir = process.cwd()) {
  const maxIterations = readPositiveInt(process.env.AUTOPILOT_ITERATIONS, 1);
  const verifyEnabled = process.env.AUTOPILOT_VERIFY !== "0";
  const verifyCommand = (process.env.AUTOPILOT_VERIFY_CMD ?? "npm test").trim();
  const dryRun = process.env.AUTOPILOT_DRY_RUN === "1";
  const agentCommandOverride = (process.env.AUTOPILOT_AGENT_CMD ?? "").trim();

  for (let iteration = 1; iteration <= maxIterations; iteration += 1) {
    const result = await selectNextFeature({ rootDir });

    if (Array.isArray(result.parseErrors) && result.parseErrors.length > 0) {
      await appendProgress(
        rootDir,
        `Autopilot iteration ${iteration}: skipped invalid plan file(s): ${formatParseErrorSummary(result.parseErrors)}`
      );
    }

    if (result.status === "stop") {
      await appendProgress(rootDir, `Autopilot iteration ${iteration}: stopped due to blocked dependencies.`);
      process.stdout.write("[autopilot] stopped: blocked dependencies\n");
      return;
    }

    if (result.status === "idle") {
      await appendProgress(rootDir, `Autopilot iteration ${iteration}: idle, no pending feature.`);
      process.stdout.write("[autopilot] idle: no pending feature\n");
      return;
    }

    const projectContext = await resolveAppProjectContext({
      rootDir,
      selection: result.selection,
      env: process.env
    });

    const projectSetup = await ensureAppProjectRepo({
      rootDir,
      projectName: projectContext.projectName,
      projectDir: projectContext.projectDir,
      runCommand: runShellCommand
    });

    await appendProgress(
      rootDir,
      `Autopilot iteration ${iteration}: app project ${projectSetup.initialized ? "initialized" : "reused"} at ${projectContext.projectDir}.`
    );

    const prompt = buildCodexPrompt(result.selection);
    const promptPath = path.join(rootDir, CURRENT_PROMPT_FILE);
    await fs.writeFile(promptPath, `${prompt}\n`, "utf8");
    const agentsPath = await writeFeatureAgentsFile(rootDir, result.selection);
    await appendProgress(
      rootDir,
      `Autopilot iteration ${iteration}: selected feature ${result.selection.featureName} (${result.selection.fileName}); agents file: ${path.relative(rootDir, agentsPath)}.`
    );

    const autopilotPrompt = buildAutopilotPrompt(prompt, {
      iteration,
      maxIterations,
      projectName: projectContext.projectName,
      projectDir: projectContext.projectDir,
      pipelineRoot: rootDir,
      planFilePath: path.join(rootDir, result.selection.relativePath)
    });

    if (dryRun) {
      await appendProgress(rootDir, `Autopilot iteration ${iteration}: dry-run enabled, agent execution skipped.`);
      process.stdout.write("[autopilot] dry-run: skipped agent execution\n");
      continue;
    }

    const effectiveAgentCommand =
      agentCommandOverride || buildDefaultAgentCommand(projectContext.projectDir, rootDir);

    process.stdout.write(`[autopilot] running agent command for ${result.selection.featureName}\n`);
    await runShellCommand(effectiveAgentCommand, {
      cwd: rootDir,
      input: autopilotPrompt
    });
    await appendProgress(rootDir, `Autopilot iteration ${iteration}: agent command completed.`);

    if (verifyEnabled && verifyCommand) {
      process.stdout.write(`[autopilot] running verify command: ${verifyCommand}\n`);
      await runShellCommand(verifyCommand, { cwd: projectContext.projectDir });
      await appendProgress(rootDir, `Autopilot iteration ${iteration}: verify command passed (${verifyCommand}).`);
    }
  }
}

function isMainModule() {
  if (!process.argv[1]) {
    return false;
  }
  return import.meta.url === pathToFileURL(process.argv[1]).href;
}

if (isMainModule()) {
  runAutopilot(process.cwd()).catch(async (error) => {
    const message = error && error.stack ? error.stack : String(error);
    await appendProgress(process.cwd(), `ERROR: ${message}`);
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  });
}
