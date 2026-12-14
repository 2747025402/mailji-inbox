import { json, fetchText, isAllowed } from "../_lib/cluster.js";

// GET /api/fetch?url=<编码后的目标地址>
// 只代理白名单域，原样回传上游状态/关键响应头/JSON 与原始文本
export async function onRequestGet({ request }) {
  const target = new URL(request.url).searchParams.get("url") || "";
  if (!isAllowed(target)) {
    return json({ ok: false, error: "目标不在白名单内" }, 400);
  }

  try {
    const { res, raw } = await fetchText(target);
    let data = null;
    try {
      data = JSON.parse(raw);
    } catch {
      data = null;
    }
    return json({
      ok: true,
      status: res.status,
      content_type: res.headers.get("Content-Type") || "",
      otp_cursor: res.headers.get("X-OTP-Cursor"),
      otp_wait_status: res.headers.get("X-OTP-Wait-Status"),
      retry_after: res.headers.get("Retry-After"),
      json: data,
      raw,
    });
  } catch (e) {
    const msg = String((e && e.message) || e);
    const friendly = /eof|reset|network|connection|terminated|other side closed|fetch failed/i.test(msg)
      ? "上游连接被对端中断，已自动重试仍失败，稍后再试"
      : /timeout|aborted/i.test(msg)
        ? "上游响应超时，稍后再试"
        : msg;
    return json({ ok: false, error: friendly, detail: msg });
  }
}
