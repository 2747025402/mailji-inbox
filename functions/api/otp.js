import { json, isAllowed, messageOtp } from "../_lib/cluster.js";

// GET /api/otp?content_url=<编码后的 content_url>&ids=1299833,1299805
// 按传入顺序（最新优先）逐封取正文抽码，命中即返回
export async function onRequestGet({ request }) {
  const params = new URL(request.url).searchParams;
  const contentUrl = (params.get("content_url") || "").trim();
  const idsRaw = (params.get("ids") || "").trim();

  if (!isAllowed(contentUrl) || !idsRaw) {
    return json({ ok: false, error: "content_url 与 ids 必填" }, 400);
  }

  const ids = idsRaw
    .split(",")
    .map((x) => x.trim())
    .filter((x) => /^\d+$/.test(x))
    .slice(0, 8);

  for (const id of ids) {
    const otp = await messageOtp(contentUrl, id);
    if (otp) {
      return json({ ok: true, otp, message_id: Number(id), source: "body" });
    }
  }
  return json({ ok: true, otp: null, message_id: null, source: "body" });
}
