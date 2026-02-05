import test from "node:test";
import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import { loadDashboardData } from "../ralph/dashboard-data.mjs";

async function writeJson(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

test("eligible queue honors done dependency", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "ralph-dashboard-"));
  await writeJson(path.join(rootDir, "plans", "prd.json"), {
    feature: "Foundation",
    stories: [{ story: "Done", passes: true }]
  });
  await writeJson(path.join(rootDir, "plans", "done", "index.json"), [
    {
      done_feature_name: "Foundation",
      original_filename: "prd.json",
      done_at: "2026-02-05T00:00:00Z"
    }
  ]);
  await writeJson(path.join(rootDir, "plans", "backlog", "dashboard.json"), {
    feature: "Dashboard",
    feature_priority: 10,
    depends_on: ["Foundation"],
    stories: [{ story: "Pending", passes: false }]
  });

  const { data } = await loadDashboardData({ rootDir });
  assert.equal(data.overview.eligibleCount, 1);
  assert.equal(data.queue.selected.featureName, "Dashboard");
});

test("blocked classification for missing dependency", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "ralph-dashboard-"));
  await writeJson(path.join(rootDir, "plans", "backlog", "blocked.json"), {
    feature: "BlockedFeature",
    depends_on: ["MissingFeature"],
    stories: [{ story: "Pending", passes: false }]
  });

  const { data } = await loadDashboardData({ rootDir });
  assert.equal(data.overview.blockedCount, 1);
  assert.equal(data.blocked.items[0].missing[0], "MissingFeature");
});

test("done list infers from done folder when index missing", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "ralph-dashboard-"));
  await writeJson(path.join(rootDir, "plans", "done", "20260101T010101Z_core.json"), {
    feature: "Core"
  });

  const { data } = await loadDashboardData({ rootDir });
  assert.equal(data.done.indexMissing, true);
  assert.equal(data.done.items[0].done_feature_name, "Core");
});
