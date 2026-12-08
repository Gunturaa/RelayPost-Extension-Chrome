importScripts("../shared/spintax.js", "../shared/media-db.js", "../shared/license.js");

const FB_TOKEN_TTL_MS = 14 * 60 * 1000;
const SAFETY_DAILY_LIMIT = 200;
const SCHED_ALARM = "__sched_wakeup";
const SCHED_PREWAKE_ALARM = "__sched_prewake";
const COMMENT_ALARM = "__comment_wakeup";

const ENGINE_LOG_KEY = "relayEngineLogs";
const MAX_LOG_ENTRIES = 600;

let activeAbort = false;
let activeLoopRunning = false;

async function getOrCreateDeviceId() {
  const { relayDeviceId } = await lsGet("relayDeviceId");
  if (relayDeviceId) return relayDeviceId;
  const fresh = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  await lsSet({ relayDeviceId: fresh });
  return fresh;
}

async function verifyLicenseRemote(licenseKey, deviceId) {
  const cfg = self.RelayLicense.LICENSE_CONFIG;
  if (!cfg.verifyEndpoint) {
    // Local / staging mode before production server is connected
    if (/^RLY-PRO-[A-Z0-9-]{4,32}$/.test(licenseKey)) {
      return {
        valid: true,
        plan: "pro",
        expiresAt: null,
        customerEmail: null,
        mode: "local-dev"
      };
    }
    return { valid: false, error: "Format kunci uji lokal harus diawali RLY-PRO- (contoh: RLY-PRO-2026-DEMO)." };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(cfg.verifyEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ licenseKey, deviceId, product: "relaypost" }),
      signal: controller.signal
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || !data.valid) {
      const rejected = res.status === 400 || res.status === 403 || res.status === 404;
      return {
        valid: false,
        rejected,
        error: data?.error || data?.message || `License validation failed (HTTP ${res.status}).`
      };
    }
    return {
      valid: true,
      rejected: false,
      plan: data.plan === "pro" || data.valid ? "pro" : "free",
      expiresAt: data.expiresAt || null,
      customerEmail: data.customerEmail || null,
      mode: "remote"
    };
  } catch (err) {
    return {
      valid: false,
      rejected: false,
      error: err?.name === "AbortError" ? "License server timed out." : "Could not reach license server."
    };
  } finally {
    clearTimeout(timer);
  }
}

async function getLicenseState(forceRevalidate = false) {
  const { relayLicense = null } = await lsGet("relayLicense");
  const cfg = self.RelayLicense.LICENSE_CONFIG;
  const base = relayLicense || { plan: "free", status: "free", licenseKey: "", expiresAt: null, verifiedAt: 0, mode: cfg.verifyEndpoint ? "remote" : "local-dev" };

  if (
    cfg.verifyEndpoint &&
    base.licenseKey &&
    (forceRevalidate || Date.now() - (Number(base.verifiedAt) || 0) > cfg.revalidateIntervalMs)
  ) {
    const deviceId = await getOrCreateDeviceId();
    const check = await verifyLicenseRemote(base.licenseKey, deviceId);
    if (check.valid) {
      const updated = {
        ...base,
        plan: check.plan,
        status: "active",
        expiresAt: check.expiresAt,
        customerEmail: check.customerEmail,
        verifiedAt: Date.now(),
        mode: check.mode
      };
      await lsSet({ relayLicense: updated });
      return updated;
    }
    if (check.rejected || forceRevalidate) {
      const revoked = { ...base, plan: "free", status: "inactive", verifiedAt: Date.now() };
      await lsSet({ relayLicense: revoked });
      return revoked;
    }
  }
  return base;
}

async function activateLicenseKey(rawKey) {
  const key = self.RelayLicense.normalizeKey(rawKey);
  if (!key || key.length < 8) {
    return { ok: false, error: "Masukkan kode lisensi yang valid." };
  }
  const deviceId = await getOrCreateDeviceId();
  const res = await verifyLicenseRemote(key, deviceId);
  if (!res.valid) {
    return { ok: false, error: res.error || "Kode lisensi tidak valid." };
  }
  const record = {
    licenseKey: key,
    plan: res.plan || "pro",
    status: "active",
    expiresAt: res.expiresAt || null,
    customerEmail: res.customerEmail || null,
    verifiedAt: Date.now(),
    mode: res.mode || "remote"
  };
  await lsSet({ relayLicense: record });
  return { ok: true, license: record };
}

async function deactivateLicense() {
  const cfg = self.RelayLicense.LICENSE_CONFIG;
  const { relayLicense = null } = await lsGet("relayLicense");

  if (cfg.verifyEndpoint && relayLicense?.licenseKey) {
    const deviceId = await getOrCreateDeviceId();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      await fetch(cfg.verifyEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          action: "deactivate",
          licenseKey: relayLicense.licenseKey,
          deviceId,
          product: "relaypost"
        }),
        signal: controller.signal
      });
    } catch {
      // Best-effort remote release; always allow local deactivation.
    } finally {
      clearTimeout(timer);
    }
  }

  const freeState = { plan: "free", status: "free", licenseKey: "", expiresAt: null, verifiedAt: Date.now() };
  await lsSet({ relayLicense: freeState });
  return { ok: true, license: freeState };
}

async function setToolbarBadge(text, color) {
  try {
    await chrome.action.setBadgeText({ text: String(text || "") });
    if (color) {
      await chrome.action.setBadgeBackgroundColor({ color });
    }
    if (chrome.action.setBadgeTextColor) {
      await chrome.action.setBadgeTextColor({ color: "#FFFFFF" }).catch(() => {});
    }
  } catch {
    // Ignore badge API errors when action unavailable.
  }
}

function formatBadgeProgress(done, total) {
  const full = `${done}/${total}`;
  return full.length <= 4 ? full : `${done}`;
}

async function checkGroupsHealth(groups) {
  const list = Array.isArray(groups) ? groups.slice(0, 60) : [];
  const results = [];
  for (const g of list) {
    const url = g && g.url;
    if (!url) continue;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch(url, {
        credentials: "include",
        redirect: "follow",
        signal: controller.signal,
        headers: { Accept: "text/html,application/xhtml+xml" }
      });
      if (!res.ok) {
        results.push({ url, status: "unavailable", reason: `HTTP ${res.status}` });
      } else if (res.url.includes("/login") || res.url.includes("/checkpoint")) {
        results.push({ url, status: "unavailable", reason: "Login required" });
      } else {
        const html = await res.text();
        if (/group is archived|grup ini diarsipkan|archived this group|mengarsipkan grup ini/i.test(html)) {
          results.push({ url, status: "archived", reason: "Archived" });
        } else if (/this content isn'?t available|konten ini tidak tersedia|halaman ini tidak tersedia/i.test(html)) {
          results.push({ url, status: "unavailable", reason: "Unavailable" });
        } else if (/"viewer_join_state"\s*:\s*"CAN_JOIN"|"join_status"\s*:\s*"NOT_A_MEMBER"/i.test(html)) {
          results.push({ url, status: "unavailable", reason: "Not a member" });
        } else {
          results.push({ url, status: "ok", reason: "Active" });
        }
      }
    } catch (err) {
      results.push({ url, status: "unavailable", reason: err?.name === "AbortError" ? "Timeout" : "Network error" });
    } finally {
      clearTimeout(timer);
    }
    await sleep(220);
  }
  return { ok: true, results };
}

async function lsGet(keys) {
  return chrome.storage.local.get(keys);
}

async function lsSet(obj) {
  return chrome.storage.local.set(obj);
}

async function ssGet(keys) {
  return chrome.storage.session.get(keys);
}

async function ssSet(obj) {
  return chrome.storage.session.set(obj);
}

async function engineLog(msg, level = "info") {
  const entry = { t: Date.now(), level, msg: String(msg) };
  try {
    const data = await lsGet(ENGINE_LOG_KEY);
    const list = Array.isArray(data[ENGINE_LOG_KEY]) ? data[ENGINE_LOG_KEY] : [];
    list.push(entry);
    if (list.length > MAX_LOG_ENTRIES) {
      list.splice(0, list.length - MAX_LOG_ENTRIES);
    }
    await lsSet({ [ENGINE_LOG_KEY]: list });
  } catch {
    // Storage write can fail transiently while Chrome shuts down.
  }
  try {
    const tabId = await findEngineTabId();
    if (tabId !== null) {
      await chrome.tabs.sendMessage(tabId, { type: "__ENGINE_LOG", ...entry }).catch(() => {});
    }
  } catch {
    // Engine tab may not be open.
  }
}

async function findEngineTabId() {
  const engineUrl = chrome.runtime.getURL("engine/engine.html");
  const tabs = await chrome.tabs.query({});
  const found = tabs.find((t) => String(t.url || t.pendingUrl || "").startsWith(engineUrl));
  return found && typeof found.id === "number" ? found.id : null;
}

async function getOrCreateEngineTab() {
  const existing = await findEngineTabId();
  if (existing !== null) {
    try {
      const alive = await Promise.race([
        chrome.tabs.sendMessage(existing, { action: "heartbeat" }),
        new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 2500))
      ]);
      if (alive && alive.status === "alive") {
        await chrome.tabs.update(existing, { autoDiscardable: false, pinned: true }).catch(() => {});
        return existing;
      }
    } catch {
      await chrome.tabs.remove(existing).catch(() => {});
    }
  }

  const engineUrl = chrome.runtime.getURL("engine/engine.html");
  let tab;
  try {
    tab = await chrome.tabs.create({ url: engineUrl, active: false, pinned: true });
  } catch {
    const wins = await chrome.windows.getAll({ windowTypes: ["normal"] });
    const targetWin = wins.find((w) => !w.incognito);
    if (targetWin) {
      tab = await chrome.tabs.create({ url: engineUrl, active: false, pinned: true, windowId: targetWin.id });
    } else {
      const createdWin = await chrome.windows.create({ url: engineUrl, type: "normal", focused: false });
      tab = createdWin.tabs && createdWin.tabs[0];
    }
  }

  if (!tab || typeof tab.id !== "number") {
    throw new Error("Could not create background Engine tab.");
  }

  await chrome.tabs.update(tab.id, { autoDiscardable: false, pinned: true }).catch(() => {});
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    await sleep(150);
    try {
      const res = await chrome.tabs.sendMessage(tab.id, { action: "heartbeat" });
      if (res && res.status === "alive") return tab.id;
    } catch {
      // Waiting for engine.js to bind listener.
    }
  }
  return tab.id;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function getFbCookie(name) {
  try {
    const c = await chrome.cookies.get({ url: "https://www.facebook.com/", name });
    if (c && c.value) return c.value;
    const all = await chrome.cookies.getAll({ domain: "facebook.com", name });
    const match = Array.isArray(all) ? all.find((item) => item && item.value) : null;
    return match ? match.value : null;
  } catch {
    return null;
  }
}

