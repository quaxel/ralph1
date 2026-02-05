import { promises as fs } from "node:fs";
import path from "node:path";

const PLANS_DIR = "plans";
const DONE_DIR = path.join(PLANS_DIR, "done");
const DONE_INDEX_FILE = path.join(DONE_DIR, "index.json");

function normalizeText(value) {
  if (typeof value !== "string") {
    return "";
  }
  return value.trim().toLowerCase();
}

function normalizeReference(value) {
  const text = normalizeText(value);
  if (!text) {
    return "";
  }
  return text.endsWith(".json") ? text.slice(0, -5) : text;
}

function normalizeFileReference(value) {
  const text = normalizeText(value);
  if (!text) {
    return "";
  }
  const base = path.basename(text);
  return base.endsWith(".json") ? base.slice(0, -5) : base;
}

function addReferenceKeys(set, value) {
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

async function readJsonFile(filePath, fallbackValue) {
  try {
    const raw = await fs.readFile(filePath, "utf8");
    return JSON.parse(raw);
  } catch (error) {
    if (error.code === "ENOENT") {
      return fallbackValue;
    }
    return fallbackValue;
  }
}

async function writeJsonFile(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

export async function readDoneIndex(rootDir = process.cwd()) {
  const indexPath = path.join(rootDir, DONE_INDEX_FILE);
  const data = await readJsonFile(indexPath, []);
  return Array.isArray(data) ? data : [];
}

export async function writeDoneIndex(rootDir = process.cwd(), records = []) {
  const indexPath = path.join(rootDir, DONE_INDEX_FILE);
  const safeRecords = Array.isArray(records) ? records : [];
  await writeJsonFile(indexPath, safeRecords);
}

export async function appendDoneIndexRecord(rootDir = process.cwd(), record) {
  if (!record || typeof record !== "object") {
    return;
  }
  const records = await readDoneIndex(rootDir);
  const normalizedRecord = {
    done_feature_name: record.done_feature_name ?? "",
    original_filename: record.original_filename ?? "",
    done_at: record.done_at ?? new Date().toISOString()
  };
  const exists = records.some((item) => {
    return (
      normalizeText(item.done_feature_name) ===
        normalizeText(normalizedRecord.done_feature_name) &&
      normalizeText(item.original_filename) ===
        normalizeText(normalizedRecord.original_filename) &&
      normalizeText(item.done_at) === normalizeText(normalizedRecord.done_at)
    );
  });
  if (!exists) {
    records.push(normalizedRecord);
    await writeDoneIndex(rootDir, records);
  }
}

async function listDoneFiles(rootDir = process.cwd()) {
  const doneDir = path.join(rootDir, DONE_DIR);
  try {
    const files = await fs.readdir(doneDir, { withFileTypes: true });
    return files
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name)
      .filter((name) => name.endsWith(".json") && name !== "index.json")
      .sort((a, b) => a.localeCompare(b));
  } catch (error) {
    if (error.code === "ENOENT") {
      return [];
    }
    throw error;
  }
}

function inferOriginalFilename(doneFileName) {
  const underscoreIndex = doneFileName.indexOf("_");
  if (underscoreIndex === -1) {
    return doneFileName;
  }
  return doneFileName.slice(underscoreIndex + 1);
}

export async function getDoneFeatureReferences(rootDir = process.cwd()) {
  const references = new Set();
  const records = [];

  const indexRecords = await readDoneIndex(rootDir);
  for (const record of indexRecords) {
    const safeRecord = {
      done_feature_name: record.done_feature_name ?? "",
      original_filename: record.original_filename ?? "",
      done_at: record.done_at ?? ""
    };
    records.push(safeRecord);
    addReferenceKeys(references, safeRecord.done_feature_name);
    addReferenceKeys(references, safeRecord.original_filename);
  }

  const doneFiles = await listDoneFiles(rootDir);
  for (const doneFileName of doneFiles) {
    const doneFilePath = path.join(rootDir, DONE_DIR, doneFileName);
    const inferredOriginalFilename = inferOriginalFilename(doneFileName);
    const fallbackFeatureName = path.basename(inferredOriginalFilename, ".json");
    const donePayload = await readJsonFile(doneFilePath, {});
    const doneFeatureName =
      typeof donePayload.feature === "string" && donePayload.feature.trim()
        ? donePayload.feature.trim()
        : fallbackFeatureName;

    addReferenceKeys(references, doneFileName);
    addReferenceKeys(references, inferredOriginalFilename);
    addReferenceKeys(references, fallbackFeatureName);
    addReferenceKeys(references, doneFeatureName);

    const hasRecord = records.some((record) => {
      return (
        normalizeText(record.original_filename) ===
          normalizeText(inferredOriginalFilename) &&
        normalizeText(record.done_feature_name) === normalizeText(doneFeatureName)
      );
    });

    if (!hasRecord) {
      records.push({
        done_feature_name: doneFeatureName,
        original_filename: inferredOriginalFilename,
        done_at: ""
      });
    }
  }

  return { references, records };
}
