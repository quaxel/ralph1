import test from "node:test";
import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import {
  ensureAppProjectRepo,
  resolveAppProjectContext,
  toProjectSlug
} from "../ralph/app-project.mjs";

async function writeJson(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

test("toProjectSlug normalizes app names", () => {
  assert.equal(toProjectSlug("  My Fancy App  "), "my-fancy-app");
  assert.equal(toProjectSlug("###"), "mobile-app");
});

test("resolveAppProjectContext uses env override first", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "ralph-project-context-"));
  await writeJson(path.join(rootDir, "plans", "prd.json"), {
    feature: "Mobile Foundation",
    app_project: "IgnoredBecauseEnv"
  });

  const context = await resolveAppProjectContext({
    rootDir,
    selection: { featureName: "SelectionFeature" },
    env: {
      AUTOPILOT_APP_NAME: "My Client App",
      AUTOPILOT_PROJECTS_DIR: "mobile-projects"
    }
  });

  assert.equal(context.projectName, "My Client App");
  assert.equal(context.projectSlug, "my-client-app");
  assert.equal(context.projectsRoot, path.join(rootDir, "mobile-projects"));
  assert.equal(context.projectDir, path.join(rootDir, "mobile-projects", "my-client-app"));
  assert.equal(context.source, "env");
});

test("ensureAppProjectRepo initializes once and writes metadata", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "ralph-project-repo-"));
  const projectDir = path.join(rootDir, "projects", "sample-app");
  const calls = [];

  const runCommand = async (command, options = {}) => {
    calls.push({ command, cwd: options.cwd });
    await fs.mkdir(path.join(options.cwd, ".git"), { recursive: true });
  };

  const first = await ensureAppProjectRepo({
    rootDir,
    projectName: "Sample App",
    projectDir,
    runCommand
  });

  assert.equal(first.initialized, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].command, "git init");
  assert.equal(calls[0].cwd, projectDir);

  const readme = await fs.readFile(path.join(projectDir, "README.md"), "utf8");
  assert.match(readme, /# Sample App/);

  const metadataRaw = await fs.readFile(path.join(projectDir, ".ralph-project.json"), "utf8");
  const metadata = JSON.parse(metadataRaw);
  assert.equal(metadata.project_name, "Sample App");
  assert.equal(metadata.pipeline_root, rootDir);

  const second = await ensureAppProjectRepo({
    rootDir,
    projectName: "Sample App",
    projectDir,
    runCommand
  });

  assert.equal(second.initialized, false);
  assert.equal(calls.length, 1);
});
