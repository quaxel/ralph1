import http from "node:http";
import path from "node:path";
import { promises as fs } from "node:fs";
import { spawn } from "node:child_process";
import { loadDashboardData } from "./dashboard-data.mjs";

const ROOT_DIR = process.cwd();
const DEFAULT_PORT = 3210;
const CACHE_ENABLED = process.env.DASHBOARD_CACHE !== "0";
const DEBUG_ENABLED = process.env.DASHBOARD_DEBUG === "1";
const HTML_PATH = path.join(ROOT_DIR, "ralph", "dashboard.html");
const AUTOPILOT_BRIEF_SCRIPT = path.join(ROOT_DIR, "ralph", "autopilot-brief.mjs");
const MAX_BODY_BYTES = 256 * 1024;
const MAX_JOB_LOG_LINES = 120;

const cacheState = {
  stamp: "",
  data: null,
  textSummary: ""
};

const projectJobs = new Map();
let activeProjectJobId = "";

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function listJsonFiles(dirPath) {
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
      .map((entry) => path.join(dirPath, entry.name))
      .sort((a, b) => a.localeCompare(b));
  } catch (error) {
    if (error.code === "ENOENT") {
      return [];
    }
    throw error;
  }
}

async function listAgentFiles(agentsDir) {
  try {
    const entries = await fs.readdir(agentsDir, { withFileTypes: true });
    const files = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) {
        continue;
      }
      const agentFile = path.join(agentsDir, entry.name, "AGENTS.md");
      if (await fileExists(agentFile)) {
        files.push(agentFile);
      }
    }
    files.sort((a, b) => a.localeCompare(b));
    return files;
  } catch (error) {
    if (error.code === "ENOENT") {
      return [];
    }
    throw error;
  }
}

async function getCacheStamp() {
  const plansPath = path.join(ROOT_DIR, "plans");
  const backlogPath = path.join(plansPath, "backlog");
  const donePath = path.join(plansPath, "done");
  const agentsPath = path.join(plansPath, "agents");
  const trackedFiles = [
    path.join(plansPath, "prd.json"),
    path.join(ROOT_DIR, "progress.txt"),
    path.join(ROOT_DIR, "CURRENT_PROMPT.md"),
    path.join(ROOT_DIR, "STOP_REPORT.md"),
    ...(await listJsonFiles(backlogPath)),
    ...(await listJsonFiles(donePath)),
    ...(await listAgentFiles(agentsPath))
  ];

  const stamps = [];
  for (const filePath of trackedFiles) {
    if (!(await fileExists(filePath))) {
      continue;
    }
    try {
      const stat = await fs.stat(filePath);
      stamps.push(`${filePath}:${Math.floor(stat.mtimeMs)}`);
    } catch {
      continue;
    }
  }

  stamps.sort();
  return stamps.join("|");
}

async function getDashboardData() {
  if (!CACHE_ENABLED) {
    const { data, textSummary } = await loadDashboardData({ rootDir: ROOT_DIR });
    return { data, textSummary, cacheHit: false };
  }

  const stamp = await getCacheStamp();
  if (stamp && stamp === cacheState.stamp && cacheState.data) {
    if (DEBUG_ENABLED) {
      process.stdout.write("[dashboard] cache hit\n");
    }
    return { data: cacheState.data, textSummary: cacheState.textSummary, cacheHit: true };
  }

  const { data, textSummary } = await loadDashboardData({ rootDir: ROOT_DIR });
  cacheState.stamp = stamp;
  cacheState.data = data;
  cacheState.textSummary = textSummary;
  if (DEBUG_ENABLED) {
    process.stdout.write("[dashboard] cache miss\n");
  }
  return { data, textSummary, cacheHit: false };
}

function sendJson(res, payload, statusCode = 200) {
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body)
  });
  res.end(body);
}

function sendText(res, text, statusCode = 200) {
  res.writeHead(statusCode, {
    "Content-Type": "text/plain; charset=utf-8",
    "Content-Length": Buffer.byteLength(text)
  });
  res.end(text);
}

function sendHtml(res, html, statusCode = 200) {
  res.writeHead(statusCode, {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Length": Buffer.byteLength(html)
  });
  res.end(html);
}

function createHttpError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

async function readJsonBody(req) {
  const chunks = [];
  let receivedBytes = 0;

  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    receivedBytes += buffer.length;
    if (receivedBytes > MAX_BODY_BYTES) {
      throw createHttpError("Request body is too large.", 413);
    }
    chunks.push(buffer);
  }

  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) {
    return {};
  }

  try {
    return JSON.parse(raw);
  } catch {
    throw createHttpError("Invalid JSON body.", 400);
  }
}

function parseBooleanValue(rawValue, fallbackValue) {
  if (rawValue === undefined || rawValue === null || rawValue === "") {
    return fallbackValue;
  }

  if (typeof rawValue === "boolean") {
    return rawValue;
  }

  const normalized = String(rawValue).trim().toLowerCase();
  if (normalized === "true" || normalized === "1" || normalized === "yes") {
    return true;
  }
  if (normalized === "false" || normalized === "0" || normalized === "no") {
    return false;
  }

  throw createHttpError("Invalid boolean value.", 400);
}

