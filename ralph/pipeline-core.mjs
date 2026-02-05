import path from "node:path";

const PRD_RELATIVE_PATH = "plans/prd.json";

export function normalizeText(value) {
  if (typeof value !== "string") {
    return "";
  }
  return value.trim().toLowerCase();
}

export function normalizeReference(value) {
  const text = normalizeText(value);
  if (!text) {
    return "";
  }
  return text.endsWith(".json") ? text.slice(0, -5) : text;
}

export function normalizeFileReference(value) {
  const text = normalizeText(value);
  if (!text) {
    return "";
  }
  const base = path.basename(text);
  return base.endsWith(".json") ? base.slice(0, -5) : base;
}

export function getStories(featureData) {
  if (!featureData || typeof featureData !== "object") {
    return [];
  }
  return Array.isArray(featureData.stories) ? featureData.stories : [];
}

export function isStoryPending(story) {
  if (!story || typeof story !== "object") {
    return true;
  }
  if (story.done === true || story.passes === true) {
    return false;
  }
  if (story.done === false || story.passes === false) {
    return true;
  }
  return true;
}

export function getPendingStories(featureData) {
  return getStories(featureData).filter(isStoryPending);
}

export function getDependsOn(featureData) {
  if (!featureData || typeof featureData !== "object") {
    return [];
  }
  if (!Array.isArray(featureData.depends_on)) {
    return [];
  }
  return featureData.depends_on
    .filter((item) => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function getFeatureName(featureData, fallbackName) {
  if (featureData && typeof featureData.feature === "string" && featureData.feature.trim()) {
    return featureData.feature.trim();
  }
  return fallbackName;
}

export function getFeaturePriority(featureData, isPrdFeature) {
  if (featureData && Number.isInteger(featureData.feature_priority)) {
    return featureData.feature_priority;
  }
  return isPrdFeature ? -1 : 0;
}

export function addReferenceKeys(set, value) {
  if (typeof value !== "string" || !value.trim()) {
    return;
  }
  const ref = normalizeReference(value);
  const fileRef = normalizeFileReference(value);
  if (ref) {
    set.add(ref);
  }
  if (fileRef) {
    set.add(fileRef);
  }
}

export function buildFeatureRecord({ rootDir, filePath, featureData, isPrdFeature = false }) {
  const fileName = path.basename(filePath);
  const fileStem = path.basename(filePath, ".json");
  const relativePath = path.relative(rootDir, filePath).split(path.sep).join("/");
  const isPrd = isPrdFeature || relativePath === PRD_RELATIVE_PATH;
  const featureName = getFeatureName(featureData, fileStem);
  const pendingStories = getPendingStories(featureData);
  const dependsOn = getDependsOn(featureData);
  const markedDone = featureData?.done === true;

  return {
    filePath,
    relativePath,
    fileName,
    fileStem,
    featureName,
    featureData,
    dependsOn,
    pendingStories,
    pendingStoryCount: pendingStories.length,
    featurePriority: getFeaturePriority(featureData, isPrd),
    markedDone,
    isDone: markedDone || pendingStories.length === 0,
    isPrd
  };
}

export function buildLookups(activeFeatures, doneReferences) {
  const activeByFeatureName = new Map();
  const activeByFileName = new Map();
  for (const feature of activeFeatures) {
    activeByFeatureName.set(normalizeReference(feature.featureName), feature);
    activeByFileName.set(normalizeFileReference(feature.fileName), feature);
    activeByFileName.set(normalizeFileReference(feature.fileStem), feature);
  }
  return {
    activeByFeatureName,
    activeByFileName,
    doneReferences
  };
}

export function resolveDependency(dep, lookups) {
  const normalizedDep = normalizeReference(dep);
  const normalizedDepFile = normalizeFileReference(dep);

  if (
    (normalizedDep && lookups.doneReferences.has(normalizedDep)) ||
    (normalizedDepFile && lookups.doneReferences.has(normalizedDepFile))
  ) {
    return { status: "satisfied" };
  }

  const activeMatch =
    lookups.activeByFeatureName.get(normalizedDep) ||
    lookups.activeByFileName.get(normalizedDepFile);

  if (activeMatch) {
    return {
      status: "not_done",
      reason: `${activeMatch.featureName} (${activeMatch.fileName})`
    };
  }

  return { status: "missing" };
}

export function compareEligible(a, b) {
  if (a.featurePriority !== b.featurePriority) {
    return b.featurePriority - a.featurePriority;
  }
  return a.fileName.localeCompare(b.fileName);
}

export function toSlug(value) {
  const text = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\.json$/i, "");
  const slug = text.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return slug || "feature";
}
