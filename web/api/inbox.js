/* Vercel Serverless Function: /api/inbox
 * Protected admin API for viewing Facebook Page conversations, sending replies via Graph API,
 * testing Discord Webhook alerts, and updating lead statuses.
 */

const crypto = require("crypto");

function safeEqual(a, b) {
  const hashA = crypto.createHash("sha256").update(String(a || "")).digest();
  const hashB = crypto.createHash("sha256").update(String(b || "")).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function getProvidedPassword(req) {
  const headerPw = req.headers["x-admin-password"];
  if (typeof headerPw === "string" && headerPw.trim()) return headerPw.trim();
  const auth = req.headers.authorization;
  if (typeof auth === "string" && auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return "";
}

function parseBody(req) {
  if (!req.body) return {};
  if (typeof req.body === "string") {
    try {
      return JSON.parse(req.body || "{}");
    } catch {
      return {};
    }
  }
  return req.body;
}

async function sbFetch(path, options = {}) {
  const baseUrl = String(process.env.SUPABASE_URL || "").replace(/\/+$/, "");
  const secretKey = String(process.env.SUPABASE_SECRET_KEY || "").trim();
  if (!baseUrl || !secretKey) {
    throw new Error("Server misconfigured: missing SUPABASE_URL or SUPABASE_SECRET_KEY.");
  }
  const res = await fetch(`${baseUrl}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: secretKey,
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return { ok: res.ok, status: res.status, data, raw: text };
}

async function sendFacebookReply(conv, messageText) {
  const token = String(process.env.META_PAGE_ACCESS_TOKEN || "").trim();
  if (!token) {
    throw new Error("META_PAGE_ACCESS_TOKEN belum diatur di Vercel.");
  }

  if (conv.channel === "fb_dm") {
    if (!conv.sender_id) {
      throw new Error("ID pengirim Messenger tidak ditemukan.");
    }
    const res = await fetch(
      `https://graph.facebook.com/v21.0/me/messages?access_token=${encodeURIComponent(token)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipient: { id: conv.sender_id },
          messaging_type: "RESPONSE",
          message: { text: messageText }
        })
      }
    );
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json?.error?.message || `Gagal membalas DM Facebook (HTTP ${res.status}).`);
    }
    return json?.message_id || `out_${Date.now()}`;
  }

  if (conv.channel === "fb_comment") {
    const commentId = String(conv.external_id || "").replace(/^fb_comment:/, "");
    if (!commentId) {
      throw new Error("ID komentar Facebook tidak ditemukan.");
    }
    const res = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(commentId)}/comments?access_token=${encodeURIComponent(token)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: messageText })
      }
    );
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json?.error?.message || `Gagal membalas komentar Facebook (HTTP ${res.status}).`);
    }
    return json?.id || `out_${Date.now()}`;
  }

  throw new Error(`Channel "${conv.channel}" belum mendukung balas langsung.`);
}

async function handleGet(req, res) {
  const convId = String(req.query?.conversationId || "").trim();

  if (convId) {
    const [convResp, msgResp] = await Promise.all([
      sbFetch(`relaypost_inbox_conversations?id=eq.${encodeURIComponent(convId)}&limit=1`),
      sbFetch(`relaypost_inbox_messages?conversation_id=eq.${encodeURIComponent(convId)}&order=created_at.asc`)
    ]);
    if (!convResp.ok || !msgResp.ok) {
      return res.status(502).json({ ok: false, error: "Gagal membaca detail percakapan." });
    }
    const conversation = Array.isArray(convResp.data) ? convResp.data[0] : null;
    if (!conversation) {
      return res.status(404).json({ ok: false, error: "Percakapan tidak ditemukan." });
    }
    return res.status(200).json({
      ok: true,
      conversation,
      messages: Array.isArray(msgResp.data) ? msgResp.data : []
    });
  }

  const listResp = await sbFetch(
    "relaypost_inbox_conversations?select=*&order=last_inbound_at.desc&limit=200"
  );
  if (!listResp.ok) {
    return res.status(502).json({
      ok: false,
      error: "Gagal membaca tabel inbox. Pastikan web/supabase-schema.sql terbaru sudah dijalankan di Supabase."
    });
  }

  return res.status(200).json({
    ok: true,
    config: {
      hasPageToken: Boolean(String(process.env.META_PAGE_ACCESS_TOKEN || "").trim()),
      hasDiscordWebhook: Boolean(String(process.env.DISCORD_WEBHOOK_URL || "").trim()),
      hasVerifyToken: Boolean(String(process.env.META_VERIFY_TOKEN || "").trim())
    },
    conversations: Array.isArray(listResp.data) ? listResp.data : []
  });
}

