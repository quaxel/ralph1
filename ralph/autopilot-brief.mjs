import { runAutopilot } from "./autopilot.mjs";
import { generatePlanFromBrief } from "./brief-planner.mjs";

function readBriefFromArgsOrEnv(argv, env) {
  const cliBrief = argv.join(" ").trim();
  if (cliBrief) {
    return cliBrief;
  }
  const envBrief = String(env.AUTOPILOT_BRIEF ?? "").trim();
  if (envBrief) {
    return envBrief;
  }
  return "";
}

async function main() {
  const rootDir = process.cwd();
  const brief = readBriefFromArgsOrEnv(process.argv.slice(2), process.env);

  if (!brief) {
    throw new Error(
      "Project brief missing. Pass it as CLI text (`npm run autopilot:brief -- \"...\"`) or set AUTOPILOT_BRIEF."
    );
  }

  const planResult = await generatePlanFromBrief(rootDir, brief);
  process.stdout.write(
    `[autopilot:brief] generated plan for ${planResult.projectName} (${planResult.backlogFiles.length} backlog files)\n`
  );

  await runAutopilot(rootDir);
}

main().catch((error) => {
  const message = error && error.stack ? error.stack : String(error);
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
