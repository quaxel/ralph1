import http from "node:http";
import path from "node:path";
import { promises as fs } from "node:fs";
import { loadDashboardData } from "./dashboard-data.mjs";

const ROOT_DIR = process.cwd();
const DEFAULT_PORT = 3210;
const CACHE_ENABLED = process.env.DASHBOARD_CACHE !== "0";
const DEBUG_ENABLED = process.env.DASHBOARD_DEBUG === "1";
const HTML_PATH = path.join(ROOT_DIR, "ralph", "dashboard.html");

const cacheState = {
  stamp: "",
  data: null,
  textSummary: ""
};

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

async function handleApi(req, res, url) {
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
        sendJson(res, { error: error.message || "Server error" }, 500);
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
