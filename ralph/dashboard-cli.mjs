import { promises as fs } from "node:fs";
import path from "node:path";
import { loadDashboardData } from "./dashboard-data.mjs";

const ROOT_DIR = process.cwd();
const PROGRESS_FILE = "progress.txt";

function parseArgs(argv) {
  const args = new Set(argv);
  return {
    json: args.has("--json"),
    writeWarnings: args.has("--write-warnings"),
    timelineLimit: parseIntValue(argv, "--limit")
  };
}

function parseIntValue(argv, flag) {
  const index = argv.indexOf(flag);
  if (index === -1) {
    return null;
  }
  const value = argv[index + 1];
  const parsed = Number.parseInt(value, 10);
  return Number.isNaN(parsed) ? null : parsed;
}

async function appendProgress(rootDir, message) {
  const progressPath = path.join(rootDir, PROGRESS_FILE);
  const line = `[${new Date().toISOString()}] INFO: ${message}\n`;
  await fs.appendFile(progressPath, line, "utf8");
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const { data, textSummary } = await loadDashboardData({
    rootDir: ROOT_DIR,
    timelineLimit: options.timelineLimit ?? 50
  });

  if (options.writeWarnings && data.overview.warnings.length > 0) {
    for (const warning of data.overview.warnings) {
      await appendProgress(ROOT_DIR, `dashboard warning: ${warning}`);
    }
  }

  if (options.json) {
    process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
    return;
  }

  process.stdout.write(`${textSummary}\n`);
}

main().catch((error) => {
  process.stderr.write(`${error?.stack || error}\n`);
  process.exitCode = 1;
});
