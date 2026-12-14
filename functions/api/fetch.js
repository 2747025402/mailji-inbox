import { json, upstream, isAllowed } from "../_lib/cluster.js";

// GET /api/fetch?url=<编码后的目标地址>
// 只代理白名单域，原样回传上游状态/关键响应头/JSON 与原始文本
export async function onRequestGet({ request }) {
  const target = new URL(request.url).searchParams.get("url") || "";
  if (!isAllowed(target)) {
    return json({ ok: false, error: "目标不在白名单内" }, 400);
  }

  try {
    const res = await upstream(target);
    const raw = await res.text();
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
    return json({
      ok: false,
      error: String(e && e.message ? e.message : e),
    });
  }
}