async function extractTokensFromOpenFbTab(cUser, activeActor) {
  try {
    const tabs = await chrome.tabs.query({
      url: ["https://www.facebook.com/*", "https://web.facebook.com/*", "https://m.facebook.com/*"]
    });
    const fbTab = tabs.find((t) => typeof t.id === "number" && !t.url.includes("/login") && !t.url.includes("/checkpoint"));
    if (!fbTab) return null;

    const results = await chrome.scripting.executeScript({
      target: { tabId: fbTab.id },
      world: "MAIN",
      func: () => {
        try {
          let dtsg = null;
          let uid = null;
          let lsd = "";
          let userName = null;
          let userAvatar = null;
          let actorId = null;

          if (typeof window.require === "function") {
            try {
              const d = window.require("DTSGInitialData") || window.require("DTSGInitData");
              if (d && d.token) dtsg = String(d.token);
            } catch {}
            try {
              const u = window.require("CurrentUserInitialData");
              if (u) {
                if (u.USER_ID && u.USER_ID !== "0") uid = String(u.USER_ID);
                if (u.NAME) userName = String(u.NAME);
              }
            } catch {}
            try {
              const l = window.require("LSD");
              if (l && l.token) lsd = String(l.token);
            } catch {}
            try {
              const a = window.require("ActorURIConfig") || window.require("CurrentEnvironment");
              if (a && a.actorId) actorId = String(a.actorId);
            } catch {}
          }

          // Extract profile photo from live navigation bar SVG/IMG
          const navProfileBtn = document.querySelector(
            '[role="banner"] [aria-label*="Your profile"], [role="banner"] [aria-label*="Profil Anda"], [role="banner"] [aria-label*="Account"], [role="banner"] [aria-label*="Akun"]'
          );
          if (navProfileBtn) {
            const svgImg = navProfileBtn.querySelector("image");
            const rawHref = svgImg ? (svgImg.getAttribute("xlink:href") || svgImg.getAttribute("href")) : null;
            const stdImg = navProfileBtn.querySelector("img");
            if (rawHref && /^https?:\/\//i.test(rawHref)) userAvatar = rawHref;
            else if (stdImg && /^https?:\/\//i.test(stdImg.src || "")) userAvatar = stdImg.src;
          }

          if (!dtsg) {
            const inp = document.querySelector('input[name="fb_dtsg"]');
            if (inp && inp.value) dtsg = String(inp.value);
          }
          const html = (!dtsg || !userAvatar) ? (document.documentElement?.innerHTML || "") : "";
          if (!dtsg && html) {
            dtsg =
              html.match(/"DTSGInit(?:ial)?Data",\[\],\{"token":"([^"]+)"\}/)?.[1] ||
              html.match(/"dtsg"\s*:\s*\{\s*"token"\s*:\s*"([^"]+)"/)?.[1] ||
              null;
          }
          if (!userAvatar && html) {
            const rawAv =
              html.match(/"profile_picture":\s*\{\s*"uri":\s*"([^"]+)"/)?.[1] ||
              html.match(/"square_profile_picture":\s*\{\s*"uri":\s*"([^"]+)"/)?.[1] ||
              html.match(/"profilePicUrl"\s*:\s*"([^"]+)"/)?.[1] ||
              null;
            if (rawAv) {
              userAvatar = rawAv.replace(/\\\//g, "/").replace(/\\u0026/g, "&").replace(/\\u003D/g, "=");
            }
          }
          return { dtsg, uid, lsd, userName, userAvatar, actorId };
        } catch {
          return null;
        }
      }
    });

    const data = results && results[0] && results[0].result;
    if (!data || !data.dtsg) return null;
    const tabActor = data.actorId || data.uid || null;
    // Never reuse a stale personal-profile tab's fb_dtsg when acting as a Facebook Page (i_user)
    if (activeActor && tabActor && String(tabActor) !== String(activeActor) && String(data.uid || "") !== String(activeActor)) {
      return null;
    }
    const uid = data.uid || cUser;
    if (!uid) return null;
    let jazoestSum = 0;
    for (let i = 0; i < data.dtsg.length; i++) jazoestSum += data.dtsg.charCodeAt(i);
    return {
      dtsg: data.dtsg,
      uid: String(uid),
      actorId: activeActor || data.actorId || String(uid),
      lsd: data.lsd || "",
      rev: "1017506513",
      jazoest: "25" + jazoestSum,
      userName: data.userName || null,
      userAvatar: data.userAvatar || null,
      lastRefresh: Date.now()
    };
  } catch {
    return null;
  }
}

function parseTokensFromHtml(html) {
  const pickJsonField = (obj, targetKey, field) => {
    if (!obj || typeof obj !== "object") return null;
    if (Object.prototype.hasOwnProperty.call(obj, targetKey) && obj[targetKey] && obj[targetKey][field] !== undefined) {
      return String(obj[targetKey][field]);
    }
    for (const val of Object.values(obj)) {
      if (val && typeof val === "object") {
        const hit = pickJsonField(val, targetKey, field);
        if (hit !== null) return hit;
      }
    }
    return null;
  };

  let dtsg = null;
  let uid = null;
  const scriptRe = /<script[^>]*type="application\/json"[^>]*>([\s\S]*?)<\/script>/g;
  let m;
  while ((m = scriptRe.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(m[1]);
      if (!dtsg) dtsg = pickJsonField(parsed, "DTSGInitialData", "token");
      if (!uid) uid = pickJsonField(parsed, "CurrentUserInitialData", "USER_ID");
      if (dtsg && uid) break;
    } catch {
      // Ignore non-matching inline JSON blocks.
    }
  }

  if (!dtsg) {
    dtsg =
      html.match(/"DTSGInit(?:ial)?Data",\[\],\{"token":"([^"]+)"\}/)?.[1] ||
      html.match(/"dtsg"\s*:\s*\{\s*"token"\s*:\s*"([^"]+)"/)?.[1] ||
      html.match(/"token":"([^"]+)","async_get_token"/)?.[1] ||
      html.match(/"fb_dtsg","([^"]+)"/)?.[1] ||
      html.match(/name="fb_dtsg"\s+value="([^"]+)"/)?.[1] ||
      null;
  }
  if (!uid) {
    uid =
      html.match(/"USER_ID":"(\d+)"/)?.[1] ||
      html.match(/"userID":"(\d+)"/)?.[1] ||
      html.match(/"viewer_actor_id":"(\d+)"/)?.[1] ||
      null;
  }
  if (!dtsg || !uid) return null;

  const lsd =
    html.match(/\["LSD",\[\],\{"token":"([^"]+)"\}/)?.[1] ||
    html.match(/"lsd"\s*:\s*"([^"]+)"/)?.[1] ||
    "";
  const rev = html.match(/"__rev"\s*:\s*(\d+)/)?.[1] || "1017506513";
  const spinR = html.match(/"__spin_r"\s*:\s*(\d+)/)?.[1] || null;
  const spinB = html.match(/"__spin_b"\s*:\s*"([^"]+)"/)?.[1] || null;
  const spinT = html.match(/"__spin_t"\s*:\s*(\d+)/)?.[1] || null;
  const hs = html.match(/"haste_session"\s*:\s*"([^"]+)"/)?.[1] || null;
  const userName =
    html.match(/"NAME":"([^"]+)"/)?.[1] ||
    html.match(/"name":"([^"]+)","userVanity"/)?.[1] ||
    null;
  const rawAvatar =
    html.match(/"profile_picture":\s*\{\s*"uri":\s*"([^"]+)"/)?.[1] ||
    html.match(/"square_profile_picture":\s*\{\s*"uri":\s*"([^"]+)"/)?.[1] ||
    null;
  const userAvatar = rawAvatar
    ? rawAvatar.replace(/\\\//g, "/").replace(/\\u0026/g, "&").replace(/\\u003D/g, "=")
    : null;
  const actorId =
    html.match(/"actorId"\s*:\s*"(\d+)"/)?.[1] ||
    html.match(/"viewer_actor_id"\s*:\s*"(\d+)"/)?.[1] ||
    uid;

  let jazoestSum = 0;
  for (let i = 0; i < dtsg.length; i++) jazoestSum += dtsg.charCodeAt(i);

  return {
    dtsg,
    uid,
    actorId,
    lsd,
    rev,
    spin_r: spinR,
    spin_b: spinB,
    spin_t: spinT,
    hs,
    jazoest: "25" + jazoestSum,
    userName,
    userAvatar,
    lastRefresh: Date.now()
  };
}

