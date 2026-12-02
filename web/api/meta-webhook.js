/* Vercel Serverless Function: GET & POST /api/meta-webhook
 * Receives Facebook Page Messenger DMs & Page Feed Comments, stores them in Supabase,
 * and forwards instant alerts to Discord Webhook.
 *
 * Environment Variables:
 *   SUPABASE_URL, SUPABASE_SECRET_KEY
 *   META_VERIFY_TOKEN        (custom secret string for Meta webhook verification)
 *   META_APP_SECRET          (optional, recommended for X-Hub-Signature-256 verification)
 *   META_PAGE_ACCESS_TOKEN   (optional, used to resolve sender names)
 *   META_PAGE_ID             (optional, skips outbound Page's own comments)
 *   DISCORD_WEBHOOK_URL      (optional, Discord channel webhook for instant alerts)
 *   PUBLIC_APP_URL           (optional, e.g. https://relaypost-web.vercel.app)
 */

const crypto = require("crypto");

const HOT_LEAD_KEYWORDS = [
  "harga",
  "berapa",
  "minat",
  "mau",
  "order",
  "pesan",
  "beli",
  "ongkir",
  "cod",
  "stok",
  "ready",
  "lokasi",
  "alamat",
  "wa",
  "whatsapp",
  "dm",
  "info"
];

function isHotLeadText(text) {
  const lower = String(text || "").toLowerCase();
  if (!lower) return false;
  return HOT_LEAD_KEYWORDS.some((kw) => new RegExp(`\\b${kw}\\b`, "i").test(lower));
}

async function readBody(req) {
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) {
    return { raw: null, json: req.body };
  }
  if (typeof req.body === "string") {
    try {
      return { raw: req.body, json: JSON.parse(req.body || "{}") };
    } catch {
      return { raw: req.body, json: {} };
    }
  }
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  try {
    return { raw, json: raw ? JSON.parse(raw) : {} };
  } catch {
    return { raw, json: {} };
  }
}

function verifyMetaSignature(req, rawBody) {
  const appSecret = String(process.env.META_APP_SECRET || "").trim();
  if (!appSecret || !rawBody) return true;
  const sig = String(req.headers["x-hub-signature-256"] || "").trim();
  if (!sig.startsWith("sha256=")) return false;
  const expected = "sha256=" + crypto.createHmac("sha256", appSecret).update(rawBody).digest("hex");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function sbFetch(path, options = {}) {
  const baseUrl = String(process.env.SUPABASE_URL || "").replace(/\/+$/, "");
  const secretKey = String(process.env.SUPABASE_SECRET_KEY || "").trim();
  if (!baseUrl || !secretKey) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_SECRET_KEY.");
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

async function resolveFbSenderName(senderId) {
  const token = String(process.env.META_PAGE_ACCESS_TOKEN || "").trim();
  if (!token || !senderId) return `Pengguna ${String(senderId).slice(-6)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(senderId)}?fields=name&access_token=${encodeURIComponent(token)}`,
      { signal: controller.signal }
    );
    if (!res.ok) return `Pengguna ${String(senderId).slice(-6)}`;
    const json = await res.json();
    return json?.name || `Pengguna ${String(senderId).slice(-6)}`;
  } catch {
    return `Pengguna ${String(senderId).slice(-6)}`;
  } finally {
    clearTimeout(timer);
  }
}

async function sendDiscordAlert({ channel, senderName, messageText, isHotLead, postUrl }) {
  const webhookUrl = String(process.env.DISCORD_WEBHOOK_URL || "").trim();
  if (!webhookUrl) return;

  const baseUrl = String(process.env.PUBLIC_APP_URL || "https://relaypost-web.vercel.app").replace(/\/+$/, "");
  const channelLabel =
    channel === "fb_dm"
      ? "Facebook Page DM"
      : channel === "fb_comment"
        ? "Komentar Facebook Page"
        : "WhatsApp Business";

  const fields = [
    { name: "Sumber", value: channelLabel, inline: true },
    { name: "Pengirim", value: String(senderName || "Pengguna"), inline: true },
    { name: "Prioritas", value: isHotLead ? "Hot Lead (Kata Kunci Beli)" : "Pesan Masuk", inline: true },
    { name: "Isi Pesan", value: String(messageText || "-").slice(0, 1000) }
  ];

  if (postUrl) {
    fields.push({ name: "Postingan Terkait", value: postUrl });
  }
  fields.push({ name: "Balas di Dashboard", value: `${baseUrl}/inbox` });

  await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      username: "RelayPost Inbox",
      content: isHotLead ? "**[HOT LEAD]** Calon pembeli baru masuk:" : "Pesan masuk baru di Facebook Page:",
      embeds: [
        {
          title: `${channelLabel}: ${senderName || "Pengguna"}`,
          color: isHotLead ? 0x166534 : 0x1446a0,
          fields,
          timestamp: new Date().toISOString()
        }
      ]
    })
  }).catch(() => {});
}

