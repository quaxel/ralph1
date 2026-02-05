import test from "node:test";
import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import { selectNextFeature } from "../ralph/feature-queue.mjs";

async function writeJson(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

test("selectNextFeature skips invalid feature JSON and continues", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "ralph-feature-queue-"));
  await fs.mkdir(path.join(rootDir, "plans", "backlog"), { recursive: true });
  await fs.writeFile(path.join(rootDir, "plans", "backlog", "broken.json"), "{\n", "utf8");
  await writeJson(path.join(rootDir, "plans", "backlog", "valid.json"), {
    feature: "ValidFeature",
    feature_priority: 5,
    stories: [{ story: "Pending", passes: false }]
  });

  const result = await selectNextFeature({ rootDir });

  assert.equal(result.status, "run");
  assert.equal(result.selection.featureName, "ValidFeature");
  assert.equal(result.parseErrors.length, 1);
  assert.match(result.parseErrors[0].file, /plans\/backlog\/broken\.json$/);
});

test("stop report contains parse error section when blocked", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "ralph-feature-queue-"));
  await fs.mkdir(path.join(rootDir, "plans", "backlog"), { recursive: true });
  await fs.writeFile(path.join(rootDir, "plans", "backlog", "broken.json"), "{\n", "utf8");
  await writeJson(path.join(rootDir, "plans", "backlog", "blocked.json"), {
    feature: "BlockedFeature",
    depends_on: ["MissingDependency"],
    stories: [{ story: "Pending", passes: false }]
  });

  const result = await selectNextFeature({ rootDir });

  assert.equal(result.status, "stop");
  assert.equal(result.parseErrors.length, 1);
  const report = await fs.readFile(path.join(rootDir, "STOP_REPORT.md"), "utf8");
  assert.match(report, /## Parse errors \(ignored\)/);
  assert.match(report, /plans\/backlog\/broken\.json/);
});
