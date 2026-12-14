import { json, upstream, CLUSTER } from "../_lib/cluster.js";

// POST /api/resolve  { email, api_url }  ->  { ok, mailbox } | { ok:false, error }
export async function onRequestPost({ request }) {
  let payload;
  try {
    payload = await request.json();
  } catch {
    return json({ ok: false, error: "请求体不是合法 JSON" }, 400);
  }

  const email = String(payload?.email || "").trim();
  const apiUrl = String(payload?.api_url || "").trim();
  if (!email || !apiUrl) {
    return json({ ok: false, error: "email 与 api_url 必填" }, 400);
  }
  if (!/^https?:\/\//i.test(apiUrl)) {
    return json({ ok: false, error: "api_url 必须是 http(s) 链接" }, 400);
  }

  try {
    const res = await upstream(CLUSTER + "/public/inbox/resolve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, api_url: apiUrl }),
    });
    const text = await res.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      return json({ ok: false, error: "上游返回非 JSON", status: res.status });
    }
    if (!res.ok || !data.mailbox) {
      return json({
        ok: false,
        error: data.error || `HTTP ${res.status}`,
        status: res.status,
      });
    }
    return json({ ok: true, mailbox: data.mailbox });
  } catch (e) {
    return json({ ok: false, error: String(e && e.message ? e.message : e) });
  }
}
