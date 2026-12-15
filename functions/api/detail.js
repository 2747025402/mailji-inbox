import { json, extractOtp } from "../_lib/cluster.js";
import { isRef, upDetail } from "../_lib/providers.js";

// GET /api/detail?ref=loveai8://TOKEN&id=0
export async function onRequestGet({ request }) {
  const p = new URL(request.url).searchParams;
  const ref = (p.get("ref") || "").trim();
  const id = (p.get("id") || "").trim();

  if (!isRef(ref) || !id) {
    return json({ ok: false, error: "ref 与 id 必填" }, 400);
  }

  try {
    const m = await upDetail(ref, id);
    return json({
      ok: true,
      message: {
        id: m.id,
        subject: m.subject || "",
        from: m.from || "",
        received_at: m.received_at || "",
        text: m.text || "",
        html: m.html || "",
        otp: extractOtp(m.text || "", m.html || ""),
      },
    });
  } catch (e) {
    const status = e && e.status;
    return json({
      ok: false,
      status: status || 502,
      error: String((e && e.message) || e),
    });
  }
}
