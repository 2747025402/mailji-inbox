import { json, extractOtp } from "../_lib/cluster.js";
import { isRef, refParts, upList, loveai8Json } from "../_lib/providers.js";

// GET /api/upotp?ref=loveai8://TOKEN
// 多上游统一验证码入口：loveai8 先用 JSON 端点，再落到列表正文
export async function onRequestGet({ request }) {
  const ref = (new URL(request.url).searchParams.get("ref") || "").trim();
  if (!isRef(ref)) {
    return json({ ok: false, error: "ref 无效" }, 400);
  }

  try {
    const [prov, token] = refParts(ref);

    if (prov === "loveai8") {
      // loveai8 的 /messages/<token> 直接给最新验证码，最快
      try {
        const j = await loveai8Json(token);
        const code = String(j.code || "").trim();
        if (code) {
          return json({
            ok: true,
            found: true,
            otp: code,
            message_id: null,
            subject: j.subject || "",
            received_at: j.time || "",
            from: j.from || "",
          });
        }
      } catch { /* 落到列表正文 */ }
    }

    const items = (await upList(ref)) || [];
    for (const it of items) {
      const code = (it.otp || "").trim() || extractOtp(
        (it.text || "") + "\n" + (it.preview || ""),
        it.html || ""
      );
      if (code) {
        return json({
          ok: true,
          found: true,
          otp: code,
          message_id: it.id,
          subject: it.subject || "",
          received_at: it.received_at || "",
          from: it.from || "",
        });
      }
    }
    return json({ ok: true, found: false });
  } catch (e) {
    const status = e && e.status;
    return json({
      ok: false,
      status: status || 502,
      error: String((e && e.message) || e),
    });
  }
}
