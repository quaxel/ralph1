import { promises as fs } from "node:fs";
import path from "node:path";

const AGENTS_ROOT_DIR = path.join("plans", "agents");

function toSlug(value) {
  const text = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\.json$/i, "");
  const slug = text.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return slug || "feature";
}

function formatDependsOn(dependsOn) {
  if (!Array.isArray(dependsOn) || dependsOn.length === 0) {
    return "(none)";
  }
  return dependsOn.join(", ");
}

export async function writeFeatureAgentsFile(rootDir, selection) {
  const folderName = toSlug(selection.featureName || selection.fileName);
  const targetDir = path.join(rootDir, AGENTS_ROOT_DIR, folderName);
  const targetPath = path.join(targetDir, "AGENTS.md");
  const content = [
    "# AGENTS",
    "",
    "## Active Feature",
    `- feature: ${selection.featureName}`,
    `- source: ${selection.relativePath}`,
    `- feature_priority: ${selection.featurePriority}`,
    `- depends_on: ${formatDependsOn(selection.dependsOn)}`,
    "",
    "## Rules",
    "- Implement only this feature's pending stories.",
    "- Keep depends_on values unchanged.",
    "- Update story done/passes fields when work is complete."
  ].join("\n");

  await fs.mkdir(targetDir, { recursive: true });
  await fs.writeFile(targetPath, `${content}\n`, "utf8");
  return targetPath;
}
