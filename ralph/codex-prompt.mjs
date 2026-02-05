function formatDependsOn(dependsOn) {
  if (!Array.isArray(dependsOn) || dependsOn.length === 0) {
    return "(none)";
  }
  return dependsOn.join(", ");
}

export function buildCodexPrompt(selection) {
  const featureName = selection.featureName;
  const filePath = selection.relativePath;
  const dependencyList = formatDependsOn(selection.dependsOn);
  const stories = Array.isArray(selection.featureData?.stories)
    ? selection.featureData.stories
    : [];
  const pendingStories = stories.filter((story) => {
    if (!story || typeof story !== "object") {
      return true;
    }
    if (story.done === true || story.passes === true) {
      return false;
    }
    return true;
  });

  return [
    "# Ralph Feature Prompt",
    "",
    `Feature: ${featureName}`,
    `Source: ${filePath}`,
    `feature_priority: ${selection.featurePriority}`,
    "",
    "Dependency trace:",
    `- depends_on: ${dependencyList}`,
    "- Queue check: all dependencies are satisfied for this run.",
    "",
    "Execution rules:",
    "- Implement only pending stories for this feature.",
    "- Update story completion fields (`done` or `passes`) as work is completed.",
    "- Do not add, remove, or edit any `depends_on` values in plan files.",
    "",
    "Pending stories:",
    pendingStories.length > 0 ? JSON.stringify(pendingStories, null, 2) : "(none)"
  ].join("\n");
}