async function extractFbTokens(force = false) {
  const iUser = await getFbCookie("i_user");
  const cUser = await getFbCookie("c_user");
  const activeActor = iUser && /^\d+$/.test(iUser) ? iUser : cUser && /^\d+$/.test(cUser) ? cUser : null;

  if (!force) {
    try {
      const { fbSession } = await ssGet("fbSession");
      if (fbSession && fbSession.dtsg && fbSession.uid && Date.now() - fbSession.lastRefresh < FB_TOKEN_TTL_MS) {
        if (!activeActor || String(fbSession.actorId) === activeActor) {
          return fbSession;
        }
      }
    } catch {
      // Continue to network fetch.
    }
  }

  if (!cUser) {
    await lsSet({ _fbAuthState: "signed_out" });
    return null;
  }

  // Tier 1: Read live tokens directly from any open logged-in Facebook tab (most reliable in MV3)
  let prevSession = null;
  try {
    const ss = await ssGet("fbSession");
    prevSession = ss && ss.fbSession ? ss.fbSession : null;
  } catch {}

  const tabTokens = await extractTokensFromOpenFbTab(cUser, activeActor);
  if (tabTokens && tabTokens.dtsg) {
    if (!tabTokens.userAvatar && prevSession && String(prevSession.actorId) === String(tabTokens.actorId) && prevSession.userAvatar) {
      tabTokens.userAvatar = prevSession.userAvatar;
    }
    if (!tabTokens.userName && prevSession && String(prevSession.actorId) === String(tabTokens.actorId) && prevSession.userName) {
      tabTokens.userName = prevSession.userName;
    }
    await ssSet({ fbSession: tabTokens });
    await lsSet({ _fbAuthState: "ok" });
    return tabTokens;
  }

  const urls = [
    "https://www.facebook.com/",
    "https://web.facebook.com/",
    "https://www.facebook.com/settings"
  ];
  for (const url of urls) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(url, {
        credentials: "include",
        signal: controller.signal,
        headers: {
          Accept: "text/html,application/xhtml+xml",
          "Accept-Language": "en-US,en;q=0.9"
        }
      });
      if (res.url.includes("/login")) {
        await lsSet({ _fbAuthState: "signed_out" });
        return null;
      }
      if (res.url.includes("/checkpoint") || res.url.includes("/two_factor")) {
        await lsSet({ _fbAuthState: "checkpoint_required" });
        return null;
      }
      if (!res.ok) continue;
      const html = await res.text();
      const tokens = parseTokensFromHtml(html);
      if (tokens) {
        if (activeActor) tokens.actorId = activeActor;
        await ssSet({ fbSession: tokens });
        await lsSet({ _fbAuthState: "ok" });
        return tokens;
      }
    } catch {
      // Try next fallback URL.
    } finally {
      clearTimeout(timer);
    }
  }

  // Fallback endpoint for dtsg
  try {
    const res = await fetch("https://www.facebook.com/ajax/dtsg/?__a=1", { credentials: "include" });
    if (res.ok) {
      const text = await res.text();
      const dtsg = text.match(/"token":"([^"]+)"/)?.[1];
      if (dtsg && cUser) {
        let sum = 0;
        for (let i = 0; i < dtsg.length; i++) sum += dtsg.charCodeAt(i);
        const fallbackSession = {
          dtsg,
          uid: cUser,
          actorId: activeActor || cUser,
          lsd: "",
          rev: "1017506513",
          jazoest: "25" + sum,
          userName: null,
          userAvatar: null,
          lastRefresh: Date.now()
        };
        await ssSet({ fbSession: fallbackSession });
        await lsSet({ _fbAuthState: "ok" });
        return fallbackSession;
      }
    }
  } catch {
    // Ignore fallback error.
  }

  return null;
}

async function getFbStatus() {
  const cUser = await getFbCookie("c_user");
  const xsCookie = await getFbCookie("xs");
  const iUser = await getFbCookie("i_user");
  const session = await extractFbTokens(false);
  const { _fbAuthState, _managedProfiles = [] } = await lsGet(["_fbAuthState", "_managedProfiles"]);
  const activeId = iUser || cUser || (session && session.actorId) || null;
  const activePage = Array.isArray(_managedProfiles)
    ? _managedProfiles.find((p) => String(p.id) === String(activeId))
    : null;
  const cookieLoggedIn = Boolean(cUser && xsCookie);

  return {
    signedIn: Boolean((cUser && session && session.dtsg) || cookieLoggedIn),
    hasFastTokens: Boolean(session && session.dtsg),
    authState: cookieLoggedIn ? (_fbAuthState === "checkpoint_required" ? "checkpoint_required" : "ok") : "signed_out",
    uid: cUser || null,
    actorId: activeId,
    isPage: Boolean(iUser && iUser !== cUser),
    name: activePage ? activePage.name : (session?.userName || (cUser ? `Akun Facebook (${cUser})` : null)),
    avatar: activePage ? activePage.avatar : (session?.userAvatar || null),
    profiles: _managedProfiles
  };
}

async function fetchManagedPages() {
  const cUser = await getFbCookie("c_user");
  if (!cUser) return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch("https://www.facebook.com/pages/?category=your_pages", {
      credentials: "include",
      signal: controller.signal
    });
    if (!res.ok) return [];
    const html = await res.text();
    const pages = [];
    const seen = new Set();
    const re = /"page_id"\s*:\s*"(\d+)"[\s\S]{0,400}?"name"\s*:\s*"([^"]{1,120})"/g;
    let m;
    while ((m = re.exec(html)) !== null) {
      if (!seen.has(m[1])) {
        seen.add(m[1]);
        pages.push({ id: m[1], name: m[2], kind: "page" });
      }
    }
    await lsSet({ _managedProfiles: pages });
    return pages;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function switchFbActor(actorId) {
  const cUser = await getFbCookie("c_user");
  if (!cUser) throw new Error("Not signed in to Facebook.");
  if (!actorId || String(actorId) === String(cUser)) {
    await chrome.cookies.remove({ url: "https://www.facebook.com/", name: "i_user" });
  } else {
    await chrome.cookies.set({
      url: "https://www.facebook.com/",
      domain: ".facebook.com",
      path: "/",
      name: "i_user",
      value: String(actorId),
      secure: true,
      sameSite: "no_restriction"
    });
  }
  await chrome.storage.session.remove("fbSession");
  await extractFbTokens(true);
  return getFbStatus();
}

async function collectJoinedGroups() {
  const cUser = await getFbCookie("c_user");
  if (!cUser) {
    return { ok: false, error: "Sign in to Facebook in Chrome before scanning your groups." };
  }

  await lsSet({
    _groupScanProgress: { scanning: true, found: 0, status: "Opening Facebook Groups..." }
  });

  let scanTab = null;
  try {
    scanTab = await chrome.tabs.create({
      url: "https://www.facebook.com/groups/joins/?nav_source=tab",
      active: false
    });

    const loaded = await waitForTabComplete(scanTab.id, 20000);
    if (!loaded) {
      throw new Error("Timed out loading Facebook Groups page.");
    }

    await sleep(1800);
    await chrome.scripting.executeScript({
      target: { tabId: scanTab.id },
      files: ["content/group-scanner.js"]
    });

    const result = await chrome.tabs.sendMessage(scanTab.id, { action: "scanJoinedGroups" });
    if (!result || !result.ok) {
      throw new Error(result?.error || "Group scan returned no data.");
    }

    const scanned = Array.isArray(result.groups) ? result.groups : [];
    const { joinedFacebookGroups: existingGroups = [] } = await lsGet("joinedFacebookGroups");
    const mergedMap = new Map();
    for (const g of Array.isArray(existingGroups) ? existingGroups : []) {
      if (g && g.url) mergedMap.set(String(g.url).toLowerCase(), g);
    }
    for (const g of scanned) {
      if (g && g.url) mergedMap.set(String(g.url).toLowerCase(), g);
    }
    const groups = Array.from(mergedMap.values());
    await lsSet({
      joinedFacebookGroups: groups,
      joinedFacebookGroupsAt: Date.now(),
      _groupScanProgress: { scanning: false, found: scanned.length, status: "Complete" }
    });
    await engineLog(`Synced ${scanned.length} joined Facebook groups (${groups.length} total saved).`, "success");
    return { ok: true, groups };
  } catch (err) {
    const msg = err?.message || "Failed to scan Facebook groups.";
    await lsSet({
      _groupScanProgress: { scanning: false, found: 0, error: msg, status: "Error" }
    });
    return { ok: false, error: msg };
  } finally {
    if (scanTab && typeof scanTab.id === "number") {
      await chrome.tabs.remove(scanTab.id).catch(() => {});
    }
  }
}

function waitForTabComplete(tabId, timeoutMs = 20000) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (val) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      resolve(val);
    };
    const onUpdated = (id, info) => {
      if (id === tabId && info.status === "complete") finish(true);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.get(tabId).then((t) => {
      if (t && t.status === "complete") finish(true);
    }).catch(() => finish(false));
  });
}

function pickGroupMedia(post) {
  if (post.imageSetsEnabled && Array.isArray(post.imageSets) && post.imageSets.length > 0) {
    const nonEmpty = post.imageSets.filter((s) => Array.isArray(s.imageIds) && s.imageIds.length > 0);
    if (nonEmpty.length > 0) {
      const chosen = nonEmpty[Math.floor(Math.random() * nonEmpty.length)];
      return { imageIds: chosen.imageIds.slice(), videoId: null, setName: chosen.name || "Set" };
    }
  }
  return {
    imageIds: Array.isArray(post.imageIds) ? post.imageIds.slice() : [],
    videoId: post.videoId || null,
    setName: null
  };
}

function computeDelayMs(delivery, index, postsTodayCount) {
  const baseMin = Math.max(0.2, Number(delivery.waitMinutes) || 2.5);
  const perRound = Math.max(1, Number(delivery.postsPerRound) || 1);
  if ((index + 1) % perRound !== 0) {
    return 1500;
  }

  let factor = 1;
  if (delivery.extraSafePacing) {
    if (postsTodayCount >= 100) factor = 4;
    else if (postsTodayCount >= 60) factor = 2.5;
    else if (postsTodayCount >= 30) factor = 1.5;
  }

  let ms = baseMin * 60 * 1000 * factor;
  if (delivery.randomizeWait !== false) {
    const jitter = 0.75 + Math.random() * 0.5;
    ms = Math.round(ms * jitter);
  }
  return Math.max(2000, ms);
}

async function getPostsTodayCount() {
  const { _postHistory = [] } = await lsGet("_postHistory");
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const minTs = startOfDay.getTime();
  return (Array.isArray(_postHistory) ? _postHistory : []).filter((item) => item && item.ts >= minTs).length;
}

async function recordTodayPost() {
  const { _postHistory = [] } = await lsGet("_postHistory");
  const cutoff = Date.now() - 48 * 3600 * 1000;
  const list = (Array.isArray(_postHistory) ? _postHistory : []).filter((i) => i && i.ts >= cutoff);
  list.push({ ts: Date.now() });
  await lsSet({ _postHistory: list, _lastPostSuccessAt: Date.now() });
}

