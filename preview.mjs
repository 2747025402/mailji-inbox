// 本地预览：不装 wrangler 也能跑（纯 Node 18+，零依赖）
//   node preview.mjs [端口]
// 静态文件来自 public/，/api/* 走 functions/api/*.js 的真实处理函数

import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.argv[2] || process.env.PORT || 18990);
const PUBLIC_DIR = path.join(__dirname, "public");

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

const routes = {
  "/api/resolve": () => import("./functions/api/resolve.js"),
  "/api/fetch": () => import("./functions/api/fetch.js"),
  "/api/otp": () => import("./functions/api/otp.js"),
};

async function serveStatic(res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === "/" || rel === "") rel = "/index.html";
  const filePath = path.join(PUBLIC_DIR, rel);
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403).end("Forbidden");
    return;
  }
  try {
    const buf = await readFile(filePath);
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-store",
    });
    res.end(buf);
  } catch {
    // 单页应用：未知路径回落到 index.html
    try {
      const buf = await readFile(path.join(PUBLIC_DIR, "index.html"));
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(buf);
    } catch {
      res.writeHead(404).end("Not Found");
    }
  }
}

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
  const loader = routes[pathname];

  if (loader) {
    try {
      const mod = await loader();
      const handler =
        req.method === "POST"
          ? mod.onRequestPost || mod.onRequest
          : mod.onRequestGet || mod.onRequest;
      if (!handler) {
        res.writeHead(405).end("Method Not Allowed");
        return;
      }
      const webRes = await handler({ request: await toWebRequest(req) });
      await sendWebResponse(res, webRes);
    } catch (e) {
      res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: false, error: String(e && e.message ? e.message : e) }));
    }
    return;
  }

  await serveStatic(res, pathname);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`本地预览: http://127.0.0.1:${PORT}/`);
});
