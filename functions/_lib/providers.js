// 多上游适配：loveai8 / tongsheep
// 与本地版 api_server.py 的 loveai8_list / tongsheep_list 保持一致

export const LOVEAI8_HOST = "mail-api.loveai8.cc";
export const TONGSHEEP_HOST = "icloud.tongsheep.cyou";
export const TONGSHEEP_API = "https://icloud.tongsheep.cyou/api/v1/mail/view";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/* ---------------- 工具 ---------------- */

function cfemail(hexs) {
  try {
    const r = parseInt(hexs.slice(0, 2), 16);
    let out = "";
    for (let i = 2; i < hexs.length; i += 2) {
      out += String.fromCharCode(parseInt(hexs.slice(i, i + 2), 16) ^ r);
    }
    return out;
  } catch {
    return "";
  }
}

function decodeCf(raw) {
  return String(raw || "").replace(
    /<a[^>]*data-cfemail="([0-9a-fA-F]+)"[^>]*>.*?<\/a>/gs,
    (m, h) => cfemail(h)
  );
}

function stripTags(s) {
  return String(s || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/[ \t\r\f\v]+/g, " ")
    .trim();
}

function htmlToText(h) {
  return stripTags(String(h || "").replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, " "));
}

// 解码 =?UTF8?B?5rex5oOF?= 这类邮件头编码
function decodeRfc2047(s) {
  if (!s) return "";
  return String(s).replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (m, cs, enc, data) => {
    try {
      let bytes;
      if (enc.toUpperCase() === "B") {
        const bin = atob(data + "=".repeat((4 - (data.length % 4)) % 4));
        bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      } else {
        const str = data.replace(/_/g, " ");
        bytes = new TextEncoder().encode(decodeURIComponent(str.replace(/%/g, "%")));
      }
      let label = (cs || "utf-8").toLowerCase();
      if (label === "utf8") label = "utf-8";
      if (label === "gbk" || label === "gb2312") label = "gb18030";
      return new TextDecoder(label).decode(bytes);
    } catch {
      return m;
    }
  });
}

async function httpText(url, init = {}, timeoutMs = 30000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...init,
      headers: { "User-Agent": UA, ...(init.headers || {}) },
      signal: ctrl.signal,
    });
    const raw = await res.text();
    return { res, raw };
  } finally {
    clearTimeout(timer);
  }
}

/* ---------------- 上游识别 ---------------- */

export function providerOf(url) {
  try {
    const h = new URL(url).hostname.toLowerCase();
    if (h === LOVEAI8_HOST) return "loveai8";
    if (h === TONGSHEEP_HOST) return "tongsheep";
  } catch {}
  return "cluster";
}

export function providerRef(url) {
  const p = providerOf(url);
  if (p === "loveai8") {
    const m = String(url || "").match(/\/site\/mail\/(?:messages|view)\/([A-Za-z0-9_-]+)/);
    if (!m) throw new Error("无法从链接识别 loveai8 凭证");
    return "loveai8://" + m[1];
  }
  if (p === "tongsheep") {
    const m = String(url || "").match(/[?&]token=([A-Za-z0-9_-]+)/);
    if (!m) throw new Error("无法从链接识别 tongsheep 凭证");
    return "tongsheep://" + m[1];
  }
  return null;
}

export function isRef(cu) {
  return /^(loveai8|tongsheep):\/\//.test(String(cu || ""));
}

export function refParts(ref) {
  const s = String(ref || "");
  for (const scheme of ["loveai8", "tongsheep"]) {
    const pre = scheme + "://";
    if (s.startsWith(pre)) {
      const rest = s.slice(pre.length).split("?")[0].split("#")[0];
      const segs = rest.split("/").filter(Boolean);
      if (!segs.length) return [scheme, "", ""];
      return [scheme, segs[0], segs[1] || ""];
    }
  }
  return [null, null, null];
}

/* ---------------- loveai8 ---------------- */

export async function loveai8List(token) {
  const { res, raw } = await httpText(
    `https://${LOVEAI8_HOST}/site/mail/view/${token}`
  );
  if (!res.ok) throw new Error(`loveai8 HTTP ${res.status}`);
  const items = [];
  const re = /<article id="message-(\d+)"[^>]*>([\s\S]*?)<\/article>/g;
  let m;
  while ((m = re.exec(raw)) !== null) {
    const idx = m[1];
    const seg = m[2];
    const h2 = seg.match(/<h2>([\s\S]*?)<\/h2>/);
    const subject = h2 ? decodeRfc2047(stripTags(decodeCf(h2[1]))) : "";
    const tm = seg.match(/<strong>时间<\/strong>\s*([^<]+)/);
    const received = tm ? tm[1].trim() : "";
    const fm = seg.match(/<strong>发件人<\/strong>([\s\S]*?)<\/span>/);
    const sender = fm ? decodeRfc2047(stripTags(decodeCf(fm[1]))) : "";
    const sd = seg.match(/srcdoc="([^"]*)"/);
    const bodyHtml = sd ? htmlUnescape(sd[1]) : "";
    items.push({
      id: Number(idx),
      subject,
      from: sender,
      received_at: received,
      text: htmlToText(bodyHtml),
      html: bodyHtml,
    });
  }
  return items;
}

function htmlUnescape(s) {
  return String(s || "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'").replace(/&#x2F;/g, "/")
    .replace(/&amp;/g, "&");
}

export async function loveai8Json(token) {
  const { res, raw } = await httpText(
    `https://${LOVEAI8_HOST}/site/mail/messages/${token}`
  );
  if (!res.ok) throw new Error(`loveai8 HTTP ${res.status}`);
  return JSON.parse(raw);
}

/* ---------------- tongsheep ---------------- */

export async function tongsheepList(token) {
  const line = `https://${TONGSHEEP_HOST}/mail-viewer?token=${token}`;
  const { res, raw } = await httpText(TONGSHEEP_API, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: `https://${TONGSHEEP_HOST}`,
      Referer: `https://${TONGSHEEP_HOST}/mail-viewer`,
    },
    body: JSON.stringify({ input: line, message_id: "", after_id: "", trash: false }),
  });
  if (!res.ok) {
    let detail = "";
    try {
      const j = JSON.parse(raw);
      detail = (j.error && (j.error.message || j.error.code)) || "";
    } catch {}
    const err = new Error(
      res.status === 503
        ? "上游维护中" + (detail ? "：" + detail : "")
        : `tongsheep HTTP ${res.status}` + (detail ? "：" + detail : "")
    );
    err.status = res.status;
    throw err;
  }
  const data = JSON.parse(raw);
  const items = (data.items || []).map((it) => {
    const body = it.body || "";
    const isHtml = it.body_type === "html";
    return {
      id: it.id || "",
      subject: decodeRfc2047(it.subject || ""),
      from: decodeRfc2047(it.sender || ""),
      received_at: it.received_at || "",
      text: isHtml ? htmlToText(body) : body,
      html: isHtml ? body : "",
      preview: it.preview || "",
      otp: it.otp || "",
    };
  });
  return { items, address: data.address || "" };
}

/* ---------------- 统一入口 ---------------- */

export async function upList(ref) {
  const [prov, token] = refParts(ref);
  if (prov === "loveai8") return await loveai8List(token);
  if (prov === "tongsheep") return (await tongsheepList(token)).items;
  return null;
}

export async function upDetail(ref, mid) {
  const items = (await upList(ref)) || [];
  const hit = items.find((it) => String(it.id) === String(mid));
  if (!hit) throw new Error("邮件不存在: " + mid);
  return hit;
}