function arrayBufferToBase64(buf) {
  const bytes = new Uint8Array(buf);
  const chunkSize = 0x2000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function postSingleViaSafeDom(job) {
  let win = null;
  let tab = null;
  try {
    const mediaIds = [...(Array.isArray(job.imageIds) ? job.imageIds : [])];
    if (job.videoId && !mediaIds.includes(job.videoId)) mediaIds.push(job.videoId);
    const mediaFiles = [];
    for (const mid of mediaIds) {
      try {
        const rec = await self.RelayMediaDB.getMediaRecord(mid);
        if (rec && rec.blob) {
          const buf = await rec.blob.arrayBuffer();
          mediaFiles.push({
            name: rec.name || "photo.jpg",
            type: rec.type || rec.blob.type || "image/jpeg",
            base64: arrayBufferToBase64(buf)
          });
        }
      } catch {
        // Ignore single unreadable media item.
      }
    }
    const safeJob = { ...job, mediaFiles };

    const createdWin = await chrome.windows.create({
      url: safeJob.groupUrl,
      type: "popup",
      width: 960,
      height: 820,
      focused: true
    });
    win = createdWin;
    tab = createdWin.tabs && createdWin.tabs[0];
    if (!tab || typeof tab.id !== "number") {
      return { success: false, error: "Could not open Safe Mode window." };
    }

    const loaded = await waitForTabComplete(tab.id, 25000);
    if (!loaded) {
      return { success: false, error: "Group page did not finish loading in time." };
    }

    await sleep(1600);
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content/always-active.js"]
    }).catch(() => {});

    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["shared/spintax.js", "content/poster-content.js"]
    });

    const response = await Promise.race([
      chrome.tabs.sendMessage(tab.id, { action: "safePostToGroup", job: safeJob }),
      new Promise((resolve) => setTimeout(() => resolve({ success: false, error: "Safe posting timed out." }), 95000))
    ]);

    return response || { success: false, error: "No response from Facebook page." };
  } catch (err) {
    return { success: false, error: err?.message || "Safe mode execution failed." };
  } finally {
    if (win && typeof win.id === "number") {
      await chrome.windows.remove(win.id).catch(() => {});
    }
  }
}

async function jobHasVideoMedia(imageIds, videoId) {
  if (videoId) return true;
  if (!Array.isArray(imageIds) || !imageIds.length) return false;
  for (const id of imageIds) {
    try {
      const rec = await self.RelayMediaDB.getMediaRecord(id);
      const mime = String(rec?.type || rec?.blob?.type || "").toLowerCase();
      if (mime.startsWith("video/")) return true;
    } catch {
      // ignore
    }
  }
  return false;
}

async function cleanupOrphanMediaIds(candidateIds) {
  if (!Array.isArray(candidateIds) || !candidateIds.length) return;
  const { relayDraft = {}, scheduledPosts = [] } = await lsGet(["relayDraft", "scheduledPosts"]);
  const inUse = new Set();
  const collect = (post) => {
    if (!post || typeof post !== "object") return;
    if (Array.isArray(post.imageIds)) post.imageIds.forEach((id) => inUse.add(id));
    if (post.videoId) inUse.add(post.videoId);
    if (Array.isArray(post.imageSets)) {
      post.imageSets.forEach((s) => Array.isArray(s?.imageIds) && s.imageIds.forEach((id) => inUse.add(id)));
    }
    if (Array.isArray(post.comments)) {
      post.comments.forEach((c) => c?.imageId && inUse.add(c.imageId));
    }
  };
  collect(relayDraft);
  if (Array.isArray(scheduledPosts)) {
    scheduledPosts.forEach((s) => collect(s?.post));
  }
  for (const id of candidateIds) {
    if (id && !inUse.has(id)) {
      await self.RelayMediaDB.deleteMediaBlob(id).catch(() => {});
    }
  }
}

async function postSingleViaFastEngine(job) {
  const tabId = await getOrCreateEngineTab();
  return chrome.tabs.sendMessage(tabId, { action: "executeFastPost", job });
}

const FB_LIMIT_RE = /temporarily blocked|action blocked|you can'?t use this feature|limit how often|going too fast|checkpoint|suspended|account.*locked|dibatasi sementara|tidak dapat memposting|terlalu cepat|tindakan diblokir|blocked from posting|diblokir sementara/i;

function isFacebookLimitError(errMsg) {
  return FB_LIMIT_RE.test(String(errMsg || ""));
}

function getQuietHoursEndMs(quietHours, nowMs = Date.now()) {
  if (!quietHours || !quietHours.enabled) return null;
  const [sH, sM] = String(quietHours.start || "23:00").split(":").map((n) => Number(n) || 0);
  const [eH, eM] = String(quietHours.end || "06:00").split(":").map((n) => Number(n) || 0);
  const startMin = sH * 60 + sM;
  const endMin = eH * 60 + eM;
  if (startMin === endMin) return null;

  const d = new Date(nowMs);
  const curMin = d.getHours() * 60 + d.getMinutes();

  if (startMin > endMin) {
    // Overnight window, e.g. 23:00 -> 06:00
    if (curMin >= startMin) {
      return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, eH, eM, 0, 0).getTime();
    }
    if (curMin < endMin) {
      return new Date(d.getFullYear(), d.getMonth(), d.getDate(), eH, eM, 0, 0).getTime();
    }
    return null;
  }

  // Same-day window, e.g. 12:00 -> 13:00
  if (curMin >= startMin && curMin < endMin) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), eH, eM, 0, 0).getTime();
  }
  return null;
}

