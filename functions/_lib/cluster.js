// 公共工具：cluster 取件接口的代理与验证码抽取
// 与本地版 server.py 行为保持一致

export const CLUSTER = "https://cluster.lzyozs.online";

// 只允许代理到这几个域，避免部署成公开的开放代理（SSRF）
export const ALLOWED_HOSTS = ["cluster.lzyozs.online", "mail.lzyozs.online"];

export const ORIGIN_HEADERS = {
  Origin: CLUSTER,
  Referer: CLUSTER + "/inbox/",
};

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*",
    },
  });
}

export function isAllowed(target) {
  try {
    const u = new URL(target);
    if (!/^https?:$/.test(u.protocol)) return false;
    return ALLOWED_HOSTS.includes(u.hostname);
  } catch {
    return false;
  }
}

export async function upstream(target, init = {}) {
  const headers = {
    "User-Agent": UA,
    Accept: "application/json, text/plain, */*",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    ...ORIGIN_HEADERS,
    ...(init.headers || {}),
  };
  return fetch(target, { ...init, headers, redirect: "follow" });
}

// 上游偶发 TLS 中途断连（本地版对应 [SSL: UNEXPECTED_EOF_WHILE_READING]），
// Workers 里表现为 fetch 直接抛异常。这类是瞬时故障，重试即可恢复。
const TRANSIENT = /network|connection|reset|eof|timeout|aborted|fetch failed|terminated|other side closed/i;

export async function fetchText(target, init = {}, retries = 3) {
  let lastErr;
  for (let i = 0; i < retries; i++) {
    try {
      const res = await upstream(target, init);
      const raw = await res.text();
      return { res, raw };
    } catch (e) {
      lastErr = e;
      const msg = String((e && e.message) || e);
      if (!TRANSIENT.test(msg) || i === retries - 1) break;
      await new Promise((r) => setTimeout(r, 300 * 2 ** i));
    }
  }
  throw lastErr;
}

/* ---------------- 验证码抽取 ---------------- */

const OTP_KEYWORD =
  /(?:验证码|校验码|动态码|verification\s*code|security\s*code|login\s*code|launch\s*code|one[\s-]*time\s*(?:code|password)|passcode|pin\s*code|\bcode\b|\botp\b|\bpin\b)/i;
const OTP_NUM_SRC = "(?<![0-9A-Za-z])(\\d{4,8})(?![0-9A-Za-z])";
const URL_RE = /(?:https?:\/\/|www\.)\S+/gi;
const LONG_TOKEN_RE = /[0-9A-Za-z_-]{12,}/g;

function cleanBody(text, html) {
  const blob =
    (text || "") + "\n" + String(html || "").replace(/<[^>]+>/g, " ");
  return blob
    .replace(URL_RE, " ")
    .replace(LONG_TOKEN_RE, " ")
    .replace(/[ \t\u00a0]+/g, " ");
}

export function extractOtp(text, html) {
  const blob = cleanBody(text, html);

  // 1) 关键字就近取值
  const kw = OTP_KEYWORD.exec(blob);
  if (kw) {
    const end = kw.index + kw[0].length;
    const tail = blob.slice(end, end + 60);
    const hit = new RegExp(OTP_NUM_SRC).exec(tail);
    if (hit) return hit[1];
    const head = blob.slice(Math.max(0, kw.index - 60), kw.index);
    const all = [...head.matchAll(new RegExp(OTP_NUM_SRC, "g"))];
    if (all.length) return all[all.length - 1][1];
  }

  // 2) 独占一行的 4-8 位数字
  for (const line of blob.split(/\r?\n/)) {
    const s = line.trim();
    if (/^\d{4,8}$/.test(s)) return s;
  }
  return null;
}

export async function messageOtp(contentUrl, messageId) {
  const u = new URL(contentUrl);
  u.pathname = u.pathname.replace(/\/+$/, "") + "/" + encodeURIComponent(String(messageId));
  try {
    const { res, raw } = await fetchText(u.toString());
    if (!res.ok) return null;
    const data = JSON.parse(raw);
    return extractOtp(data.text || "", data.html || "");
  } catch {
    return null;
  }
}