async function recordInboundEvent({
  channel,
  externalId,
  externalMsgId,
  senderId,
  senderName,
  postId,
  postUrl,
  text,
  rawPayload
}) {
  const nowIso = new Date().toISOString();
  const hot = isHotLeadText(text);

  // Check existing conversation
  const existingResp = await sbFetch(
    `relaypost_inbox_conversations?external_id=eq.${encodeURIComponent(externalId)}&select=id,unread_count,is_hot_lead&limit=1`
  );
  const existing = existingResp.ok && Array.isArray(existingResp.data) ? existingResp.data[0] : null;

  let conversationId = existing?.id || null;

  if (existing) {
    await sbFetch(`relaypost_inbox_conversations?id=eq.${encodeURIComponent(existing.id)}`, {
      method: "PATCH",
      body: JSON.stringify({
        sender_name: senderName || undefined,
        last_message: String(text || "").slice(0, 500),
        last_direction: "inbound",
        status: "needs_reply",
        is_hot_lead: Boolean(existing.is_hot_lead || hot),
        unread_count: (Number(existing.unread_count) || 0) + 1,
        last_inbound_at: nowIso
      })
    });
  } else {
    const ins = await sbFetch("relaypost_inbox_conversations", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        channel,
        external_id: externalId,
        sender_id: senderId || null,
        sender_name: senderName || "Pengguna Facebook",
        post_id: postId || null,
        post_url: postUrl || null,
        last_message: String(text || "").slice(0, 500),
        last_direction: "inbound",
        status: "needs_reply",
        is_hot_lead: hot,
        unread_count: 1,
        last_inbound_at: nowIso
      })
    });
    const created = ins.ok && Array.isArray(ins.data) ? ins.data[0] : null;
    conversationId = created?.id || null;
  }

  if (conversationId) {
    await sbFetch("relaypost_inbox_messages", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
      body: JSON.stringify({
        conversation_id: conversationId,
        external_msg_id: externalMsgId || null,
        direction: "inbound",
        sender_name: senderName || "Pengguna Facebook",
        body: String(text || ""),
        raw_payload: rawPayload || null
      })
    });
  }

  await sendDiscordAlert({
    channel,
    senderName,
    messageText: text,
    isHotLead: hot,
    postUrl
  });
}

module.exports = async function handler(req, res) {
  if (req.method === "GET") {
    const mode = req.query?.["hub.mode"];
    const token = req.query?.["hub.verify_token"];
    const challenge = req.query?.["hub.challenge"];
    const expected = String(process.env.META_VERIFY_TOKEN || "").trim();

    if (!expected) {
      return res.status(500).send("META_VERIFY_TOKEN not configured.");
    }
    if (mode === "subscribe" && token === expected) {
      return res.status(200).send(String(challenge || ""));
    }
    return res.status(403).send("Verification failed.");
  }

  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed." });
  }

  try {
    const { raw, json: body } = await readBody(req);
    if (!verifyMetaSignature(req, raw)) {
      return res.status(401).json({ ok: false, error: "Invalid Meta signature." });
    }

    if (body?.object === "page" && Array.isArray(body.entry)) {
      const pageId = String(process.env.META_PAGE_ID || "").trim();

      for (const entry of body.entry) {
        // 1. Facebook Page Messenger DMs
        if (Array.isArray(entry.messaging)) {
          for (const ev of entry.messaging) {
            if (!ev.message || ev.message.is_echo) continue;
            const senderId = String(ev.sender?.id || "");
            if (!senderId || (pageId && senderId === pageId)) continue;

            const text =
              ev.message.text ||
              (Array.isArray(ev.message.attachments) && ev.message.attachments.length
                ? `[Lampiran ${ev.message.attachments[0].type || "media"}]`
                : "[Pesan masuk]");

            const senderName = await resolveFbSenderName(senderId);
            await recordInboundEvent({
              channel: "fb_dm",
              externalId: `fb_dm:${senderId}`,
              externalMsgId: ev.message.mid || `dm_${Date.now()}`,
              senderId,
              senderName,
              text,
              rawPayload: ev
            });
          }
        }

        // 2. Facebook Page Feed Comments
        if (Array.isArray(entry.changes)) {
          for (const change of entry.changes) {
            if (change.field !== "feed" || !change.value) continue;
            const val = change.value;
            if (val.item !== "comment" || val.verb !== "add") continue;

            const senderId = String(val.from?.id || "");
            if (pageId && senderId === pageId) continue;

            const commentId = String(val.comment_id || "");
            const postId = String(val.post_id || "");
            if (!commentId) continue;

            const senderName = String(val.from?.name || "Pengguna Facebook");
            const text = String(val.message || "[Komentar media]");
            const postUrl = val.post?.permalink_url || (postId ? `https://www.facebook.com/${postId}` : "");

            await recordInboundEvent({
              channel: "fb_comment",
              externalId: `fb_comment:${commentId}`,
              externalMsgId: commentId,
              senderId,
              senderName,
              postId,
              postUrl,
              text,
              rawPayload: val
            });
          }
        }
      }
    }

    // TODO: Next phase - handle body.object === "whatsapp_business_account" when WA Business Cloud API is ready.
    return res.status(200).json({ ok: true, received: true });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err && err.message ? err.message : "Webhook processing error."
    });
  }
};

// Disable default body parsing on Vercel so X-Hub-Signature-256 validates exact raw bytes.
module.exports.config = {
  api: {
    bodyParser: false
  }
};