async function runCampaign(payload) {
  if (activeLoopRunning) {
    return { ok: false, error: "Another campaign is currently running." };
  }

  activeLoopRunning = true;
  activeAbort = false;

  const resume = payload.resumeFrom || null;
  const startedAt = resume?.startedAt || Date.now();
  const seed = Math.floor(Math.random() * 100000);
  const post = payload.post || {};
  const delivery = payload.delivery || {};
  let groups = Array.isArray(payload.groups) ? payload.groups.slice() : [];

  const lic = await getLicenseState(false);
  const limits = self.RelayLicense.getLimits(lic);
  if (!resume && groups.length > limits.maxGroupsPerCampaign) {
    activeLoopRunning = false;
    return {
      ok: false,
      error: `Free plan supports up to ${limits.maxGroupsPerCampaign} groups per campaign. Upgrade to Pro for unlimited groups.`
    };
  }

  if (!resume && delivery.randomizeOrder) {
    for (let i = groups.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [groups[i], groups[j]] = [groups[j], groups[i]];
    }
  }

  const progress = {
    startedAt,
    scheduleId: payload.scheduleId || null,
    post,
    delivery,
    state: "started",
    total: resume ? Number(resume.total) || groups.length : groups.length,
    done: resume ? Number(resume.done) || 0 : 0,
    successCount: resume ? Number(resume.successCount) || 0 : 0,
    pendingCount: resume ? Number(resume.pendingCount) || 0 : 0,
    failedCount: resume ? Number(resume.failedCount) || 0 : 0,
    currentGroup: null,
    nextPostAt: null,
    results: resume && Array.isArray(resume.results) ? resume.results.slice() : []
  };

  await lsSet({
    isPostingInProgress: "started",
    _stopRequested: false,
    campaignProgress: progress,
    _activeCampaignCheckpoint: {
      startedAt,
      scheduleId: payload.scheduleId || null,
      post,
      delivery,
      total: progress.total,
      done: progress.done,
      successCount: progress.successCount,
      pendingCount: progress.pendingCount,
      failedCount: progress.failedCount,
      results: progress.results,
      remainingGroups: groups.slice(),
      savedAt: Date.now()
    },
    postingStatus: resume
      ? `Melanjutkan kampanye (${progress.done}/${progress.total})...`
      : `Starting campaign for ${groups.length} group(s)`
  });
  await setToolbarBadge(formatBadgeProgress(progress.done, progress.total), "#0066CC");

  await engineLog(
    resume
      ? `Melanjutkan kampanye otomatis setelah restart: sisa ${groups.length} grup (${progress.done}/${progress.total}).`
      : `Campaign started: ${groups.length} group(s) in ${delivery.postingMethod === "safe" ? "Safe" : "Fast"} mode.`,
    "info"
  );

  const versions = Array.isArray(post.versions)
    ? post.versions.filter((v) => String(v || "").trim().length > 0)
    : [];
  const baseBody = String(post.text || "");
  const comments = Array.isArray(post.comments) ? post.comments : [];
  const inlineComment = comments.find((c) => Number(c.delayMinutes) === 0 && (c.text || c.imageId));
  const delayedComments = comments.filter((c) => Number(c.delayMinutes) > 0 && (c.text || c.imageId));

  try {
    const cUser = await getFbCookie("c_user");
    const tokens = await extractFbTokens(false);
    if (!tokens && !cUser) {
      throw new Error("Facebook belum login. Masuk ke facebook.com di Chrome lalu coba lagi.");
    }
    if (!tokens && delivery.postingMethod !== "safe") {
      await engineLog("Token Fast Mode belum terbaca dari latar belakang, otomatis memakai mode Simulasi Manusia.", "warn");
    }

    const effectiveMethod = (!tokens || delivery.postingMethod === "safe") ? "safe" : "fast";
    if (effectiveMethod !== "safe") {
      await getOrCreateEngineTab();
    }

    let consecutiveFails = 0;

    for (let i = 0; i < groups.length; i++) {
      // Check pause, stop, or Quiet Hours before each group
      let loggedQuiet = false;
      let lastQuietKeepAlive = Date.now();
      while (true) {
        const flags = await lsGet(["isPostingInProgress", "_stopRequested", "quietHours"]);
        if (activeAbort || flags._stopRequested || flags.isPostingInProgress === "stopped") {
          progress.state = "stopped";
          await engineLog("Campaign stopped by user.", "warn");
          break;
        }
        if (flags.isPostingInProgress === "paused") {
          progress.state = "paused";
          await lsSet({ campaignProgress: progress });
          await setToolbarBadge("II", "#B25000");
          await sleep(1000);
          continue;
        }
        const quietEndMs = getQuietHoursEndMs(flags.quietHours, Date.now());
        if (quietEndMs) {
          progress.state = "paused";
          progress.nextPostAt = quietEndMs;
          const endTimeLabel = new Date(quietEndMs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
          await lsSet({
            campaignProgress: progress,
            postingStatus: `Jam istirahat aktif sampai ${endTimeLabel}`
          });
          await setToolbarBadge("ZZZ", "#5C5C60");
          if (!loggedQuiet) {
            loggedQuiet = true;
            await engineLog(`Jam istirahat aktif. Kampanye dijeda otomatis sampai pukul ${endTimeLabel}.`, "info");
          }
          if (Date.now() - lastQuietKeepAlive >= 20000) {
            lastQuietKeepAlive = Date.now();
            chrome.runtime.getPlatformInfo().catch(() => {});
          }
          await sleep(2000);
          continue;
        }
        progress.state = "started";
        await setToolbarBadge(formatBadgeProgress(progress.done, progress.total), "#0066CC");
        break;
      }

      if (progress.state === "stopped") break;

      // Enforce daily safety cap so accounts are protected during large/multi-schedule runs
      const currentTodayCount = await getPostsTodayCount();
      if (currentTodayCount >= SAFETY_DAILY_LIMIT) {
        progress.state = "stopped";
        await engineLog(
          `Batas aman harian (${SAFETY_DAILY_LIMIT} post/hari) tercapai. Kampanye dihentikan otomatis untuk menjaga akun.`,
          "warn"
        );
        break;
      }

      // Refresh Facebook tokens automatically during long (>14 min) campaigns
      const activeTokens = (await extractFbTokens(false)) || tokens;

      const group = groups[i];
      progress.currentGroup = group;
      progress.nextPostAt = null;
      await lsSet({
        campaignProgress: progress,
        postingStatus: `Posting ${i + 1}/${groups.length}: ${group.name || group.url}`
      });

      const rawTemplate = versions.length >= 2 ? versions[i % versions.length] : baseBody;
      const expandedText = self.RelaySpintax.variantFor(rawTemplate, i, seed);
      const media = pickGroupMedia(post);
      const expandedComment = inlineComment && inlineComment.text
        ? self.RelaySpintax.variantFor(inlineComment.text, i, seed + 17)
        : "";

      const job = {
        groupId: group.id || null,
        groupUrl: group.url,
        groupName: group.name || group.url,
        text: expandedText,
        background: post.background || null,
        imageIds: media.imageIds,
        videoId: media.videoId,
        shareUrl: post.shareUrl || null,
        commentText: expandedComment,
        commentImageId: inlineComment ? inlineComment.imageId || null : null,
        humanLevel: Number(delivery.humanLevel ?? 2),
        tokens: activeTokens
      };

      let outcome;
      try {
        const useSafe = effectiveMethod === "safe" || !activeTokens || await jobHasVideoMedia(job.imageIds, job.videoId);
        if (useSafe && delivery.postingMethod !== "safe" && activeTokens) {
          await engineLog(`Video terdeteksi untuk ${group.name || group.url}, otomatis memakai mode Simulasi Manusia.`, "info");
        }
        outcome = useSafe
          ? await postSingleViaSafeDom(job)
          : await postSingleViaFastEngine(job);
      } catch (err) {
        outcome = { success: false, error: err?.message || "Unexpected posting error." };
      }

      const status = outcome?.pending
        ? "pending"
        : outcome?.success
          ? "success"
          : "failed";

      if (status === "success") {
        consecutiveFails = 0;
        progress.successCount++;
        await recordTodayPost();
        await engineLog(`Posted to ${group.name || group.url}`, "success");
      } else if (status === "pending") {
        consecutiveFails = 0;
        progress.pendingCount++;
        await recordTodayPost();
        await engineLog(`Pending admin approval in ${group.name || group.url}`, "warn");
      } else {
        consecutiveFails++;
        progress.failedCount++;
        await engineLog(`Failed in ${group.name || group.url}: ${outcome?.error || "Unknown error"}`, "error");
      }

      progress.done++;
      progress.results.push({
        groupId: group.id || null,
        name: group.name || group.url,
        url: group.url,
        status,
        postUrl: outcome?.postUrl || null,
        postId: outcome?.postId || null,
        error: outcome?.error || null,
        ts: Date.now()
      });

      if ((status === "success") && outcome?.postId && delayedComments.length > 0) {
        await enqueueDelayedComments(delayedComments, outcome.postId, group, seed + i * 31);
      }

      // Persist checkpoint of remaining groups so PC shutdown/restart can auto-resume seamlessly
      const remainingGroups = groups.slice(i + 1);
      await lsSet({
        campaignProgress: progress,
        _activeCampaignCheckpoint: remainingGroups.length > 0
          ? {
              startedAt,
              scheduleId: payload.scheduleId || null,
              post,
              delivery,
              total: progress.total,
              done: progress.done,
              successCount: progress.successCount,
              pendingCount: progress.pendingCount,
              failedCount: progress.failedCount,
              results: progress.results,
              remainingGroups,
              savedAt: Date.now()
            }
          : null
      });
      await setToolbarBadge(formatBadgeProgress(progress.done, progress.total), "#0066CC");

      // Auto-Stop Anti-Limit protection: halt immediately on Facebook block/limit or 4 consecutive failures
      if (status === "failed" && isFacebookLimitError(outcome?.error)) {
        progress.state = "stopped";
        progress.stopReason = "limit_detected";
        await engineLog(
          `TERDETEKSI PEMBATASAN FACEBOOK (${outcome.error}). Kampanye dihentikan otomatis demi keamanan akun.`,
          "error"
        );
        break;
      }
      if (consecutiveFails >= 4) {
        progress.state = "stopped";
        progress.stopReason = "consecutive_failures";
        await engineLog(
          "4 grup gagal berturut-turut. Kampanye dihentikan otomatis untuk melindungi akun.",
          "error"
        );
        break;
      }

      if (i < groups.length - 1) {
        const todayCount = await getPostsTodayCount();
        const waitMs = computeDelayMs(delivery, i, todayCount);
        progress.nextPostAt = Date.now() + waitMs;
        await lsSet({ campaignProgress: progress });
      await setToolbarBadge(formatBadgeProgress(progress.done, progress.total), "#0066CC");

        const waitEnd = Date.now() + waitMs;
        let lastKeepAlive = Date.now();
        while (Date.now() < waitEnd) {
          const flags = await lsGet(["isPostingInProgress", "_stopRequested"]);
          if (activeAbort || flags._stopRequested || flags.isPostingInProgress === "stopped") {
            progress.state = "stopped";
            break;
          }
          if (flags.isPostingInProgress === "paused") {
            await sleep(800);
            continue;
          }
          // Keep MV3 service worker awake across long multi-minute delays
          if (Date.now() - lastKeepAlive >= 20000) {
            lastKeepAlive = Date.now();
            chrome.runtime.getPlatformInfo().catch(() => {});
          }
          await sleep(Math.min(1000, waitEnd - Date.now()));
        }
        if (progress.state === "stopped") break;
      }
    }

    if (progress.state !== "stopped") {
      progress.state = "completed";
    }
    progress.currentGroup = null;
    progress.nextPostAt = null;

    // Save to persistent history
    const { postHistory = [] } = await lsGet("postHistory");
    const historyEntry = {
      id: `run_${startedAt}`,
      startedAt,
      finishedAt: Date.now(),
      textPreview: baseBody.replace(/<[^>]+>/g, " ").trim().slice(0, 140),
      method: delivery.postingMethod || "fast",
      post,
      delivery,
      counts: {
        total: progress.total,
        success: progress.successCount,
        pending: progress.pendingCount,
        failed: progress.failedCount
      },
      groups: progress.results
    };
    const nextHistory = [historyEntry, ...(Array.isArray(postHistory) ? postHistory : [])].slice(0, 200);
    await lsSet({
      postHistory: nextHistory,
      campaignProgress: progress,
      _activeCampaignCheckpoint: null,
      isPostingInProgress: "idle",
      postingStatus: "Idle"
    });
    if (progress.state === "stopped") {
      await setToolbarBadge("!", "#C82333");
    } else if (progress.failedCount > 0) {
      await setToolbarBadge(`${progress.failedCount}!`, "#C82333");
    } else {
      await setToolbarBadge("OK", "#1B7E36");
    }

    await engineLog(
      `Campaign finished: ${progress.successCount} posted, ${progress.pendingCount} pending, ${progress.failedCount} failed.`,
      progress.failedCount > 0 ? "warn" : "success"
    );

    // Auto-cleanup media blobs for completed one-time schedules (keeps blobs still referenced by future schedules)
    if (progress.state !== "stopped" && payload.scheduleId) {
      try {
        const { scheduledPosts = [] } = await lsGet("scheduledPosts");
        const targetIdx = Array.isArray(scheduledPosts)
          ? scheduledPosts.findIndex((s) => s && s.id === payload.scheduleId && s.state === "done")
          : -1;
        if (targetIdx >= 0) {
          const doneItem = scheduledPosts[targetIdx];
          const candIds = Array.isArray(doneItem?.post?.imageIds) ? doneItem.post.imageIds.slice() : [];
          if (candIds.length) {
            const updatedList = scheduledPosts.slice();
            updatedList[targetIdx] = {
              ...doneItem,
              post: { ...doneItem.post, imageIds: [] },
              mediaCleaned: true
            };
            await lsSet({ scheduledPosts: updatedList });
            await cleanupOrphanMediaIds(candIds);
          }
        }
      } catch {
        // Ignore non-critical cleanup failure.
      }
    }
    return { ok: true, progress };
  } catch (err) {
    const errMsg = err?.message || "Campaign failed.";
    progress.state = "error";
    progress.error = errMsg;
    await lsSet({
      campaignProgress: progress,
      isPostingInProgress: "idle",
      postingStatus: errMsg
    });
    await setToolbarBadge("!", "#C82333");
    await engineLog(`Campaign aborted: ${errMsg}`, "error");
    return { ok: false, error: errMsg, progress };
  } finally {
    const wasStoppedByUser = progress.state === "stopped";
    activeLoopRunning = false;
    // Automatically start the next queued schedule once this campaign finishes normally
    if (!wasStoppedByUser) {
      setTimeout(() => {
        processDueSchedules().catch(() => {});
      }, 4000);
    }
  }
}

async function enqueueDelayedComments(delayedComments, postId, group, seed) {
  const { _commentQueue = [] } = await lsGet("_commentQueue");
  const queue = Array.isArray(_commentQueue) ? _commentQueue.slice() : [];
  const now = Date.now();
  for (let idx = 0; idx < delayedComments.length; idx++) {
    const c = delayedComments[idx];
    const delayMin = Math.max(1, Number(c.delayMinutes) || 10);
    queue.push({
      id: `cmt_${now}_${idx}_${Math.random().toString(36).slice(2, 7)}`,
      postId: String(postId),
      groupUrl: group.url,
      groupName: group.name || group.url,
      text: c.text ? self.RelaySpintax.variantFor(c.text, idx, seed) : "",
      imageId: c.imageId || null,
      dueAt: now + delayMin * 60 * 1000,
      status: "queued"
    });
  }
  await lsSet({ _commentQueue: queue.slice(-500) });
  await armNextCommentAlarm();
}

async function armNextCommentAlarm() {
  const { _commentQueue = [], _commentQueuePaused = false } = await lsGet(["_commentQueue", "_commentQueuePaused"]);
  if (_commentQueuePaused) {
    await chrome.alarms.clear(COMMENT_ALARM);
    return;
  }
  const queued = (Array.isArray(_commentQueue) ? _commentQueue : []).filter((c) => c.status === "queued");
  if (!queued.length) {
    await chrome.alarms.clear(COMMENT_ALARM);
    return;
  }
  const soonest = Math.min(...queued.map((c) => Number(c.dueAt) || Date.now()));
  await chrome.alarms.create(COMMENT_ALARM, { when: Math.max(Date.now() + 5000, soonest) });
}

async function processDelayedComments() {
  const { _commentQueue = [], _commentQueuePaused = false } = await lsGet(["_commentQueue", "_commentQueuePaused"]);
  if (_commentQueuePaused || !Array.isArray(_commentQueue) || !_commentQueue.length) return;
  const now = Date.now();
  const tokens = await extractFbTokens(false);
  if (!tokens) return;

  const updated = _commentQueue.slice();
  let changed = false;
  for (let i = 0; i < updated.length; i++) {
    const item = updated[i];
    if (item.status !== "queued" || item.dueAt > now) continue;
    try {
      const tabId = await getOrCreateEngineTab();
      const res = await chrome.tabs.sendMessage(tabId, {
        action: "executeFastComment",
        job: {
          postId: item.postId,
          text: item.text,
          imageId: item.imageId,
          tokens
        }
      });
      updated[i] = {
        ...item,
        status: res && res.success ? "sent" : "failed",
        doneAt: Date.now(),
        error: res && !res.success ? res.error : null
      };
      changed = true;
    } catch (err) {
      updated[i] = { ...item, status: "failed", doneAt: Date.now(), error: err?.message || "Comment failed" };
      changed = true;
    }
  }
  if (changed) {
    await lsSet({ _commentQueue: updated });
  }
  await armNextCommentAlarm();
}

function computeNextScheduleRun(schedule, fromMs = Date.now()) {
  if (!schedule || typeof schedule !== "object") return null;
  const [hh, mm] = String(schedule.time || "09:00").split(":").map((n) => Number(n) || 0);
  const type = schedule.frequency || "once";

  if (type === "once") {
    if (!schedule.date) return null;
    const [y, m, d] = schedule.date.split("-").map(Number);
    const dt = new Date(y, (m || 1) - 1, d || 1, hh, mm, 0, 0);
    return dt.getTime() > fromMs ? dt.getTime() : null;
  }

  const base = new Date(fromMs);
  for (let offset = 0; offset <= 35; offset++) {
    const cand = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset, hh, mm, 0, 0);
    if (cand.getTime() <= fromMs) continue;
    if (type === "daily") return cand.getTime();
    if (type === "weekly") {
      const days = Array.isArray(schedule.daysOfWeek) ? schedule.daysOfWeek : [];
      if (days.includes(cand.getDay())) return cand.getTime();
    }
    if (type === "monthly") {
      const dates = Array.isArray(schedule.daysOfMonth) ? schedule.daysOfMonth : [];
      if (dates.includes(cand.getDate())) return cand.getTime();
    }
  }
  return null;
}