async function handlePost(req, res) {
  const body = parseBody(req);

  if (body.action === "test_discord") {
    const webhookUrl = String(process.env.DISCORD_WEBHOOK_URL || "").trim();
    if (!webhookUrl) {
      return res.status(400).json({ ok: false, error: "DISCORD_WEBHOOK_URL belum diatur di environment variables." });
    }
    const baseUrl = String(process.env.PUBLIC_APP_URL || "https://relaypost-web.vercel.app").replace(/\/+$/, "");
    const dRes = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: "RelayPost Inbox",
        content: "Tes notifikasi berhasil. Webhook Discord siap menerima alert pesan masuk Facebook Page.",
        embeds: [
          {
            title: "Koneksi RelayPost Inbox Aktif",
            description: `Setiap DM atau komentar baru di Facebook Page akan muncul di channel ini. Dashboard: ${baseUrl}/inbox`,
            color: 0x1446a0,
            timestamp: new Date().toISOString()
          }
        ]
      })
    });
    if (!dRes.ok) {
      return res.status(502).json({ ok: false, error: `Discord menolak webhook (HTTP ${dRes.status}).` });
    }
    return res.status(200).json({ ok: true, sent: true });
  }

  if (body.action === "reply") {
    const id = String(body.conversationId || "").trim();
    const messageText = String(body.message || "").trim();
    if (!id || !messageText) {
      return res.status(400).json({ ok: false, error: "Isi pesan balasan tidak boleh kosong." });
    }

    const convResp = await sbFetch(`relaypost_inbox_conversations?id=eq.${encodeURIComponent(id)}&limit=1`);
    const conv = convResp.ok && Array.isArray(convResp.data) ? convResp.data[0] : null;
    if (!conv) {
      return res.status(404).json({ ok: false, error: "Percakapan tidak ditemukan." });
    }

    const externalMsgId = await sendFacebookReply(conv, messageText);
    const nowIso = new Date().toISOString();

    await Promise.all([
      sbFetch("relaypost_inbox_messages", {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({
          conversation_id: id,
          external_msg_id: externalMsgId,
          direction: "outbound",
          sender_name: "Admin Page",
          body: messageText
        })
      }),
      sbFetch(`relaypost_inbox_conversations?id=eq.${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify({
          last_message: messageText.slice(0, 500),
          last_direction: "outbound",
          status: "replied",
          unread_count: 0,
          last_outbound_at: nowIso
        })
      })
    ]);

    return res.status(200).json({ ok: true, externalMsgId });
  }

  return res.status(400).json({ ok: false, error: "Aksi tidak dikenali." });
}

async function handlePatch(req, res) {
  const body = parseBody(req);
  const id = String(body.id || "").trim();
  const status = String(body.status || "").trim();
  if (!id || !["needs_reply", "replied", "closed"].includes(status)) {
    return res.status(400).json({ ok: false, error: "Parameter id atau status tidak valid." });
  }

  const patch = { status };
  if (status !== "needs_reply") patch.unread_count = 0;

  const upd = await sbFetch(`relaypost_inbox_conversations?id=eq.${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify(patch)
  });
  if (!upd.ok) {
    return res.status(502).json({ ok: false, error: "Gagal mengubah status percakapan." });
  }
  return res.status(200).json({ ok: true, conversation: upd.data?.[0] || null });
}

async function handleDelete(req, res) {
  const body = parseBody(req);
  const id = String(req.query?.id || body.id || "").trim();
  if (!id) {
    return res.status(400).json({ ok: false, error: "Parameter id wajib diisi." });
  }
  const del = await sbFetch(`relaypost_inbox_conversations?id=eq.${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: { Prefer: "return=minimal" }
  });
  if (!del.ok) {
    return res.status(502).json({ ok: false, error: "Gagal menghapus percakapan." });
  }
  return res.status(200).json({ ok: true, deleted: id });
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.status(204).end();

  const expectedPassword = String(process.env.ADMIN_PASSWORD || "").trim();
  if (!expectedPassword) {
    return res.status(500).json({ ok: false, error: "ADMIN_PASSWORD belum diatur." });
  }

  const provided = getProvidedPassword(req);
  if (!provided || !safeEqual(provided, expectedPassword)) {
    return res.status(401).json({ ok: false, error: "Password admin salah." });
  }

  try {
    if (req.method === "GET") return await handleGet(req, res);
    if (req.method === "POST") return await handlePost(req, res);
    if (req.method === "PATCH") return await handlePatch(req, res);
    if (req.method === "DELETE") return await handleDelete(req, res);
    return res.status(405).json({ ok: false, error: "Method tidak didukung." });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err && err.message ? err.message : "Terjadi kesalahan internal."
    });
  }
};