function parseIntegerValue(rawValue, fallbackValue, minValue, maxValue) {
  if (rawValue === undefined || rawValue === null || rawValue === "") {
    return fallbackValue;
  }

  const parsed = Number.parseInt(String(rawValue), 10);
  if (Number.isNaN(parsed)) {
    throw createHttpError("Invalid integer value.", 400);
  }

  if (parsed < minValue || parsed > maxValue) {
    throw createHttpError(`Integer value must be between ${minValue} and ${maxValue}.`, 400);
  }

  return parsed;
}

function normalizeStartPayload(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw createHttpError("Request body must be an object.", 400);
  }

  const brief = typeof payload.brief === "string" ? payload.brief.trim() : "";
  if (!brief) {
    throw createHttpError("`brief` is required.", 400);
  }

  const appName = typeof payload.appName === "string" ? payload.appName.trim() : "";
  const iterations = parseIntegerValue(payload.iterations, 1, 1, 20);
  const dryRun = parseBooleanValue(payload.dryRun, false);
  const verify = parseBooleanValue(payload.verify, true);

  return {
    brief,
    appName,
    iterations,
    dryRun,
    verify
  };
}

function createJobId() {
  const timestampPart = Date.now().toString(36);
  const randomPart = Math.random().toString(36).slice(2, 8);
  return `${timestampPart}-${randomPart}`;
}

function getActiveProjectJob() {
  if (!activeProjectJobId) {
    return null;
  }
  const job = projectJobs.get(activeProjectJobId);
  if (!job) {
    activeProjectJobId = "";
    return null;
  }
  if (job.status !== "queued" && job.status !== "running") {
    activeProjectJobId = "";
    return null;
  }
  return job;
}

function appendJobLog(job, message) {
  if (!message) {
    return;
  }
  job.logs.push(`[${new Date().toISOString()}] ${message}`);
  if (job.logs.length > MAX_JOB_LOG_LINES) {
    job.logs.splice(0, job.logs.length - MAX_JOB_LOG_LINES);
  }
}