async function syncMissedSchedulesState(list) {
  const arr = Array.isArray(list) ? list : [];
  const remainingMissed = arr.filter((s) => s && s.state === "missed").length;
  await lsSet({ _missedSchedules: { count: remainingMissed, at: Date.now() } });
  if (remainingMissed === 0) {
    await chrome.action.setBadgeText({ text: "" }).catch(() => {});
  }
}

async function healLegacyMissedRecurringSchedules() {
  const { scheduledPosts = [] } = await lsGet("scheduledPosts");
  if (!Array.isArray(scheduledPosts) || !scheduledPosts.length) return;
  let changed = false;
  const now = Date.now();
  const healed = scheduledPosts.map((item) => {
    if (!item || item.state !== "missed") return item;
    const isRecurring = item.schedule && item.schedule.frequency && item.schedule.frequency !== "once";
    if (!isRecurring) return item;
    const nextTime = computeNextScheduleRun(item.schedule, now + 60000);
    if (!nextTime) return item;
    changed = true;
    return { ...item, state: "scheduled", nextRunAt: nextTime };
  });
  if (changed) {
    await lsSet({ scheduledPosts: healed });
    await syncMissedSchedulesState(healed);
  }
}

async function armNextScheduleAlarm() {
  const { scheduledPosts = [], schedulerPaused = false, keepComputerAwake = true } = await lsGet([
    "scheduledPosts",
    "schedulerPaused",
    "keepComputerAwake"
  ]);

  if (schedulerPaused) {
    await chrome.alarms.clear(SCHED_ALARM);
    await chrome.alarms.clear(SCHED_PREWAKE_ALARM);
    chrome.power.releaseKeepAwake();
    return;
  }

  const active = (Array.isArray(scheduledPosts) ? scheduledPosts : []).filter(
    (s) => s && s.state === "scheduled" && Number.isFinite(s.nextRunAt)
  );
  if (!active.length) {
    await chrome.alarms.clear(SCHED_ALARM);
    await chrome.alarms.clear(SCHED_PREWAKE_ALARM);
    chrome.power.releaseKeepAwake();
    return;
  }

  const now = Date.now();
  const soonest = Math.min(...active.map((s) => s.nextRunAt));
  await chrome.alarms.create(SCHED_ALARM, { when: Math.max(now + 5000, soonest) });

  if (keepComputerAwake && soonest - now <= 60 * 60 * 1000) {
    chrome.power.requestKeepAwake("system");
    await chrome.alarms.clear(SCHED_PREWAKE_ALARM);
  } else {
    chrome.power.releaseKeepAwake();
    if (keepComputerAwake && soonest - now > 60 * 60 * 1000) {
      await chrome.alarms.create(SCHED_PREWAKE_ALARM, {
        when: Math.max(now + 60000, soonest - 55 * 60 * 1000)
      });
    } else {
      await chrome.alarms.clear(SCHED_PREWAKE_ALARM);
    }
  }
}

async function processDueSchedules() {
  const { scheduledPosts = [], schedulerPaused = false, _activeCampaignCheckpoint, autoResumeOnStartup = true } = await lsGet([
    "scheduledPosts",
    "schedulerPaused",
    "_activeCampaignCheckpoint",
    "autoResumeOnStartup"
  ]);
  const hasResumeCheckpoint = Boolean(
    autoResumeOnStartup &&
    _activeCampaignCheckpoint &&
    Array.isArray(_activeCampaignCheckpoint.remainingGroups) &&
    _activeCampaignCheckpoint.remainingGroups.length > 0
  );
  if (schedulerPaused && !hasResumeCheckpoint) return;
  if (!hasResumeCheckpoint && (!Array.isArray(scheduledPosts) || !scheduledPosts.length)) return;

  const now = Date.now();
  const GRACE_MS = 15 * 60 * 1000;
  let missedCount = 0;
  let mutated = false;

  // Step 1: Promote any due scheduled items into a sequential FIFO queue ("queued")
  // so they NEVER expire or get marked missed while waiting behind a long campaign (e.g. 25+ groups).
  const updated = scheduledPosts.map((item) => {
    if (!item || item.state !== "scheduled" || !item.nextRunAt) return item;
    if (item.nextRunAt <= now) {
      if (now - item.nextRunAt > GRACE_MS && !activeLoopRunning) {
        missedCount++;
        mutated = true;
        const isRecurring = item.schedule && item.schedule.frequency && item.schedule.frequency !== "once";
        if (isRecurring) {
          const nextTime = computeNextScheduleRun(item.schedule, now + 60000);
          return {
            ...item,
            state: nextTime ? "scheduled" : "missed",
            lastMissedAt: now,
            nextRunAt: nextTime
          };
        }
        return { ...item, state: "missed", missedAt: now };
      }
      mutated = true;
      return {
        ...item,
        state: "queued",
        queuedAt: item.nextRunAt || now
      };
    }
    return item;
  });

  if (missedCount > 0) {
    await lsSet({ scheduledPosts: updated, _missedSchedules: { count: missedCount, at: now } });
    await chrome.action.setBadgeText({ text: String(missedCount) });
    await chrome.action.setBadgeBackgroundColor({ color: "#D95D24" });
  } else if (mutated) {
    await lsSet({ scheduledPosts: updated });
  }

  // Step 2: If a campaign is already running, let it finish all its groups first.
  // Queued schedules stay safely in state="queued" and auto-start in runCampaign().finally!
  if (activeLoopRunning) {
    await armNextScheduleAlarm();
    return;
  }

  // Respect Quiet Hours before launching any resumed checkpoint or queued schedule
  const { quietHours } = await lsGet("quietHours");
  const quietEndMs = getQuietHoursEndMs(quietHours, now);
  if (quietEndMs) {
    await chrome.alarms.create(SCHED_ALARM, { when: Math.max(now + 10000, quietEndMs) });
    return;
  }

  // Resume interrupted campaign from PC shutdown/restart first if present
  if (hasResumeCheckpoint) {
    await runCampaign({
      post: _activeCampaignCheckpoint.post,
      delivery: _activeCampaignCheckpoint.delivery,
      scheduleId: _activeCampaignCheckpoint.scheduleId || null,
      groups: _activeCampaignCheckpoint.remainingGroups,
      resumeFrom: _activeCampaignCheckpoint
    });
    return;
  }

  // Step 3: Pick the oldest queued item (FIFO) and run it alone
  const queuedItems = updated
    .filter((item) => item && item.state === "queued")
    .sort((a, b) => (Number(a.queuedAt) || 0) - (Number(b.queuedAt) || 0));

  const nextItem = queuedItems[0] || null;
  if (nextItem) {
    const isRecurring = nextItem.schedule && nextItem.schedule.frequency && nextItem.schedule.frequency !== "once";
    const nextTime = isRecurring ? computeNextScheduleRun(nextItem.schedule, now + 60000) : null;
    const afterList = updated.map((item) =>
      item.id === nextItem.id
        ? {
            ...item,
            state: nextTime ? "scheduled" : "done",
            queuedAt: null,
            lastRunAt: now,
            nextRunAt: nextTime
          }
        : item
    );
    await lsSet({ scheduledPosts: afterList });
    if (missedCount === 0) {
      await syncMissedSchedulesState(afterList);
    }
    await engineLog(
      `Memulai antrean jadwal: ${nextItem.label || nextItem.groupListName || nextItem.id} (${nextItem.groups?.length || 0} grup).`,
      "info"
    );
    await armNextScheduleAlarm();
    await runCampaign({
      post: nextItem.post,
      groups: nextItem.groups,
      delivery: nextItem.delivery,
      scheduleId: nextItem.id
    });
    return;
  }

  await armNextScheduleAlarm();
}

