// 本地预览：不装 wrangler 也能跑（纯 Node 18+，零依赖）
//   node preview.mjs [端口]
// 静态文件来自 public/，/api/* 走 functions/ 下的真实处理函数；
// 动态路由 [id] / [mid] 与 KV 绑定都在这里模拟。

import http from "node:http";
import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.argv[2] || process.env.PORT || 18990);
const PUBLIC_DIR = path.join(__dirname, "public");
const FUNCTIONS_DIR = path.join(__dirname, "functions");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

/* ---------------- 路由表 ---------------- */
// 把 functions/ 下的文件映射成路由：index.js -> 目录，[id].js -> 动态段
let routes = [];

async function walk(dir, base = "") {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const e of entries) {
    const full = path.join(dir, e.name);
    const rel = base ? base + "/" + e.name : e.name;
    if (e.isDirectory()) {
      await walk(full, rel);
    } else if (e.name.endsWith(".js") && !rel.startsWith("_lib")) {
      const segs = rel.replace(/\.js$/, "").split("/");
      if (segs[segs.length - 1] === "index") segs.pop();
      routes.push({ segs, file: full });
    }
  }
}

function matchRoute(pathname) {
  const parts = pathname.split("/").filter(Boolean);
  let best = null;
  for (const r of routes) {
    if (r.segs.length !== parts.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < r.segs.length; i++) {
      const s = r.segs[i];
      if (s.startsWith("[") && s.endsWith("]")) {
        params[s.slice(1, -1)] = decodeURIComponent(parts[i]);
      } else if (s !== parts[i]) {
        ok = false;
        break;
      }
    }
    if (ok) {
      best = { ...r, params };
      break;
    }
  }
  return best;
}

/* ---------------- 静态文件 ---------------- */
async function serveStatic(res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === "/" || rel === "") rel = "/index.html";
  const filePath = path.join(PUBLIC_DIR, rel);
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403).end("Forbidden");
    return;
  }
  try {
    const s = await stat(filePath);
    if (s.isDirectory()) throw new Error("dir");
    const buf = await readFile(filePath);
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-store",
    });
    res.end(buf);
  } catch {
    try {
      const buf = await readFile(path.join(PUBLIC_DIR, "index.html"));
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(buf);
    } catch {
      res.writeHead(404).end("Not Found");
    }
  }
}

/* ---------------- 请求转换 ---------------- */
async function toWebRequest(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  return new Request(new URL(req.url, "http://127.0.0.1:" + PORT), {
    method: req.method,
    headers: req.headers,
    body,
  });
}

async function sendWebResponse(res, webRes) {
  const headers = {};
  webRes.headers.forEach((v, k) => (headers[k] = v));
  res.writeHead(webRes.status, headers);
  res.end(Buffer.from(await webRes.arrayBuffer()));
}

const server = http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, "http://127.0.0.1:" + PORT);
  const hit = matchRoute(pathname);

  if (hit) {
    try {
      const mod = await import(pathToFileURL(hit.file).href + "?t=" + Date.now());
      const name =
        req.method === "POST" ? "onRequestPost"
        : req.method === "DELETE" ? "onRequestDelete"
        : req.method === "PUT" ? "onRequestPut"
        : req.method === "OPTIONS" ? "onRequestOptions"
        : "onRequestGet";
      const handler = mod[name] || mod.onRequest;
      if (!handler) {
        res.writeHead(405, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: { code: "METHOD_NOT_ALLOWED", message: req.method + " 不支持" } }));
        return;
      }
      const webRes = await handler({ request: await toWebRequest(req), env: {}, params: hit.params });
      await sendWebResponse(res, webRes);
    } catch (e) {
      console.error("[route error]", pathname, e);
      res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: false, error: { code: "INTERNAL", message: String(e && e.message ? e.message : e) } }));
    }
    return;
  }

  await serveStatic(res, pathname);
});

await walk(FUNCTIONS_DIR);

server.listen(PORT, "0.0.0.0", () => {
  console.log(`本地预览: http://127.0.0.1:${PORT}/`);
  console.log(`路由 ${routes.length} 条`);
  for (const r of routes) console.log("  /" + r.segs.join("/"));
});
