const http = require("http");
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");

const PORT = Number(process.env.PORT || 3001);
const BRIDGE_EXE = path.join(__dirname, process.platform === "win32" ? "chess_bridge.exe" : "chess_bridge");
const FRONTEND_DIST = path.join(__dirname, "..", "frontend", "dist");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function runBridge(stdinText) {
  return new Promise((resolve, reject) => {
    const child = execFile(BRIDGE_EXE, [], { timeout: 30000, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        return reject(new Error(stderr || err.message));
      }
      try {
        resolve(JSON.parse(stdout.trim()));
      } catch (parseErr) {
        reject(new Error(`Invalid bridge output: ${stdout}`));
      }
    });
    child.stdin.write(stdinText);
    child.stdin.end();
  });
}

function serializeMoves(moves = []) {
  return moves
    .filter((m) => m && typeof m.from === "string" && typeof m.to === "string")
    .map((m) => `${m.from} ${m.to}${m.promotion ? " " + m.promotion : ""}`)
    .join("\n");
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 1024) {
        reject(new Error("Payload too large"));
      }
    });
    req.on("end", () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  });
  res.end(JSON.stringify(data));
}

function serveStatic(req, res) {
  if (!fs.existsSync(FRONTEND_DIST)) {
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Chess C++ Backend running. Build frontend/ to serve the UI here.");
    return;
  }
  const reqPath = req.url.split("?")[0];
  const safePath = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, "");
  let filePath = path.join(FRONTEND_DIST, safePath === "/" ? "index.html" : safePath);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(FRONTEND_DIST, "index.html");
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    return sendJson(res, 204, {});
  }
  if (req.method === "GET" && req.url === "/api/health") {
    return sendJson(res, 200, { ok: true, bridgeExists: fs.existsSync(BRIDGE_EXE) });
  }
  if (req.method === "POST" && req.url.startsWith("/api/")) {
    try {
      const body = await readJsonBody(req);
      const historyBlock = serializeMoves(body.moves || []);
      let payload = "";
      if (req.url === "/api/state") {
        payload = `state\n${historyBlock}\n`;
      } else if (req.url === "/api/move") {
        const promo = body.promotion ? ` ${body.promotion}` : "";
        payload = `move\n${body.from || ""} ${body.to || ""}${promo}\n${historyBlock}\n`;
      } else if (req.url === "/api/ai-move") {
        const depth = Number(body.depth || 1);
        payload = `ai\n${depth}\n${historyBlock}\n`;
      } else {
        return sendJson(res, 404, { ok: false, error: "Not found" });
      }
      const result = await runBridge(payload);
      return sendJson(res, result.ok ? 200 : 400, result);
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: err.message });
    }
  }
  if (req.method === "GET") {
    return serveStatic(req, res);
  }
  sendJson(res, 404, { ok: false, error: "Not found" });
});

server.listen(PORT, () => {
  console.log(`Chess C++ server listening on http://localhost:${PORT}`);
});