async function applyShareButtonSetting() {
  const { shareButtonEnabled = true } = await lsGet("shareButtonEnabled");
  const fbTabs = await chrome.tabs.query({ url: ["https://www.facebook.com/*", "https://*.facebook.com/*"] });
  for (const tab of fbTabs) {
    if (typeof tab.id !== "number") continue;
    if (shareButtonEnabled) {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["content/share-button.js"]
      }).catch(() => {});
      await chrome.tabs.sendMessage(tab.id, { action: "enableShareButtons" }).catch(() => {});
    } else {
      await chrome.tabs.sendMessage(tab.id, { action: "removeShareButtons" }).catch(() => {});
    }
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  const { shareButtonEnabled, isPostingInProgress } = await lsGet(["shareButtonEnabled", "isPostingInProgress"]);
  if (shareButtonEnabled === undefined) {
    await lsSet({ shareButtonEnabled: true, keepComputerAwake: true });
  }
  if (!activeLoopRunning && (isPostingInProgress === "started" || isPostingInProgress === "paused")) {
    await lsSet({ isPostingInProgress: "idle", postingStatus: "Idle" });
  }
  await healLegacyMissedRecurringSchedules();
  await armNextScheduleAlarm();
  await armNextCommentAlarm();
});

chrome.runtime.onStartup.addListener(async () => {
  const { isPostingInProgress, _activeCampaignCheckpoint, autoResumeOnStartup = true } = await lsGet([
    "isPostingInProgress",
    "_activeCampaignCheckpoint",
    "autoResumeOnStartup"
  ]);
  if (!activeLoopRunning && (isPostingInProgress === "started" || isPostingInProgress === "paused")) {
    await lsSet({ isPostingInProgress: "idle", postingStatus: "Idle" });
  }
  await healLegacyMissedRecurringSchedules();
  // Give Chrome a few seconds after boot to stabilize network & cookies before auto-resuming
  if (autoResumeOnStartup && _activeCampaignCheckpoint?.remainingGroups?.length) {
    await chrome.alarms.create(SCHED_ALARM, { when: Date.now() + 8000 });
  } else {
    await processDueSchedules();
  }
  await armNextCommentAlarm();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === SCHED_ALARM) {
    await processDueSchedules();
  } else if (alarm.name === SCHED_PREWAKE_ALARM) {
    await armNextScheduleAlarm();
  } else if (alarm.name === COMMENT_ALARM) {
    await processDelayedComments();
  }
});