function ingestJobOutput(job, rawText, prefix) {
  const lines = String(rawText ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  for (const line of lines) {
    appendJobLog(job, `${prefix}${line}`);
  }
}

function toJobSummary(job) {
  return {
    id: job.id,
    status: job.status,
    createdAt: job.createdAt,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    appName: job.appName,
    iterations: job.iterations,
    dryRun: job.dryRun,
    verify: job.verify,
    exitCode: job.exitCode,
    error: job.error,
    pid: job.pid
  };
}

function buildAutopilotEnv(options) {
  const env = {
    ...process.env,
    AUTOPILOT_ITERATIONS: String(options.iterations),
    AUTOPILOT_DRY_RUN: options.dryRun ? "1" : "0",
    AUTOPILOT_VERIFY: options.verify ? "1" : "0"
  };

  if (options.appName) {
    env.AUTOPILOT_APP_NAME = options.appName;
  }

  return env;
}

function startProjectJob(options) {
  const activeJob = getActiveProjectJob();
  if (activeJob) {
    throw createHttpError(`Another project run is active (job: ${activeJob.id}).`, 409);
  }

  const job = {
    id: createJobId(),
    status: "queued",
    createdAt: new Date().toISOString(),
    startedAt: "",
    finishedAt: "",
    appName: options.appName || "",
    iterations: options.iterations,
    dryRun: options.dryRun,
    verify: options.verify,
    brief: options.brief,
    exitCode: null,
    error: "",
    pid: null,
    logs: []
  };

  projectJobs.set(job.id, job);
  activeProjectJobId = job.id;

  const child = spawn(process.execPath, [AUTOPILOT_BRIEF_SCRIPT, options.brief], {
    cwd: ROOT_DIR,
    env: buildAutopilotEnv(options),
    stdio: ["ignore", "pipe", "pipe"]
  });

  job.status = "running";
  job.startedAt = new Date().toISOString();
  job.pid = child.pid ?? null;
  appendJobLog(job, `[job] started with pid=${job.pid || "unknown"}`);

  child.stdout.on("data", (chunk) => {
    ingestJobOutput(job, chunk.toString("utf8"), "[stdout] ");
  });

  child.stderr.on("data", (chunk) => {
    ingestJobOutput(job, chunk.toString("utf8"), "[stderr] ");
  });

  child.on("error", (error) => {
    job.status = "failed";
    job.error = error.message || String(error);
    job.finishedAt = new Date().toISOString();
    job.exitCode = -1;
    appendJobLog(job, `[job] error: ${job.error}`);
    if (activeProjectJobId === job.id) {
      activeProjectJobId = "";
    }
  });

  child.on("exit", (code) => {
    job.exitCode = code;
    job.finishedAt = new Date().toISOString();
    if (code === 0) {
      job.status = "completed";
      appendJobLog(job, "[job] completed successfully");
    } else {
      job.status = "failed";
      job.error = `Process exited with code ${code}`;
      appendJobLog(job, `[job] failed with exit code ${code}`);
    }

    if (activeProjectJobId === job.id) {
      activeProjectJobId = "";
    }
  });

  return job;
}

async function handleApi(req, res, url) {
  if (url.pathname === "/api/pipeline/projects/start") {
    if (req.method !== "POST") {
      return sendJson(res, { error: "Method not allowed" }, 405);
    }

    const payload = await readJsonBody(req);
    const options = normalizeStartPayload(payload);
    const job = startProjectJob(options);
    return sendJson(res, { job: toJobSummary(job) }, 202);
  }

  if (url.pathname === "/api/pipeline/projects/jobs") {
    if (req.method !== "GET") {
      return sendJson(res, { error: "Method not allowed" }, 405);
    }

    const items = [...projectJobs.values()]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(toJobSummary);

    return sendJson(res, {
      activeJobId: getActiveProjectJob()?.id || null,
      items
    });
  }

  if (url.pathname.startsWith("/api/pipeline/projects/jobs/")) {
    if (req.method !== "GET") {
      return sendJson(res, { error: "Method not allowed" }, 405);
    }

    const rawId = url.pathname.slice("/api/pipeline/projects/jobs/".length);
    const jobId = decodeURIComponent(rawId || "").trim();
    if (!jobId) {
      return sendJson(res, { error: "Invalid job id" }, 400);
    }

    const job = projectJobs.get(jobId);
    if (!job) {
      return sendJson(res, { error: "Job not found" }, 404);
    }

    return sendJson(res, {
      job: toJobSummary(job),
      logs: job.logs
    });
  }

  const { data, textSummary } = await getDashboardData();

  if (url.pathname === "/api/pipeline/overview") {
    if (url.searchParams.get("format") === "text") {
      return sendText(res, `${textSummary}\n`);
    }
    return sendJson(res, data.overview);
  }

  if (url.pathname === "/api/pipeline/queue") {
    return sendJson(res, data.queue);
  }

  if (url.pathname === "/api/pipeline/blocked") {
    return sendJson(res, data.blocked);
  }

  if (url.pathname === "/api/pipeline/done") {
    return sendJson(res, data.done);
  }

  if (url.pathname === "/api/pipeline/timeline") {
    return sendJson(res, data.timeline);
  }

  if (url.pathname === "/api/pipeline/files") {
    return sendJson(res, data.files);
  }

  if (url.pathname === "/api/pipeline/errors") {
    return sendJson(res, { errors: data.errors });
  }

  if (url.pathname === "/api/pipeline/export") {
    const type = url.searchParams.get("type");
    if (type === "overview") {
      return sendJson(res, data.overview);
    }
    if (type === "blocked") {
      return sendJson(res, data.blocked);
    }
    if (type === "done") {
      return sendJson(res, data.done);
    }
    return sendJson(res, { error: "Invalid export type" }, 400);
  }

  if (url.pathname === "/api/pipeline/stream") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive"
    });
    res.write("\n");
    const intervalMs = Number.parseInt(process.env.DASHBOARD_POLL_MS ?? "10000", 10) || 10000;
    const timer = setInterval(async () => {
      try {
        const payload = await getDashboardData();
        res.write(`data: ${JSON.stringify(payload.data)}\n\n`);
      } catch (error) {
        res.write(`event: error\ndata: ${JSON.stringify({ error: error.message || String(error) })}\n\n`);
      }
    }, intervalMs);
    req.on("close", () => clearInterval(timer));
    return;
  }

  sendJson(res, { error: "Not found" }, 404);
}

async function main() {
  const htmlContent = await readTextFile(HTML_PATH);
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname.startsWith("/api/")) {
      try {
        await handleApi(req, res, url);
      } catch (error) {
        sendJson(res, { error: error.message || "Server error" }, error.statusCode || 500);
      }
      return;
    }

    if (url.pathname === "/dashboard.txt") {
      const { textSummary } = await getDashboardData();
      return sendText(res, `${textSummary}\n`);
    }

    if (url.pathname === "/" || url.pathname === "/index.html") {
      return sendHtml(res, htmlContent || "<h1>Dashboard</h1>");
    }

    sendText(res, "Not found", 404);
  });

  const portValue = Number.parseInt(process.env.DASHBOARD_PORT ?? "", 10);
  const port = Number.isNaN(portValue) ? DEFAULT_PORT : portValue;
  server.listen(port, () => {
    process.stdout.write(`Dashboard available at http://localhost:${port}\n`);
  });
}

async function readTextFile(filePath) {
  try {
    return await fs.readFile(filePath, "utf8");
  } catch {
    return "";
  }
}

main().catch((error) => {
  process.stderr.write(`${error?.stack || error}\n`);
  process.exitCode = 1;
});
