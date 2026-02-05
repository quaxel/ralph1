import test from "node:test";
import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import {
  extractFirstJsonObject,
  normalizeGeneratedPayload,
  writePlanFromPayload
} from "../ralph/brief-planner.mjs";

test("extractFirstJsonObject parses fenced JSON", () => {
  const raw = "before\n```json\n{\"project_name\":\"Demo\",\"prd\":{\"feature\":\"Core\",\"stories\":[{\"id\":\"A\",\"story\":\"B\"}]},\"backlog\":[]}\n```\nafter";
  const parsed = extractFirstJsonObject(raw);
  assert.equal(parsed.project_name, "Demo");
});

test("normalizeGeneratedPayload applies defaults", () => {
  const normalized = normalizeGeneratedPayload({
    project_name: "Starter App",
    prd: {
      feature: "Foundation",
      stories: [{ story: "Init" }]
    },
    backlog: [
      {
        file_name: "auth-flow",
        feature: "Auth",
        stories: [{ story: "Login", acceptance_criteria: ["works"] }]
      }
    ]
  });

  assert.equal(normalized.projectName, "Starter App");
  assert.equal(normalized.prd.feature_priority, 100);
  assert.equal(normalized.prd.stories[0].passes, false);
  assert.equal(normalized.backlog[0].fileName, "auth-flow.json");
  assert.equal(normalized.backlog[0].data.stories[0].passes, false);
});

test("writePlanFromPayload writes prd/backlog and resets done index", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "ralph-brief-plan-"));

  await fs.mkdir(path.join(rootDir, "plans", "backlog"), { recursive: true });
  await fs.writeFile(path.join(rootDir, "plans", "backlog", "old.json"), "{}\n", "utf8");
  await fs.mkdir(path.join(rootDir, "plans", "done"), { recursive: true });
  await fs.writeFile(path.join(rootDir, "plans", "done", "old-done.json"), "{}\n", "utf8");
  await fs.writeFile(path.join(rootDir, "plans", "done", "index.json"), "[{\"x\":1}]\n", "utf8");

  const result = await writePlanFromPayload(rootDir, {
    project_name: "Alpha App",
    prd: {
      feature: "Mobile Foundation",
      feature_priority: 123,
      stories: [{ id: "M-1", story: "Setup" }]
    },
    backlog: [
      {
        file_name: "payments",
        feature: "Payments",
        depends_on: ["Mobile Foundation"],
        stories: [{ id: "P-1", story: "Integrate" }]
      }
    ]
  });

  assert.equal(result.projectName, "Alpha App");

  const prdRaw = await fs.readFile(path.join(rootDir, "plans", "prd.json"), "utf8");
  const prd = JSON.parse(prdRaw);
  assert.equal(prd.feature, "Mobile Foundation");
  assert.equal(prd.feature_priority, 123);

  const backlogFiles = await fs.readdir(path.join(rootDir, "plans", "backlog"));
  assert.deepEqual(backlogFiles.sort(), ["payments.json"]);

  const doneFiles = await fs.readdir(path.join(rootDir, "plans", "done"));
  assert.deepEqual(doneFiles.sort(), ["index.json"]);

  const doneIndex = await fs.readFile(path.join(rootDir, "plans", "done", "index.json"), "utf8");
  assert.equal(doneIndex.trim(), "[]");
});