chrome.cookies.onChanged.addListener(async (changeInfo) => {
  const cookie = changeInfo && changeInfo.cookie;
  if (!cookie) return;
  if ((cookie.name === "c_user" || cookie.name === "i_user") && String(cookie.domain || "").includes("facebook.com")) {
    await chrome.storage.session.remove("fbSession").catch(() => {});
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== "complete") return;
  if (!tab.url || !/^https:\/\/([^/]+\.)?facebook\.com\//i.test(tab.url)) return;
  const { shareButtonEnabled = true } = await lsGet("shareButtonEnabled");
  if (!shareButtonEnabled) return;
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["content/share-button.js"]
  }).catch(() => {});
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    const action = message && message.action;
    if (action === "getFbStatus") {
      sendResponse({ ok: true, status: await getFbStatus() });
      return;
    }
    if (action === "refreshFbSession") {
      await chrome.storage.session.remove("fbSession").catch(() => {});
      await extractFbTokens(true);
      sendResponse({ ok: true, status: await getFbStatus() });
      return;
    }
    if (action === "fetchManagedPages") {
      const pages = await fetchManagedPages();
      sendResponse({ ok: true, pages });
      return;
    }
    if (action === "switchFbActor") {
      const status = await switchFbActor(message.actorId);
      sendResponse({ ok: true, status });
      return;
    }
    if (action === "collectJoinedGroups") {
      sendResponse(await collectJoinedGroups());
      return;
    }
    if (action === "checkGroupsHealth") {
      sendResponse(await checkGroupsHealth(message.groups));
      return;
    }
    if (action === "clearToolbarBadge") {
      await setToolbarBadge("", "#0066CC");
      sendResponse({ ok: true });
      return;
    }
    if (action === "POST_PAYLOAD") {
      if (activeLoopRunning) {
        sendResponse({ ok: false, error: "Kampanye lain sedang berjalan. Tunggu selesai atau hentikan terlebih dahulu." });
        return;
      }
      // Fire-and-forget campaign loop while returning immediate ack to popup
      runCampaign(message.payload).catch(() => {});
      sendResponse({ ok: true, started: true });
      return;
    }
    if (action === "pausePosting") {
      await lsSet({ isPostingInProgress: "paused" });
      await engineLog("Campaign paused.", "warn");
      sendResponse({ ok: true });
      return;
    }
    if (action === "resumePosting") {
      await lsSet({ isPostingInProgress: "started" });
      await engineLog("Campaign resumed.", "info");
      sendResponse({ ok: true });
      return;
    }
    if (action === "stopPosting") {
      activeAbort = true;
      await lsSet({ isPostingInProgress: "stopped", _stopRequested: true, _activeCampaignCheckpoint: null });
      sendResponse({ ok: true });
      return;
    }
    if (action === "forceReset") {
      activeAbort = true;
      activeLoopRunning = false;
      await lsSet({ isPostingInProgress: "idle", _stopRequested: false, _activeCampaignCheckpoint: null, postingStatus: "Idle" });
      sendResponse({ ok: true });
      return;
    }
    if (action === "getLicenseState") {
      sendResponse({ ok: true, license: await getLicenseState(false), deviceId: await getOrCreateDeviceId() });
      return;
    }
    if (action === "activateLicense") {
      sendResponse(await activateLicenseKey(message.licenseKey));
      return;
    }
    if (action === "revalidateLicense") {
      sendResponse({ ok: true, license: await getLicenseState(true) });
      return;
    }
    if (action === "deactivateLicense") {
      sendResponse(await deactivateLicense());
      return;
    }
    if (action === "schedulePost") {
      const lic = await getLicenseState(false);
      const limits = self.RelayLicense.getLimits(lic);
      const { scheduledPosts = [] } = await lsGet("scheduledPosts");
      const activeCount = (Array.isArray(scheduledPosts) ? scheduledPosts : []).filter((s) => s && s.state === "scheduled").length;
      if (!message.id && activeCount >= limits.maxActiveSchedules) {
        sendResponse({ ok: false, error: `Free plan allows up to ${limits.maxActiveSchedules} active schedule. Upgrade to Pro for unlimited schedules.` });
        return;
      }
      if (message.schedule?.frequency === "weekly" && (!Array.isArray(message.schedule.daysOfWeek) || !message.schedule.daysOfWeek.length)) {
        sendResponse({ ok: false, error: "Pilih minimal 1 hari untuk jadwal mingguan." });
        return;
      }
      if (Array.isArray(message.groups) && message.groups.length > limits.maxGroupsPerCampaign) {
        sendResponse({ ok: false, error: `Paket Gratis maksimal ${limits.maxGroupsPerCampaign} grup per jadwal. Upgrade ke PRO untuk tanpa batas grup.` });
        return;
      }
      const id = message.id || `sched_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const nextRunAt = computeNextScheduleRun(message.schedule, Date.now());
      if (!nextRunAt) {
        sendResponse({ ok: false, error: "Waktu jadwal yang dipilih sudah lewat." });
        return;
      }
      const list = Array.isArray(scheduledPosts) ? scheduledPosts.slice() : [];
      const idx = list.findIndex((s) => s.id === id);
      const prevMediaIds = idx >= 0 && Array.isArray(list[idx]?.post?.imageIds) ? list[idx].post.imageIds.slice() : [];
      const item = {
        id,
        label: String(message.label || "").trim(),
        groupListName: String(message.groupListName || "").trim(),
        post: message.post,
        groups: message.groups,
        delivery: message.delivery,
        schedule: message.schedule,
        state: "scheduled",
        nextRunAt,
        createdAt: idx >= 0 && list[idx].createdAt ? list[idx].createdAt : Date.now()
      };
      if (idx >= 0) list[idx] = item;
      else list.unshift(item);
      await lsSet({ scheduledPosts: list });
      await syncMissedSchedulesState(list);
      if (prevMediaIds.length) {
        await cleanupOrphanMediaIds(prevMediaIds);
      }
      await armNextScheduleAlarm();
      sendResponse({ ok: true, item });
      return;
    }
    if (action === "bulkSchedulePosts") {
      const lic = await getLicenseState(false);
      const limits = self.RelayLicense.getLimits(lic);
      const incoming = Array.isArray(message.items) ? message.items : [];
      if (!incoming.length) {
        sendResponse({ ok: false, error: "Tidak ada jadwal yang dikirim." });
        return;
      }
      const { scheduledPosts = [] } = await lsGet("scheduledPosts");
      const list = Array.isArray(scheduledPosts) ? scheduledPosts.slice() : [];
      let activeCount = list.filter((s) => s && (s.state === "scheduled" || s.state === "queued")).length;
      const now = Date.now();
      let imported = 0;
      let skipped = 0;
      const newItems = [];

      for (let idx = 0; idx < incoming.length; idx++) {
        const entry = incoming[idx];
        if (!entry || typeof entry !== "object") {
          skipped++;
          continue;
        }
        if (activeCount >= limits.maxActiveSchedules) {
          skipped += incoming.length - idx;
          break;
        }
        if (!Array.isArray(entry.groups) || !entry.groups.length || entry.groups.length > limits.maxGroupsPerCampaign) {
          skipped++;
          continue;
        }
        const nextRunAt = computeNextScheduleRun(entry.schedule, now);
        if (!nextRunAt) {
          skipped++;
          continue;
        }
        const id = `sched_${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
        newItems.push({
          id,
          label: String(entry.label || "").trim(),
          groupListName: String(entry.groupListName || "").trim(),
          post: entry.post,
          groups: entry.groups,
          delivery: entry.delivery,
          schedule: entry.schedule,
          state: "scheduled",
          nextRunAt,
          createdAt: now + idx
        });
        activeCount++;
        imported++;
      }

      if (newItems.length) {
        const merged = [...newItems, ...list];
        await lsSet({ scheduledPosts: merged });
        await syncMissedSchedulesState(merged);
        await armNextScheduleAlarm();
      }
      sendResponse({ ok: imported > 0, imported, skipped, error: imported ? null : "Semua baris dilewati (cek waktu/grup/lisensi)." });
      return;
    }
    if (action === "clearScheduledPosts") {
      const scope = message.scope === "all" ? "all" : "done";
      const { scheduledPosts = [] } = await lsGet("scheduledPosts");
      const list = Array.isArray(scheduledPosts) ? scheduledPosts : [];
      const toRemove = scope === "all"
        ? list
        : list.filter((s) => s && (s.state === "done" || s.state === "missed"));
      const kept = scope === "all"
        ? []
        : list.filter((s) => s && s.state !== "done" && s.state !== "missed");
      await lsSet({ scheduledPosts: kept });
      await syncMissedSchedulesState(kept);
      const removedMediaIds = [];
      for (const s of toRemove) {
        if (Array.isArray(s?.post?.imageIds)) removedMediaIds.push(...s.post.imageIds);
      }
      if (removedMediaIds.length) {
        await cleanupOrphanMediaIds(Array.from(new Set(removedMediaIds)));
      }
      await armNextScheduleAlarm();
      sendResponse({ ok: true, removed: toRemove.length, remaining: kept.length });
      return;
    }
    if (action === "deleteScheduledPost") {
      const { scheduledPosts = [] } = await lsGet("scheduledPosts");
      const target = (Array.isArray(scheduledPosts) ? scheduledPosts : []).find((s) => s.id === message.id);
      const filtered = (Array.isArray(scheduledPosts) ? scheduledPosts : []).filter((s) => s.id !== message.id);
      await lsSet({ scheduledPosts: filtered });
      await syncMissedSchedulesState(filtered);
      if (target?.post?.imageIds?.length) {
        await cleanupOrphanMediaIds(target.post.imageIds);
      }
      await armNextScheduleAlarm();
      sendResponse({ ok: true });
      return;
    }
    if (action === "toggleSchedulerPaused") {
      const paused = Boolean(message.paused);
      await lsSet({ schedulerPaused: paused });
      await armNextScheduleAlarm();
      sendResponse({ ok: true, paused });
      return;
    }
    if (action === "rearmScheduler") {
      await healLegacyMissedRecurringSchedules();
      const { scheduledPosts = [] } = await lsGet("scheduledPosts");
      const now = Date.now();
      const refreshed = (Array.isArray(scheduledPosts) ? scheduledPosts : []).map((item) => {
        if (!item || !item.schedule) return item;
        if (item.state === "scheduled" && (!item.nextRunAt || item.nextRunAt <= now)) {
          const nextTime = computeNextScheduleRun(item.schedule, now + 60000);
          return { ...item, state: nextTime ? "scheduled" : "done", nextRunAt: nextTime };
        }
        return item;
      });
      await lsSet({ scheduledPosts: refreshed });
      await syncMissedSchedulesState(refreshed);
      await armNextScheduleAlarm();
      sendResponse({ ok: true });
      return;
    }
    if (action === "runScheduledNow") {
      const { scheduledPosts = [] } = await lsGet("scheduledPosts");
      const item = (Array.isArray(scheduledPosts) ? scheduledPosts : []).find((s) => s.id === message.id);
      if (!item) {
        sendResponse({ ok: false, error: "Scheduled item not found." });
        return;
      }
      // If another campaign is currently running, place this schedule into the sequential FIFO queue!
      if (activeLoopRunning) {
        const queuedList = scheduledPosts.map((s) =>
          s.id === item.id
            ? { ...s, state: "queued", queuedAt: s.queuedAt || Date.now() }
            : s
        );
        await lsSet({ scheduledPosts: queuedList });
        await syncMissedSchedulesState(queuedList);
        sendResponse({ ok: true, queued: true });
        return;
      }
      const isRecurring = item.schedule && item.schedule.frequency && item.schedule.frequency !== "once";
      const nextTime = isRecurring ? computeNextScheduleRun(item.schedule, Date.now() + 60000) : null;
      const nextList = scheduledPosts.map((s) =>
        s.id === item.id
          ? {
              ...s,
              state: isRecurring && nextTime ? "scheduled" : "done",
              queuedAt: null,
              lastRunAt: Date.now(),
              nextRunAt: nextTime
            }
          : s
      );
      await lsSet({ scheduledPosts: nextList });
      await syncMissedSchedulesState(nextList);
      await armNextScheduleAlarm();
      runCampaign({ post: item.post, groups: item.groups, delivery: item.delivery, scheduleId: item.id }).catch(() => {});
      sendResponse({ ok: true, queued: false });
      return;
    }
    if (action === "runAllScheduledNow") {
      const gapMinutes = Math.max(1, Math.min(240, Number(message.gapMinutes) || 5));
      const gapMs = Math.round(gapMinutes * 60 * 1000);
      const { scheduledPosts = [] } = await lsGet("scheduledPosts");
      const list = Array.isArray(scheduledPosts) ? scheduledPosts : [];
      const pending = list
        .filter((s) => s && (s.state === "scheduled" || s.state === "missed" || s.state === "queued"))
        .sort((a, b) => (Number(a.nextRunAt || a.queuedAt || a.createdAt) || 0) - (Number(b.nextRunAt || b.queuedAt || b.createdAt) || 0));

      if (!pending.length) {
        sendResponse({ ok: false, error: "Tidak ada jadwal aktif yang bisa dijalankan." });
        return;
      }

      const now = Date.now();
      const firstItem = pending[0];
      const slotMap = new Map();
      for (let idx = 0; idx < pending.length; idx++) {
        slotMap.set(pending[idx].id, idx);
      }

      const startImmediately = !activeLoopRunning;
      const nextList = list.map((s) => {
        if (!s || !slotMap.has(s.id)) return s;
        const idx = slotMap.get(s.id);
        if (idx === 0 && startImmediately) {
          const isRecurring = s.schedule && s.schedule.frequency && s.schedule.frequency !== "once";
          const nextTime = isRecurring ? computeNextScheduleRun(s.schedule, now + 60000) : null;
          return {
            ...s,
            state: isRecurring && nextTime ? "scheduled" : "done",
            queuedAt: null,
            lastRunAt: now,
            nextRunAt: nextTime
          };
        }
        const runAt = now + (startImmediately ? idx : idx + 1) * gapMs;
        const d = new Date(runAt);
        const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        const timeStr = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
        return {
          ...s,
          state: "scheduled",
          queuedAt: null,
          nextRunAt: runAt,
          schedule: s.schedule ? { ...s.schedule, date: dateStr, time: timeStr } : s.schedule
        };
      });

      await lsSet({ scheduledPosts: nextList, schedulerPaused: false });
      await syncMissedSchedulesState(nextList);
      await armNextScheduleAlarm();
      if (startImmediately && firstItem) {
        runCampaign({
          post: firstItem.post,
          groups: firstItem.groups,
          delivery: firstItem.delivery,
          scheduleId: firstItem.id
        }).catch(() => {});
      }
      sendResponse({ ok: true, total: pending.length, startedImmediately: startImmediately, gapMinutes });
      return;
    }
    if (action === "cancelQueuedSchedule") {
      const { scheduledPosts = [] } = await lsGet("scheduledPosts");
      const now = Date.now();
      const nextList = (Array.isArray(scheduledPosts) ? scheduledPosts : []).map((s) => {
        if (!s || s.id !== message.id || s.state !== "queued") return s;
        const nextTime = computeNextScheduleRun(s.schedule, now + 60000);
        return {
          ...s,
          state: nextTime ? "scheduled" : "done",
          queuedAt: null,
          nextRunAt: nextTime
        };
      });
      await lsSet({ scheduledPosts: nextList });
      await armNextScheduleAlarm();
      sendResponse({ ok: true });
      return;
    }
    if (action === "clearMissedBadge") {
      await lsSet({ _missedSchedules: { count: 0 } });
      await chrome.action.setBadgeText({ text: "" });
      sendResponse({ ok: true });
      return;
    }
    if (action === "openEngineTab") {
      const tabId = await getOrCreateEngineTab();
      await chrome.tabs.update(tabId, { active: true });
      sendResponse({ ok: true, tabId });
      return;
    }
    if (action === "mgpStageShare") {
      const token = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      await ssSet({ mgpShareStaged: { token, post: message.post, createdAt: Date.now() } });
      sendResponse({ ok: true, token });
      return;
    }
    if (action === "mgpTakeShare") {
      const { mgpShareStaged } = await ssGet("mgpShareStaged");
      if (!mgpShareStaged || mgpShareStaged.token !== message.token) {
        sendResponse({ ok: false, reason: "expired" });
        return;
      }
      sendResponse({ ok: true, post: mgpShareStaged.post });
      return;
    }
    if (action === "mgpShareButtonSetting") {
      await lsSet({ shareButtonEnabled: Boolean(message.enabled) });
      await applyShareButtonSetting();
      sendResponse({ ok: true });
      return;
    }
    if (action === "openPopupWorkspace") {
      const url = chrome.runtime.getURL("popup/index.html?workspace=1");
      await chrome.tabs.create({ url, active: true });
      sendResponse({ ok: true });
      return;
    }
    sendResponse({ ok: false, error: `Unknown action: ${action}` });
  })().catch((err) => {
    sendResponse({ ok: false, error: err?.message || "Service worker error" });
  });
  return true;
});
