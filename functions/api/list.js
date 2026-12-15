import { json } from "../_lib/cluster.js";
import { isRef, upList } from "../_lib/providers.js";

// GET /api/list?ref=loveai8://TOKEN&limit=50&offset=0
// 多上游统一邮件列表入口（loveai8 / tongsheep）
export async function onRequestGet({ request }) {
  const p = new URL(request.url).searchParams;
  const ref = (p.get("ref") || "").trim();
  const limit = Math.min(Math.max(parseInt(p.get("limit") || "50", 10) || 50, 1), 200);
  const offset = Math.max(parseInt(p.get("offset") || "0", 10) || 0, 0);

  if (!isRef(ref)) {
    return json({ ok: false, error: "ref 无效" }, 400);
  }

  try {
    const items = (await upList(ref)) || [];
    const page = items.slice(offset, offset + limit);
    return json({
      ok: true,
      total: items.length,
      limit,
      offset,
      messages: page.map((m) => ({
        id: m.id,
        subject: m.subject || "",
        from: m.from || "",
        received_at: m.received_at || "",
        preview: m.preview || "",
        content_state: "available",
      })),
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
