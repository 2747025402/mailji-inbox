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
  /(?:验证码|校验码|动态码|verification\s*code|security\s*code|login\s*code|launch\s*code|one[\s-]*time\s*(?:code|password)|passcode|pin\s*code|\bcode\b|\botp\b|\bpin\b)/gi;
const URL_RE = /(?:https?:\/\/|www\.)\S+/gi;
const LONG_TOKEN_RE = /[0-9A-Za-z_-]{12,}/g;

// 纯字母候选要排除的常见英文词
const OTP_STOPWORDS = new Set((
  "code codes verify verification email mail valid please ignore minute minutes mins " +
  "account security login sign your yours the and for with from this that have will not " +
  "are you can has was were been being more most some such only than then them they their " +
  "there these those what when where which while who whom why how all any both each few " +
  "other own same too very just now also into over after before between under again further " +
  "once here done shown below enter within received message send sent click link reset " +
  "confirm welcome thanks thank hello team support service notice info user users password " +
  "passcode one time using used use new old get set may might must shall should would could " +
  "about above does did doing make made take taken give"
).split(/\s+/));

function otpTokenOk(tok) {
  if (!tok || tok.length < 4 || tok.length > 8) return false;
  if (!/^[0-9A-Za-z]+$/.test(tok)) return false;
  if (/[0-9]/.test(tok)) return true;            // 纯数字 / 数字夹字母
  return !OTP_STOPWORDS.has(tok.toLowerCase());  // 纯字母：排除常见词
}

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

  // 1) 关键字就近取值（支持 纯数字 / 数字夹字母 / 纯字母 / 连字符）
  OTP_KEYWORD.lastIndex = 0;
  let kw;
  while ((kw = OTP_KEYWORD.exec(blob)) !== null) {
    const end = kw.index + kw[0].length;
    const tail = blob.slice(end, end + 60);

    // 连字符形式：4f9-k2
    const hre = /([0-9A-Za-z]{2,5})[-–—]([0-9A-Za-z]{2,5})/g;
    let h;
    while ((h = hre.exec(tail)) !== null) {
      const joined = h[1] + h[2];
      if (joined.length >= 4 && joined.length <= 8 &&
          /[A-Za-z]/.test(joined) && otpTokenOk(joined)) return joined;
    }

    const re = /[0-9A-Za-z]{4,8}/g;
    let t;
    while ((t = re.exec(tail)) !== null) {
      const tok = t[0];
      if (!otpTokenOk(tok)) continue;
      const gap = tail.slice(0, t.index).replace(/[^0-9A-Za-z]/g, "").length;
      if (/[0-9]/.test(tok) || gap <= 6) return tok;
    }

    const head = blob.slice(Math.max(0, kw.index - 60), kw.index);
    const all = [...head.matchAll(/[0-9A-Za-z]{4,8}/g)]
      .map((x) => x[0]).filter(otpTokenOk);
    if (all.length) return all[all.length - 1];
  }

  // 2) 独占一行的验证码
  for (const line of blob.split(/\r?\n/)) {
    const s = line.trim();
    if (otpTokenOk(s)) return s;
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
