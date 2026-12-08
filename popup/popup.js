(function () {
  "use strict";

  const params = new URLSearchParams(location.search);
  const IS_WORKSPACE = params.get("workspace") === "1";
  const SHARE_TOKEN = params.get("sheet") === "share" ? params.get("t") : null;

  if (IS_WORKSPACE || SHARE_TOKEN) {
    document.body.classList.add("is-workspace");
  }

  const BG_PRESETS = [
    { id: "none", presetId: "0", label: "None", color: "transparent", border: "var(--border)" },
    { id: "forest", presetId: "2651839311564427", label: "Forest", color: "#0F5C4D" },
    { id: "terracotta", presetId: "2492638657633318", label: "Terracotta", color: "#B44314" },
    { id: "charcoal", presetId: "640969593016414", label: "Charcoal", color: "#18181B" },
    { id: "cobalt", presetId: "438411866945498", label: "Cobalt", color: "#1D4ED8" },
    { id: "plum", presetId: "548519905677705", label: "Plum", color: "#6D28D9" }
  ];

  const DEFAULT_DELIVERY = {
    postingMethod: "fast",
    waitMinutes: 3.5,
    postsPerRound: 1,
    randomizeWait: true,
    humanLevel: 2,
    randomizeOrder: false,
    extraSafePacing: true
  };

  const SPEED_PRESETS = {
    safe: { waitMinutes: 3.5, humanLevel: 2, randomizeWait: true, extraSafePacing: true },
    normal: { waitMinutes: 1.5, humanLevel: 2, randomizeWait: true, extraSafePacing: false },
    fast: { waitMinutes: 0.75, humanLevel: 1, randomizeWait: true, extraSafePacing: false }
  };

  const state = {
    lang: "id",
    activeTab: "create",
    inHistory: false,
    historyMode: "runs",
    historyFilter: "all",
    previewOpen: IS_WORKSPACE,
    extraOptionsOpen: false,
    fbStatus: null,
    selectedGroups: [],
    groupLists: [],
    joinedGroups: [],
    versions: [""],
    activeVersionIdx: 0,
    background: BG_PRESETS[0],
    imageIds: [],
    imageThumbs: {},
    imageSetsEnabled: false,
    imageSets: [],
    comments: [],
    delivery: { ...DEFAULT_DELIVERY },
    templates: [],
    wordSets: [],
    scheduledPosts: [],
    schedulerPaused: false,
    postHistory: [],
    editingScheduleId: null,
    shareStagedPost: null,
    shareMode: "share",
    license: { plan: "free", status: "free", licenseKey: "", expiresAt: null },
    deviceId: ""
  };

  let lastFocusedEl = null;

  function isPro() {
    return Boolean(window.RelayLicense && window.RelayLicense.isProActive(state.license));
  }

  function getPlanLimits() {
    return window.RelayLicense
      ? window.RelayLicense.getLimits(state.license)
      : { maxGroupsPerCampaign: 5, maxMediaPerPost: 1, maxActiveSchedules: 1 };
  }

  function renderLicenseBadge() {
    const btn = document.getElementById("licenseBtn");
    if (!btn) return;
    const pro = isPro();
    btn.textContent = pro ? "PRO" : "Free";
    btn.classList.toggle("is-pro", pro);
    btn.title = pro
      ? txt("RelayPost PRO Aktif (Klik untuk kelola lisensi)", "RelayPost PRO Active (Click to manage license)")
      : txt("Paket Gratis (Klik untuk aktivasi Lisensi Pro)", "Free Plan (Click to activate Pro License)");
  }

  async function refreshLicenseState() {
    const res = await chrome.runtime.sendMessage({ action: "getLicenseState" }).catch(() => null);
    if (res && res.ok && res.license) {
      state.license = res.license;
      state.deviceId = res.deviceId || "";
    }
    renderLicenseBadge();
  }

  function requirePro(featureLabel) {
    if (isPro()) return true;
    openLicenseModal(featureLabel);
    return false;
  }

  function openLicenseModal(lockedFeature = "") {
    openModal(txt("Paket & Lisensi RelayPost", "RelayPost Plan & License"), (body) => {
      const pro = isPro();
      const cfg = window.RelayLicense ? window.RelayLicense.LICENSE_CONFIG : {};

      if (lockedFeature && !pro) {
        const lockNote = document.createElement("div");
        lockNote.className = "inline-alert";
        lockNote.style.background = "var(--brand-soft)";
        lockNote.style.color = "var(--brand)";
        lockNote.textContent = txt(
          `Fitur "${lockedFeature}" tersedia di RelayPost PRO. Masukkan kode lisensi untuk membuka seluruh fitur.`,
          `"${lockedFeature}" is a RelayPost PRO feature. Enter a license key to unlock all features.`
        );
        body.appendChild(lockNote);
      }

      const statusBox = document.createElement("div");
      statusBox.className = "plan-status-box" + (pro ? " is-pro" : "");
      const expText = state.license.expiresAt
        ? txt(`Berlaku hingga ${new Date(state.license.expiresAt).toLocaleDateString()}`, `Valid until ${new Date(state.license.expiresAt).toLocaleDateString()}`)
        : pro
          ? txt("Aktif (Selamanya / Tanpa batas waktu)", "Active (Lifetime / No expiry)")
          : txt("Maks. 5 grup / kampanye · 1 foto · 1 jadwal aktif", "Up to 5 groups / run · 1 photo · 1 active schedule");
      statusBox.innerHTML = `
        <div>
          <strong>${escapeHtml(pro ? txt("RelayPost PRO Aktif", "RelayPost PRO Active") : txt("Paket Gratis (Free)", "Free Plan"))}</strong>
          <div class="muted-text">${escapeHtml(expText)}</div>
        </div>
        <span class="chip">${pro ? "PRO" : "FREE"}</span>
      `;
      body.appendChild(statusBox);

      if (!pro) {
        const perks = document.createElement("ul");
        perks.className = "plan-perks";
        perks.innerHTML = `
          <li>${escapeHtml(txt("Kirim tanpa batas jumlah grup & multi-foto/video", "Unlimited target groups & multi-photo/video"))}</li>
          <li>${escapeHtml(txt("Variasi Kata (Spintax), Multi-Versi Teks & Komentar Pertama", "Spintax variations, multi-version text & first comments"))}</li>
          <li>${escapeHtml(txt("Jadwal tanpa batas, Impor Massal CSV & Cek Kesehatan Grup", "Unlimited schedules, Bulk CSV import & Group Health Check"))}</li>
          <li>${escapeHtml(txt("Ekspor Riwayat pengiriman ke CSV", "Export campaign history to CSV"))}</li>
        `;
        body.appendChild(perks);

        const field = document.createElement("div");
        field.className = "field";
        field.innerHTML = `<label for="licenseKeyInput">${escapeHtml(txt("Kode Lisensi Pro", "Pro License Key"))}</label>
          <input id="licenseKeyInput" class="input" type="text" placeholder="RLY-PRO-XXXX-XXXX" autocomplete="off" />`;
        body.appendChild(field);

        const btnRow = document.createElement("div");
        btnRow.className = "inline-actions";

        const activateBtn = document.createElement("button");
        activateBtn.type = "button";
        activateBtn.id = "activateLicenseBtn";
        activateBtn.className = "btn-primary btn-sm";
        activateBtn.style.flex = "1";
        activateBtn.textContent = txt("Aktifkan Lisensi", "Activate License");
        activateBtn.addEventListener("click", async () => {
          const keyVal = field.querySelector("#licenseKeyInput").value.trim();
          if (!keyVal) {
            toast(txt("Masukkan kode lisensi terlebih dahulu.", "Enter your license key first."));
            return;
          }
          activateBtn.disabled = true;
          activateBtn.textContent = txt("Memverifikasi...", "Verifying...");
          const res = await chrome.runtime.sendMessage({ action: "activateLicense", licenseKey: keyVal }).catch(() => null);
          activateBtn.disabled = false;
          activateBtn.textContent = txt("Aktifkan Lisensi", "Activate License");
          if (!res || !res.ok) {
            toast(res?.error || txt("Kode lisensi tidak valid.", "Invalid license key."));
            return;
          }
          state.license = res.license;
          renderLicenseBadge();
          toast(txt("RelayPost PRO berhasil diaktifkan!", "RelayPost PRO activated!"));
          closeModal();
        });

        const buyLink = document.createElement("a");
        buyLink.href = cfg.checkoutUrl || "https://relaypost-web.vercel.app/upgrade";
        buyLink.target = "_blank";
        buyLink.rel = "noopener";
        buyLink.className = "btn-outline btn-sm";
        buyLink.textContent = txt("Beli Lisensi", "Buy License");

        btnRow.append(activateBtn, buyLink);
        body.appendChild(btnRow);

        if (!cfg.verifyEndpoint) {
          const devNote = document.createElement("p");
          devNote.className = "helper-note";
          devNote.textContent = txt(
            "Mode uji lokal aktif (endpoint server belum diisi di shared/license.js). Anda dapat mencoba aktivasi dengan kode contoh: RLY-PRO-2026-DEMO",
            "Local test mode active (no verifyEndpoint set in shared/license.js). Try demo key: RLY-PRO-2026-DEMO"
          );
          body.appendChild(devNote);
        }
      } else {
        const keyInfo = document.createElement("div");
        keyInfo.className = "helper-note";
        const masked = state.license.licenseKey
          ? `${state.license.licenseKey.slice(0, 8)}****${state.license.licenseKey.slice(-4)}`
          : "PRO";
        keyInfo.textContent = txt(`Lisensi aktif: ${masked}`, `Active key: ${masked}`);
        body.appendChild(keyInfo);

        const actions = document.createElement("div");
        actions.className = "inline-actions";

        const recheckBtn = document.createElement("button");
        recheckBtn.type = "button";
        recheckBtn.className = "btn-outline btn-sm";
        recheckBtn.style.flex = "1";
        recheckBtn.textContent = txt("Cek Ulang Status", "Re-verify Status");
        recheckBtn.addEventListener("click", async () => {
          const res = await chrome.runtime.sendMessage({ action: "revalidateLicense" }).catch(() => null);
          if (res && res.ok && res.license) {
            state.license = res.license;
            renderLicenseBadge();
            toast(txt("Status lisensi diperbarui.", "License status refreshed."));
            openLicenseModal();
          }
        });

        const deactBtn = document.createElement("button");
        deactBtn.type = "button";
        deactBtn.id = "deactivateLicenseBtn";
        deactBtn.className = "btn-danger btn-sm";
        deactBtn.textContent = txt("Nonaktifkan", "Deactivate");
        deactBtn.addEventListener("click", async () => {
          const res = await chrome.runtime.sendMessage({ action: "deactivateLicense" }).catch(() => null);
          if (res && res.ok) {
            state.license = res.license;
            renderLicenseBadge();
            toast(txt("Lisensi dinonaktifkan di perangkat ini.", "License deactivated on this device."));
            openLicenseModal();
          }
        });

        actions.append(recheckBtn, deactBtn);
        body.appendChild(actions);
      }
    });
  }

  function tr(key, vars) {
    if (window.RelayI18n) return window.RelayI18n.t(state.lang, key, vars);
    return key;
  }

  function isId() {
    return state.lang !== "en";
  }

  function txt(idStr, enStr) {
    return isId() ? idStr : enStr;
  }

  function detectSpeedPreset() {
    const w = Number(state.delivery.waitMinutes) || 3.5;
    if (w >= 3) return "safe";
    if (w >= 1.2) return "normal";
    return "fast";
  }

  function setTextIfPresent(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  function setAttrIfPresent(id, attr, value) {
    const el = document.getElementById(id);
    if (el) el.setAttribute(attr, value);
  }

  function applyLocale() {
    document.documentElement.lang = state.lang === "en" ? "en" : "id";
    setTextIfPresent("appSubtitleLabel", tr("appSubtitle"));
    setTextIfPresent("introTitle", tr("introTitle"));
    setTextIfPresent("introSteps", tr("introSteps"));
    setTextIfPresent("dismissIntroBtn", tr("introDismiss"));
    setTextIfPresent("switchAccountLabel", tr("switchAccountLabel"));
    setTextIfPresent("langToggleBtn", state.lang === "en" ? "EN" : "ID");
    setTextIfPresent("lblPostingAs", tr("postingIdentity"));
    setTextIfPresent("lblRefresh", tr("refresh"));
    setTextIfPresent("loadPagesBtn", tr("scanPages"));
    setAttrIfPresent("workspaceBtn", "title", tr("btnWorkspace"));
    setAttrIfPresent("settingsBtn", "title", tr("btnSettings"));
    setAttrIfPresent("helpBtn", "title", tr("btnHelp"));
    setAttrIfPresent("refreshActorBtn", "title", tr("refresh"));

    setTextIfPresent("fbNeedTitle", tr("fbNeedLoginTitle"));
    setTextIfPresent("fbNeedBody", tr("fbNeedLoginBody"));
    setTextIfPresent("fbNeedCta", tr("openFacebook"));
    setTextIfPresent("missedOpenQueueBtn", tr("openQueue"));
    setTextIfPresent("missedDismissBtn", tr("dismiss"));

    setTextIfPresent("tabComposeLabel", tr("tabCompose"));
    setTextIfPresent("tabQueueLabel", tr("tabQueue"));
    setTextIfPresent("tabHistoryLabel", tr("tabHistory"));

    setTextIfPresent("step1Title", tr("step1Title"));
    setTextIfPresent("step1Hint", tr("step1Hint"));
    setTextIfPresent("openListsModalBtn", tr("listsBtn"));
    setTextIfPresent("noGroupsHelper", tr("noGroupsHelper"));

    setTextIfPresent("step2Title", tr("step2Title"));
    setTextIfPresent("step2Hint", tr("step2Hint"));
    setTextIfPresent("btnSpintaxLabel", tr("btnSpintax"));
    setTextIfPresent("btnTemplatesLabel", tr("btnTemplates"));
    const ta = document.getElementById("postBodyInput");
    if (ta) ta.placeholder = tr("postPlaceholder");
    setTextIfPresent("cardColorLabel", tr("cardColorLabel"));
    setTextIfPresent("addMediaLabel", tr("addMediaBtn"));
    setTextIfPresent(
      "extraOptionsLabel",
      state.extraOptionsOpen ? tr("moreOptionsHide") : tr("moreOptionsShow")
    );
    setTextIfPresent("versionsLabel", tr("versionsLabel"));
    setTextIfPresent("addVersionLabel", tr("addVersionBtn"));

    setTextIfPresent("step3Title", tr("step3Title"));
    setTextIfPresent("step3Hint", tr("step3Hint"));
    setTextIfPresent("openProtectionBtn", tr("advancedSpeedBtn"));
    setTextIfPresent("presetSafeTitle", tr("presetSafeTitle"));
    setTextIfPresent("presetSafeSub", tr("presetSafeSub"));
    setTextIfPresent("presetNormalTitle", tr("presetNormalTitle"));
    setTextIfPresent("presetNormalSub", tr("presetNormalSub"));
    setTextIfPresent("presetFastTitle", tr("presetFastTitle"));
    setTextIfPresent("presetFastSub", tr("presetFastSub"));

    setAttrIfPresent("togglePreviewBtn", "title", tr("previewBtn"));
    setTextIfPresent("scheduleBtnLabel", tr("scheduleBtn"));
    setTextIfPresent("previewTitleLabel", tr("previewTitle"));
    setTextIfPresent("previewTimeLabel", tr("justNow"));
    setAttrIfPresent("shufflePreviewBtn", "title", tr("shufflePreview"));

    setTextIfPresent("queueTitleLabel", tr("queueTitle"));
    setTextIfPresent("importScheduleCsvBtn", txt("Impor CSV", "Import CSV"));
    setTextIfPresent("queueEmptyTitle", tr("queueEmptyTitle"));
    setTextIfPresent("queueEmptyBody", tr("queueEmptyBody"));
    setTextIfPresent("emptyScheduleCta", tr("queueEmptyCta"));

    setTextIfPresent("historyBackBtn", tr("backBtn"));
    setTextIfPresent("historyTitleLabel", tr("historyTitle"));
    setTextIfPresent("exportCsvLabel", tr("exportCsvBtn"));
    setTextIfPresent("histModeRuns", tr("byRunBtn"));
    setTextIfPresent("histModeGroups", tr("byGroupBtn"));
    setTextIfPresent("histFilterAll", tr("filterAll"));
    setTextIfPresent("histFilterSent", tr("filterSent"));
    setTextIfPresent("histFilterFailed", tr("filterFailed"));
    setTextIfPresent("historyEmptyTitle", tr("historyEmptyTitle"));
    setTextIfPresent("historyEmptyBody", tr("historyEmptyBody"));
  }

  function updateReadinessBar() {
    const bar = document.getElementById("readinessBar");
    const gCount = state.selectedGroups.length;
    const hasText = state.versions.some((v) => String(v || "").trim().length > 0);
    const hasMedia = state.imageIds.length > 0 || (state.imageSetsEnabled && state.imageSets.length > 0);
    const step2Done = hasText || hasMedia || Boolean(state.shareStagedPost);

    const d1 = document.getElementById("step1Dot");
    if (d1) {
      d1.classList.toggle("is-done", gCount > 0);
      d1.textContent = gCount > 0 ? "\u2713" : "1";
    }
    const d2 = document.getElementById("step2Dot");
    if (d2) {
      d2.classList.toggle("is-done", step2Done);
      d2.textContent = step2Done ? "\u2713" : "2";
    }

    if (!bar) return;
    bar.classList.remove("is-ready");
    if (!gCount) {
      bar.textContent = tr("readyNeedGroup");
      return;
    }
    if (!step2Done) {
      bar.textContent = tr("readyNeedText");
      return;
    }
    const gap = Number(state.delivery.waitMinutes) || 3.5;
    const etaMin = gCount <= 1 ? 1 : Math.max(1, Math.round((gCount - 1) * gap));
    const estText = isId() ? `${etaMin} menit` : `${etaMin} min`;
    const modeName = state.delivery.postingMethod === "safe"
      ? txt("Mode Jendela", "Window Mode")
      : txt("Otomatis", "Auto");
    bar.textContent = tr("readySummary", { n: gCount, mode: modeName, est: estText });
    bar.classList.add("is-ready");
  }

  function toast(msg) {
    const region = document.getElementById("toastRegion");
    const el = document.createElement("div");
    el.className = "toast-msg";
    el.textContent = msg;
    region.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }

  function showComposeAlert(msg) {
    const el = document.getElementById("composeAlert");
    if (!msg) {
      el.hidden = true;
      el.textContent = "";
      return;
    }
    el.textContent = msg;
    el.hidden = false;
  }

  function applyTheme(theme) {
    const isDark = theme === "dark";
    document.documentElement.dataset.theme = isDark ? "dark" : "light";
    const icon = document.getElementById("themeBtnIcon");
    if (icon && window.RelayIcons) {
      icon.innerHTML = window.RelayIcons.iconSvg(isDark ? "sun" : "moon", { size: 17 });
    }
  }

  // Modal helpers with Escape & focus return (antislop R-32)
  function openModal(title, renderFn) {
    lastFocusedEl = document.activeElement;
    const backdrop = document.getElementById("modalBackdrop");
    const titleEl = document.getElementById("modalTitle");
    const bodyEl = document.getElementById("modalBody");
    titleEl.textContent = title;
    bodyEl.innerHTML = "";
    renderFn(bodyEl);
    if (window.RelayIcons) window.RelayIcons.applyIcons(bodyEl);
    backdrop.hidden = false;
    const focusable = bodyEl.querySelector("input, textarea, select, button");
    if (focusable) focusable.focus();
  }

  function closeModal() {
    const backdrop = document.getElementById("modalBackdrop");
    if (backdrop.hidden) return;
    backdrop.hidden = true;
    document.getElementById("modalBody").innerHTML = "";
    if (lastFocusedEl && typeof lastFocusedEl.focus === "function") {
      lastFocusedEl.focus();
    }
  }

  document.getElementById("modalCloseBtn").addEventListener("click", closeModal);
  document.getElementById("modalBackdrop").addEventListener("click", (e) => {
    if (e.target === e.currentTarget) closeModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      const actorMenu = document.getElementById("actorMenu");
      if (!actorMenu.hidden) {
        actorMenu.hidden = true;
        document.getElementById("actorDropdownBtn").setAttribute("aria-expanded", "false");
        return;
      }
      closeModal();
    }
  });

  // Unicode text styling helpers for Facebook plain-text formatting
  function toUnicodeStyled(str, mode) {
    const maps = {
      bold: { A: 0x1d400, a: 0x1d41a, zero: 0x1d7ce },
      italic: { A: 0x1d434, a: 0x1d44e, zero: null }
    };
    const m = maps[mode];
    if (!m) return str;
    return Array.from(str).map((ch) => {
      const code = ch.charCodeAt(0);
      if (code >= 65 && code <= 90) return String.fromCodePoint(m.A + (code - 65));
      if (code >= 97 && code <= 122) {
        if (mode === "italic" && ch === "h") return "\u210e";
        return String.fromCodePoint(m.a + (code - 97));
      }
      if (m.zero && code >= 48 && code <= 57) return String.fromCodePoint(m.zero + (code - 48));
      return ch;
    }).join("");
  }

  function applyTextFormat(kind) {
    const ta = document.getElementById("postBodyInput");
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const val = ta.value;
    const selected = val.slice(start, end);

    let replacement = selected;
    if (kind === "bold") {
      replacement = selected ? toUnicodeStyled(selected, "bold") : toUnicodeStyled("Bold text", "bold");
    } else if (kind === "italic") {
      replacement = selected ? toUnicodeStyled(selected, "italic") : toUnicodeStyled("Italic text", "italic");
    } else if (kind === "h1") {
      replacement = toUnicodeStyled((selected || "HEADING").toUpperCase(), "bold");
    } else if (kind === "ul") {
      const lines = (selected || "First point\nSecond point").split("\n");
      replacement = lines.map((l) => (l.startsWith("• ") ? l : `• ${l}`)).join("\n");
    }

    ta.value = val.slice(0, start) + replacement + val.slice(end);
    state.versions[state.activeVersionIdx] = ta.value;
    ta.focus();
    saveDraft();
    renderComposerMeta();
  }

  // Persistence
  async function loadAllState() {
    const data = await chrome.storage.local.get([
      "relayLang",
      "relayTheme",
      "relayIntroDismissed",
      "relayDraft",
      "relayDelivery",
      "relayGroupLists",
      "joinedFacebookGroups",
      "relayTemplates",
      "relayWordSets",
      "scheduledPosts",
      "schedulerPaused",
      "postHistory",
      "_missedSchedules",
      "isPostingInProgress",
      "campaignProgress"
    ]);

    state.lang = window.RelayI18n ? window.RelayI18n.getLang(data.relayLang) : "id";
    applyTheme(data.relayTheme || "light");
    applyLocale();
    const introCard = document.getElementById("introCard");
    if (introCard) introCard.hidden = Boolean(data.relayIntroDismissed);

    if (data.relayDraft) {
      state.versions = Array.isArray(data.relayDraft.versions) && data.relayDraft.versions.length
        ? data.relayDraft.versions
        : [""];
      state.activeVersionIdx = Math.min(data.relayDraft.activeVersionIdx || 0, state.versions.length - 1);
      state.selectedGroups = Array.isArray(data.relayDraft.selectedGroups) ? data.relayDraft.selectedGroups : [];
      state.background = BG_PRESETS.find((b) => b.id === data.relayDraft.backgroundId) || BG_PRESETS[0];
      state.imageIds = Array.isArray(data.relayDraft.imageIds) ? data.relayDraft.imageIds : [];
      state.imageSetsEnabled = Boolean(data.relayDraft.imageSetsEnabled);
      state.imageSets = Array.isArray(data.relayDraft.imageSets) ? data.relayDraft.imageSets : [];
      state.comments = Array.isArray(data.relayDraft.comments) ? data.relayDraft.comments : [];
    }

    if (data.relayDelivery) {
      state.delivery = { ...DEFAULT_DELIVERY, ...data.relayDelivery };
    }
    state.groupLists = Array.isArray(data.relayGroupLists) ? data.relayGroupLists : [];
    state.joinedGroups = Array.isArray(data.joinedFacebookGroups) ? data.joinedFacebookGroups : [];
    state.templates = Array.isArray(data.relayTemplates) ? data.relayTemplates : [];
    state.wordSets = Array.isArray(data.relayWordSets) ? data.relayWordSets : [];
    state.scheduledPosts = Array.isArray(data.scheduledPosts) ? data.scheduledPosts : [];
    state.schedulerPaused = Boolean(data.schedulerPaused);
    state.postHistory = Array.isArray(data.postHistory) ? data.postHistory : [];
    state.activeCampaignProgress = data.campaignProgress || null;

    // Load media thumbnails from IndexedDB
    await refreshMediaThumbs();

    renderMissedBanner(data._missedSchedules);

    if (data.campaignProgress && (data.isPostingInProgress === "started" || data.isPostingInProgress === "paused")) {
      renderProgressCard(data.campaignProgress);
    }
  }

  function renderMissedBanner(missedData) {
    const mb = document.getElementById("missedBanner");
    if (!mb) return;
    const count = Number(missedData && missedData.count) || 0;
    const actualMissed = state.scheduledPosts.filter((s) => s && s.state === "missed").length;
    if (count > 0 && actualMissed > 0) {
      document.getElementById("missedBannerText").textContent = txt(
        `${actualMissed} postingan terjadwal terlewat saat Chrome ditutup.`,
        `${actualMissed} scheduled post(s) missed while Chrome was closed or sleeping.`
      );
      mb.hidden = false;
    } else {
      mb.hidden = true;
      if (count > 0 && actualMissed === 0) {
        chrome.runtime.sendMessage({ action: "clearMissedBadge" }).catch(() => {});
      }
    }
  }

  async function saveDraft() {
    await chrome.storage.local.set({
      relayDraft: {
        versions: state.versions,
        activeVersionIdx: state.activeVersionIdx,
        selectedGroups: state.selectedGroups,
        backgroundId: state.background.id,
        imageIds: state.imageIds,
        imageSetsEnabled: state.imageSetsEnabled,
        imageSets: state.imageSets,
        comments: state.comments
      }
    });
  }

  async function refreshMediaThumbs() {
    for (const id of state.imageIds) {
      if (state.imageThumbs[id]) continue;
      const rec = await window.RelayMediaDB.getMediaRecord(id).catch(() => null);
      if (rec && rec.blob) {
        const url = URL.createObjectURL(rec.blob);
        state.imageThumbs[id] = { url, name: rec.name || "Media", type: rec.type || rec.blob.type || "" };
      }
    }
  }

  async function refreshFbStatus() {
    const res = await chrome.runtime.sendMessage({ action: "getFbStatus" }).catch(() => null);
    const st = res && res.status;
    state.fbStatus = st || null;

    const nameEl = document.getElementById("actorName");
    const subEl = document.getElementById("actorSub");
    const avEl = document.getElementById("actorAvatar");
    const banner = document.getElementById("fbSignedOutBanner");
    const previewAuthor = document.getElementById("previewAuthorName");

    if (st && st.signedIn) {
      nameEl.textContent = st.name || "Facebook";
      subEl.textContent = st.isPage ? tr("businessPage") : tr("personalProfile");
      previewAuthor.textContent = st.name || tr("personalProfile");
      banner.hidden = true;
      if (st.avatar) {
        avEl.innerHTML = "";
        const img = document.createElement("img");
        img.src = st.avatar;
        img.alt = "";
        img.onerror = () => {
          avEl.textContent = (st.name || "F")[0].toUpperCase();
        };
        avEl.appendChild(img);
      } else {
        avEl.textContent = (st.name || "F")[0].toUpperCase();
      }
    } else {
      nameEl.textContent = tr("notSignedIn");
      subEl.textContent = tr("signInHint");
      avEl.textContent = "?";
      banner.hidden = false;
    }

    renderActorMenu();
  }

  function renderActorMenu() {
    const list = document.getElementById("actorList");
    list.innerHTML = "";
    const st = state.fbStatus;
    if (!st || !st.uid) {
      list.innerHTML = `<p class="muted-text">${escapeHtml(txt(
        "Belum ada sesi Facebook aktif di Chrome ini. Buka facebook.com lalu login terlebih dahulu.",
        "No active Facebook session detected in Chrome. Open facebook.com and sign in first."
      ))}</p>`;
      return;
    }

    const items = [{ id: st.uid, name: st.name && !st.isPage ? st.name : `${tr("personalProfile")} (${st.uid})`, kind: "personal" }];
    for (const p of st.profiles || []) {
      items.push({ id: p.id, name: p.name, kind: "page" });
    }

    for (const item of items) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "actor-option" + (String(item.id) === String(st.actorId) ? " is-active" : "");
      btn.innerHTML = `<span>${escapeHtml(item.name)}</span><span class="muted-text">${item.kind === "page" ? "Page" : txt("Pribadi", "Personal")}</span>`;
      btn.addEventListener("click", async () => {
        await chrome.runtime.sendMessage({ action: "switchFbActor", actorId: item.id });
        document.getElementById("actorMenu").hidden = true;
        await refreshFbStatus();
        toast(txt(`Akun pengirim aktif: ${item.name}`, `Active identity: ${item.name}`));
      });
      list.appendChild(btn);
    }
  }

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // Tab navigation with keyboard ArrowLeft / ArrowRight (antislop R-32)
  function switchTab(tabId) {
    state.inHistory = tabId === "history";
    state.activeTab = tabId;

    const tabs = [
      { id: "create", btn: document.getElementById("tabCreateBtn"), panel: document.getElementById("panelCreate") },
      { id: "scheduled", btn: document.getElementById("tabQueueBtn"), panel: document.getElementById("panelQueue") },
      { id: "history", btn: document.getElementById("historyBtn"), panel: document.getElementById("panelHistory") }
    ];

    for (const t of tabs) {
      const active = t.id === tabId;
      if (t.btn) {
        t.btn.classList.toggle("is-active", active);
        t.btn.setAttribute("aria-selected", String(active));
        t.btn.tabIndex = active ? 0 : -1;
      }
      if (t.panel) t.panel.hidden = !active;
    }

    const dock = document.getElementById("composeDock");
    if (dock) dock.hidden = tabId !== "create";

    if (tabId === "scheduled") renderQueueTab();
    if (tabId === "history") renderHistoryView();
  }

  document.getElementById("tabCreateBtn").addEventListener("click", () => switchTab("create"));
  document.getElementById("tabQueueBtn").addEventListener("click", () => switchTab("scheduled"));
  document.getElementById("mainTabBar").addEventListener("keydown", (e) => {
    const order = ["create", "scheduled", "history"];
    const idx = order.indexOf(state.activeTab);
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      const nextIdx = e.key === "ArrowRight" ? (idx + 1) % order.length : (idx - 1 + order.length) % order.length;
      const next = order[nextIdx];
      switchTab(next);
      const nextBtn = next === "create" ? "tabCreateBtn" : next === "scheduled" ? "tabQueueBtn" : "historyBtn";
      document.getElementById(nextBtn).focus();
    }
  });

  // Renderers
  function renderComposer() {
    const ta = document.getElementById("postBodyInput");
    ta.value = state.versions[state.activeVersionIdx] || "";
    renderVersionsBar();
    renderBgSwatches();
    renderGroupSummary();
    renderMediaList();
    renderProtectionStrip();
    renderComposerMeta();
    renderQueueBadge();
    updateReadinessBar();
  }

  function renderVersionsBar() {
    const pills = document.getElementById("versionsPills");
    pills.innerHTML = "";
    const letters = ["A", "B", "C", "D", "E"];
    state.versions.forEach((_, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ver-pill" + (idx === state.activeVersionIdx ? " is-active" : "");
      btn.textContent = txt(`Versi ${letters[idx]}`, `Version ${letters[idx]}`);
      btn.addEventListener("click", () => {
        state.activeVersionIdx = idx;
        renderComposer();
      });
      if (state.versions.length > 1) {
        const rm = document.createElement("span");
        rm.textContent = " ×";
        rm.setAttribute("aria-label", txt(`Hapus versi ${letters[idx]}`, `Remove version ${letters[idx]}`));
        rm.addEventListener("click", (e) => {
          e.stopPropagation();
          state.versions.splice(idx, 1);
          state.activeVersionIdx = Math.max(0, Math.min(state.activeVersionIdx, state.versions.length - 1));
          saveDraft();
          renderComposer();
        });
        btn.appendChild(rm);
      }
      pills.appendChild(btn);
    });
    document.getElementById("addVersionBtn").disabled = state.versions.length >= 5;
  }

  function renderBgSwatches() {
    const wrap = document.getElementById("bgSwatches");
    wrap.innerHTML = "";
    for (const preset of BG_PRESETS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "swatch-btn" + (state.background.id === preset.id ? " is-active" : "");
      btn.title = preset.label;
      btn.setAttribute("aria-label", `Background ${preset.label}`);
      btn.style.background = preset.color;
      if (preset.border) btn.style.borderColor = preset.border;
      btn.addEventListener("click", () => {
        const txtVal = state.versions[state.activeVersionIdx] || "";
        const lines = txtVal.split("\n").length;
        if (preset.id !== "none" && (txtVal.length > 130 || lines > 4)) {
          showComposeAlert(txt(
            "Kartu berwarna Facebook hanya mendukung maksimal 130 karakter dan 4 baris.",
            "Facebook card backgrounds support up to 130 characters and 4 lines."
          ));
          return;
        }
        if (preset.id !== "none" && state.imageIds.length > 0) {
          showComposeAlert(txt(
            "Hapus foto lampiran jika ingin memakai latar berwarna.",
            "Remove attached photos to apply a background color card."
          ));
          return;
        }
        showComposeAlert("");
        state.background = preset;
        saveDraft();
        renderBgSwatches();
        renderPreview();
      });
      wrap.appendChild(btn);
    }
  }

  function renderGroupSummary() {
    const count = state.selectedGroups.length;
    setTextIfPresent("selectedGroupsBadge", String(count));
    setTextIfPresent(
      "selectedGroupsSummary",
      count === 0 ? tr("chooseGroupsBtn") : tr("nGroupsSelected", { n: count })
    );
    setTextIfPresent(
      "publishNowLabel",
      count > 0 ? tr("publishToNBtn", { n: count }) : tr("publishBtn")
    );
    const noHelper = document.getElementById("noGroupsHelper");
    if (noHelper) noHelper.hidden = count > 0;

    // Quick-select bar for saved group collections directly in Step 1
    const quickWrap = document.getElementById("savedListsQuickWrap");
    if (quickWrap) {
      quickWrap.innerHTML = "";
      if (state.groupLists.length) {
        quickWrap.hidden = false;
        state.groupLists.slice(0, 6).forEach((list) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "btn-mini";
          btn.textContent = `${list.name} (${list.groups.length})`;
          btn.title = txt(`Pilih kelompok "${list.name}"`, `Load collection "${list.name}"`);
          btn.addEventListener("click", () => {
            state.selectedGroups = list.groups.slice();
            saveDraft();
            renderGroupSummary();
            toast(txt(`Kelompok "${list.name}" dipilih (${list.groups.length} grup).`, `Loaded "${list.name}" (${list.groups.length} groups).`));
          });
          quickWrap.appendChild(btn);
        });
      } else {
        quickWrap.hidden = true;
      }
    }

    const chips = document.getElementById("selectedChipsWrap");
    chips.innerHTML = "";
    if (!count) {
      chips.hidden = true;
      updateReadinessBar();
      return;
    }
    chips.hidden = false;
    state.selectedGroups.slice(0, 6).forEach((g) => {
      const chip = document.createElement("span");
      chip.className = "chip";
      chip.innerHTML = `<span>${escapeHtml(g.name || g.url)}</span>`;
      const rm = document.createElement("button");
      rm.type = "button";
      rm.className = "chip-remove";
      rm.setAttribute("aria-label", txt(`Hapus ${g.name}`, `Remove ${g.name}`));
      rm.textContent = "×";
      rm.addEventListener("click", () => {
        state.selectedGroups = state.selectedGroups.filter((x) => x.url !== g.url);
        saveDraft();
        renderGroupSummary();
      });
      chip.appendChild(rm);
      chips.appendChild(chip);
    });
    if (count > 6) {
      const more = document.createElement("span");
      more.className = "chip";
      more.textContent = tr("moreGroups", { n: count - 6 });
      chips.appendChild(more);
    }
    updateReadinessBar();
  }

  function renderMediaList() {
    const list = document.getElementById("mediaPreviewList");
    list.innerHTML = "";
    if (!state.imageIds.length) {
      list.hidden = true;
    } else {
      list.hidden = false;
      state.imageIds.forEach((id, idx) => {
        const meta = state.imageThumbs[id] || { name: `Media ${idx + 1}`, url: "" };
        const row = document.createElement("div");
        row.className = "media-row";
        row.innerHTML = `
          ${meta.url ? `<img src="${meta.url}" alt="" class="media-thumb" />` : `<div class="media-thumb"></div>`}
          <span class="media-name">${escapeHtml(meta.name)}</span>
        `;
        const upBtn = document.createElement("button");
        upBtn.type = "button";
        upBtn.className = "btn-mini";
        upBtn.disabled = idx === 0;
        upBtn.setAttribute("aria-label", txt(`Naikkan ${meta.name}`, `Move ${meta.name} up`));
        upBtn.innerHTML = window.RelayIcons.iconSvg("arrowUp", { size: 12 });
        upBtn.addEventListener("click", () => {
          [state.imageIds[idx - 1], state.imageIds[idx]] = [state.imageIds[idx], state.imageIds[idx - 1]];
          saveDraft();
          renderMediaList();
          renderPreview();
        });

        const downBtn = document.createElement("button");
        downBtn.type = "button";
        downBtn.className = "btn-mini";
        downBtn.disabled = idx === state.imageIds.length - 1;
        downBtn.setAttribute("aria-label", txt(`Turunkan ${meta.name}`, `Move ${meta.name} down`));
        downBtn.innerHTML = window.RelayIcons.iconSvg("arrowDown", { size: 12 });
        downBtn.addEventListener("click", () => {
          [state.imageIds[idx + 1], state.imageIds[idx]] = [state.imageIds[idx], state.imageIds[idx + 1]];
          saveDraft();
          renderMediaList();
          renderPreview();
        });

        const rmBtn = document.createElement("button");
        rmBtn.type = "button";
        rmBtn.className = "btn-mini";
        rmBtn.setAttribute("aria-label", txt(`Hapus ${meta.name}`, `Remove ${meta.name}`));
        rmBtn.innerHTML = window.RelayIcons.iconSvg("trash", { size: 12 });
        rmBtn.addEventListener("click", async () => {
          state.imageIds.splice(idx, 1);
          if (!isMediaReferencedElsewhere(id)) {
            await window.RelayMediaDB.deleteMediaBlob(id).catch(() => {});
          }
          saveDraft();
          renderMediaList();
          renderPreview();
          updateReadinessBar();
        });

        row.append(upBtn, downBtn, rmBtn);
        list.appendChild(row);
      });
    }

    setTextIfPresent(
      "imageSetsBtnLabel",
      state.imageSetsEnabled && state.imageSets.length
        ? tr("imageSetsActive", { n: state.imageSets.length })
        : tr("imageSetsBtn")
    );
    setTextIfPresent(
      "commentsBtnLabel",
      state.comments.length
        ? tr("firstCommentActive", { n: state.comments.length })
        : tr("firstCommentBtn")
    );
    updateReadinessBar();
  }

  function renderProtectionStrip() {
    const d = state.delivery;
    const activePreset = detectSpeedPreset();
    document.querySelectorAll(".preset-btn[data-speed-preset]").forEach((btn) => {
      const match = btn.dataset.speedPreset === activePreset;
      btn.classList.toggle("is-active", match);
      btn.setAttribute("aria-checked", String(match));
    });

    const modeLabel = d.postingMethod === "safe"
      ? txt("Buka jendela Facebook", "Facebook window")
      : txt("Otomatis di latar", "Background auto");
    const jitterLabel = d.randomizeWait
      ? txt("Jeda acak aktif", "Random gap on")
      : txt("Jeda tetap", "Fixed gap");
    setTextIfPresent(
      "protectionSub",
      txt(
        `Jeda ${d.waitMinutes} mnt · ${jitterLabel} · ${modeLabel}`,
        `${d.waitMinutes} min gap · ${jitterLabel} · ${modeLabel}`
      )
    );
    updateReadinessBar();
  }

  function renderComposerMeta() {
    const txtVal = state.versions[state.activeVersionIdx] || "";
    setTextIfPresent("charCountLabel", tr("charsCount", { n: txtVal.length }));
    renderPreview();
    updateReadinessBar();
  }

  function renderPreview() {
    const col = document.getElementById("previewColumn");
    col.hidden = !state.previewOpen;
    if (!state.previewOpen) return;

    const bodyEl = document.getElementById("previewBodyText");
    const raw = state.versions[state.activeVersionIdx] || "";
    const expanded = raw ? window.RelaySpintax.expand(raw) : "";
    bodyEl.textContent = expanded || tr("previewEmpty");
    if (state.background && state.background.id !== "none" && expanded) {
      bodyEl.classList.add("has-bg");
      bodyEl.style.background = state.background.color;
    } else {
      bodyEl.classList.remove("has-bg");
      bodyEl.style.background = "";
    }

    const mediaGrid = document.getElementById("previewMediaGrid");
    mediaGrid.innerHTML = "";
    if (state.imageIds.length) {
      mediaGrid.hidden = false;
      state.imageIds.slice(0, 4).forEach((id) => {
        const meta = state.imageThumbs[id];
        if (meta && meta.url) {
          const img = document.createElement("img");
          img.src = meta.url;
          img.alt = meta.name || "";
          mediaGrid.appendChild(img);
        }
      });
    } else {
      mediaGrid.hidden = true;
    }

    const cBox = document.getElementById("previewCommentBox");
    if (state.comments.length) {
      cBox.hidden = false;
      const delayTxt = state.comments[0].delayMinutes === 0
        ? txt("langsung", "immediately")
        : `+${state.comments[0].delayMinutes}m`;
      cBox.textContent = tr("previewCommentPrefix", {
        when: delayTxt,
        text: window.RelaySpintax.expand(state.comments[0].text)
      });
    } else {
      cBox.hidden = true;
    }
  }

  function renderQueueBadge() {
    const active = state.scheduledPosts.filter((s) => s && (s.state === "scheduled" || s.state === "queued" || s.state === "missed"));
    const badge = document.getElementById("queueCountBadge");
    if (active.length) {
      badge.textContent = String(active.length);
      badge.hidden = false;
    } else {
      badge.hidden = true;
    }
  }

  function formatLocalDateInput(d) {
    const dt = d instanceof Date ? d : new Date(d);
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, "0");
    const day = String(dt.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function formatLocalTimeInput(d) {
    const dt = d instanceof Date ? d : new Date(d);
    return `${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
  }

  function isMediaReferencedElsewhere(mediaId) {
    if (!mediaId) return false;
    if (state.imageIds.includes(mediaId)) return true;
    for (const s of state.imageSets) {
      if (Array.isArray(s?.imageIds) && s.imageIds.includes(mediaId)) return true;
    }
    for (const c of state.comments) {
      if (c?.imageId === mediaId) return true;
    }
    for (const sched of state.scheduledPosts) {
      const p = sched?.post;
      if (!p) continue;
      if (Array.isArray(p.imageIds) && p.imageIds.includes(mediaId)) return true;
      if (p.videoId === mediaId) return true;
      if (Array.isArray(p.imageSets) && p.imageSets.some((s) => Array.isArray(s?.imageIds) && s.imageIds.includes(mediaId))) return true;
      if (Array.isArray(p.comments) && p.comments.some((c) => c?.imageId === mediaId)) return true;
    }
    return false;
  }

  function formatFreqLabel(freq) {
    if (freq === "daily") return txt("Setiap hari", "Daily");
    if (freq === "weekly") return txt("Mingguan", "Weekly");
    if (freq === "monthly") return txt("Bulanan", "Monthly");
    return txt("Sekali", "Once");
  }

  let queueVisibleLimit = 25;

  function renderQueueTab() {
    const listEl = document.getElementById("queueList");
    const emptyEl = document.getElementById("queueEmpty");
    const toggleBtn = document.getElementById("toggleSchedulerBtn");
    const subEl = document.getElementById("schedulerStatusSub");

    toggleBtn.textContent = state.schedulerPaused ? tr("resumeAllBtn") : tr("pauseAllBtn");
    const upcomingScheduled = state.scheduledPosts
      .filter((s) => s && s.state === "scheduled" && Number.isFinite(s.nextRunAt))
      .sort((a, b) => a.nextRunAt - b.nextRunAt);
    if (state.schedulerPaused) {
      subEl.textContent = tr("schedulerPaused");
    } else if (upcomingScheduled.length) {
      const nextAt = upcomingScheduled[0].nextRunAt;
      const diffMins = Math.max(1, Math.ceil((nextAt - Date.now()) / 60000));
      const nextTimeFmt = new Date(nextAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      subEl.textContent = txt(
        `Penjadwal aktif · Post berikutnya otomatis jam ${nextTimeFmt} (±${diffMins} mnt lagi)`,
        `Scheduler active · Next auto-post at ${nextTimeFmt} (in ~${diffMins} min)`
      );
    } else {
      subEl.textContent = tr("schedulerActive");
    }

    listEl.innerHTML = "";
    if (!state.scheduledPosts.length) {
      emptyEl.hidden = false;
      return;
    }
    emptyEl.hidden = true;

    const queuedOrder = state.scheduledPosts
      .filter((s) => s && s.state === "queued")
      .sort((a, b) => (Number(a.queuedAt) || 0) - (Number(b.queuedAt) || 0))
      .map((s) => s.id);
    const activeProg = state.activeCampaignProgress;
    const anyCampaignRunning = Boolean(
      activeProg && (activeProg.state === "started" || activeProg.state === "paused")
    );

    // Sort: running/queued first, then upcoming scheduled by soonest nextRunAt, then done/missed
    const rankOf = (s) => {
      if (anyCampaignRunning && activeProg.scheduleId === s.id) return 0;
      if (s.state === "queued") return 1;
      if (s.state === "scheduled") return 2;
      return 3;
    };
    const sorted = state.scheduledPosts.slice().sort((a, b) => {
      const ra = rankOf(a);
      const rb = rankOf(b);
      if (ra !== rb) return ra - rb;
      if (ra === 1) return (Number(a.queuedAt) || 0) - (Number(b.queuedAt) || 0);
      if (ra === 2) return (Number(a.nextRunAt) || Infinity) - (Number(b.nextRunAt) || Infinity);
      return (Number(b.lastRunAt || b.createdAt) || 0) - (Number(a.lastRunAt || a.createdAt) || 0);
    });

    const totalCount = sorted.length;
    const pendingRunCount = sorted.filter((s) => s && (s.state === "scheduled" || s.state === "missed" || s.state === "queued")).length;
    const doneOrMissedCount = sorted.filter((s) => s && (s.state === "done" || s.state === "missed")).length;
    const visibleItems = sorted.slice(0, queueVisibleLimit);

    // Compact summary + bulk actions bar (essential when managing 100-500+ schedules)
    if (totalCount > 1) {
      const bar = document.createElement("div");
      bar.className = "card";
      bar.style.padding = "8px 10px";
      bar.style.marginBottom = "8px";
      bar.innerHTML = `
        <div class="card-row" style="gap:8px;flex-wrap:wrap;">
          <span class="muted-text" style="font-size:12px;">
            ${escapeHtml(txt(
              `Menampilkan ${visibleItems.length} dari ${totalCount} jadwal`,
              `Showing ${visibleItems.length} of ${totalCount} schedules`
            ))}
          </span>
          <div class="inline-actions" style="gap:6px;flex-wrap:wrap;">
            ${pendingRunCount ? `<button type="button" class="btn-mini btn-primary" id="runAllSchedBtn">${escapeHtml(txt(`Jalankan Semua (${pendingRunCount})`, `Run All (${pendingRunCount})`))}</button>` : ""}
            ${doneOrMissedCount ? `<button type="button" class="btn-mini" id="clearDoneSchedBtn">${escapeHtml(txt(`Bersihkan Selesai (${doneOrMissedCount})`, `Clear Done (${doneOrMissedCount})`))}</button>` : ""}
            <button type="button" class="btn-mini" id="clearAllSchedBtn">${escapeHtml(txt("Hapus Semua", "Clear All"))}</button>
          </div>
        </div>
      `;
      const runAllBtn = bar.querySelector("#runAllSchedBtn");
      if (runAllBtn) {
        runAllBtn.addEventListener("click", () => {
          openModal(txt("Jalankan Semua Jadwal Sekarang", "Run All Schedules Now"), (mBody) => {
            const note = document.createElement("p");
            note.className = "helper-note";
            note.textContent = txt(
              `Jadwal #1 akan langsung diposting sekarang, lalu ${pendingRunCount - 1} jadwal berikutnya otomatis jalan berurutan sesuai jeda di bawah. Kamu tidak perlu klik satu per satu.`,
              `Schedule #1 starts immediately, and the remaining ${pendingRunCount - 1} schedules run automatically in order using the interval below.`
            );
            mBody.appendChild(note);

            const gapField = document.createElement("div");
            gapField.className = "field";
            gapField.innerHTML = `
              <label for="runAllGapMins">${escapeHtml(txt("Jeda Antar Jadwal (menit)", "Gap Between Schedules (minutes)"))}</label>
              <input id="runAllGapMins" class="input" type="number" min="1" max="240" step="1" value="5" />
              <p class="helper-note">${escapeHtml(txt("Disarankan 5–20 menit agar akun Facebook tetap aman dari pembatasan spam.", "Recommended 5–20 minutes to keep your Facebook account safe from spam limits."))}</p>
            `;
            mBody.appendChild(gapField);

            const goBtn = document.createElement("button");
            goBtn.type = "button";
            goBtn.className = "btn-primary btn-sm";
            goBtn.textContent = txt(`Mulai Jalankan ${pendingRunCount} Jadwal`, `Start ${pendingRunCount} Schedules`);
            goBtn.addEventListener("click", async () => {
              const gapVal = Math.max(1, Math.min(240, Number(gapField.querySelector("#runAllGapMins").value) || 5));
              goBtn.disabled = true;
              const res = await chrome.runtime.sendMessage({
                action: "runAllScheduledNow",
                gapMinutes: gapVal
              }).catch(() => null);
              if (res && res.ok) {
                const { scheduledPosts = [], schedulerPaused = false } = await chrome.storage.local.get(["scheduledPosts", "schedulerPaused"]);
                state.scheduledPosts = scheduledPosts;
                state.schedulerPaused = Boolean(schedulerPaused);
                renderQueueTab();
                renderQueueBadge();
                closeModal();
                toast(txt(
                  `${res.total} jadwal dijalankan berurutan (jeda ${res.gapMinutes} menit).`,
                  `${res.total} schedules started in sequence (${res.gapMinutes} min gap).`
                ));
              } else {
                goBtn.disabled = false;
                toast(res?.error || txt("Gagal menjalankan semua jadwal.", "Failed to start all schedules."));
              }
            });
            mBody.appendChild(goBtn);
          });
        });
      }
      const clearDoneBtn = bar.querySelector("#clearDoneSchedBtn");
      if (clearDoneBtn) {
        clearDoneBtn.addEventListener("click", async () => {
          const res = await chrome.runtime.sendMessage({ action: "clearScheduledPosts", scope: "done" });
          if (res && res.ok) {
            const { scheduledPosts = [] } = await chrome.storage.local.get("scheduledPosts");
            state.scheduledPosts = scheduledPosts;
            renderQueueTab();
            renderQueueBadge();
            toast(txt(`${res.removed} jadwal selesai dibersihkan.`, `Cleared ${res.removed} finished schedules.`));
          }
        });
      }
      bar.querySelector("#clearAllSchedBtn").addEventListener("click", async () => {
        const ok = window.confirm(txt(
          `Hapus semua ${totalCount} jadwal yang tersimpan?`,
          `Delete all ${totalCount} saved schedules?`
        ));
        if (!ok) return;
        const res = await chrome.runtime.sendMessage({ action: "clearScheduledPosts", scope: "all" });
        if (res && res.ok) {
          state.scheduledPosts = [];
          queueVisibleLimit = 25;
          renderQueueTab();
          renderQueueBadge();
          toast(txt("Semua jadwal berhasil dihapus.", "All schedules cleared."));
        }
      });
      listEl.appendChild(bar);
    }

    for (const item of visibleItems) {
      const card = document.createElement("div");
      card.className = "card";
      const textSnippet = ((item.post?.versions && item.post.versions[0]) || item.post?.text || txt("(Postingan media)", "(Media post)")).slice(0, 90);
      const nextStr = item.nextRunAt ? new Date(item.nextRunAt).toLocaleString() : txt("Selesai", "Completed");
      const isRunningThis = Boolean(anyCampaignRunning && activeProg.scheduleId === item.id);
      const queuePos = item.state === "queued" ? queuedOrder.indexOf(item.id) + 1 : 0;
      const ranToday = Boolean(
        item.lastRunAt &&
        new Date(item.lastRunAt).toDateString() === new Date().toDateString()
      );
      const statusLabel = isRunningThis
        ? txt("Sedang Berjalan", "Running")
        : queuePos > 0
          ? txt(`Dalam Antrean #${queuePos}`, `Queued #${queuePos}`)
          : item.state === "missed"
            ? txt("Terlewat", "Missed")
            : item.state === "done"
              ? txt("Sudah Dijalankan", "Completed")
              : ranToday
                ? txt("Sudah Jalan Hari Ini", "Ran Today")
                : txt("Terjadwal", "Scheduled");
      const mediaCount = Array.isArray(item.post?.imageIds) ? item.post.imageIds.length : 0;
      const setCount = item.post?.imageSetsEnabled && Array.isArray(item.post?.imageSets) ? item.post.imageSets.length : 0;
      const mediaInfo = setCount
        ? `${setCount} ${txt("set foto", "photo set(s)")}`
        : mediaCount
          ? `${mediaCount} ${txt("media", "media")}`
          : txt("Teks saja", "Text only");
      const groupTitle = item.groupListName
        ? `${item.groupListName} (${item.groups?.length || 0})`
        : `${item.groups?.length || 0} ${txt("grup", "group(s)")}`;
      const headerTitle = item.label
        ? `${item.label} · ${formatFreqLabel(item.schedule?.frequency)}`
        : `${formatFreqLabel(item.schedule?.frequency)} · ${groupTitle}`;
      const lastRunStr = item.lastRunAt
        ? new Date(item.lastRunAt).toLocaleString([], { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
        : "";
      const waitMin = Number(item.delivery?.waitMinutes) || Number(state.delivery?.waitMinutes) || 3.5;
      const modeLabel = item.delivery?.postingMethod === "safe"
        ? txt("Simulasi", "Safe")
        : txt("Latar Belakang", "Fast");

      card.innerHTML = `
        <div class="card-row">
          <strong>${escapeHtml(headerTitle)}</strong>
          <span class="chip">${escapeHtml(statusLabel)}</span>
        </div>
        <p class="muted-text">${escapeHtml(groupTitle)} · ${escapeHtml(mediaInfo)} · ${escapeHtml(item.schedule?.time || "09:00")} · ${txt(`Jeda ${waitMin} mnt`, `${waitMin}m gap`)} (${escapeHtml(modeLabel)})</p>
        <p class="muted-text">${escapeHtml(textSnippet)}</p>
        ${lastRunStr ? `<p class="muted-text">${txt("Terakhir dijalankan", "Last run")}: ${escapeHtml(lastRunStr)}</p>` : ""}
        <p class="muted-text">${queuePos > 0
          ? txt("Menunggu giliran otomatis setelah kampanye aktif selesai.", "Waiting in queue; runs automatically after active campaign finishes.")
          : `${txt("Jadwal berikutnya", "Next")}: ${escapeHtml(nextStr)}`}</p>
      `;
      const actions = document.createElement("div");
      actions.className = "inline-actions";
      actions.style.marginTop = "8px";

      const runBtn = document.createElement("button");
      runBtn.type = "button";
      runBtn.className = "btn-mini";
      runBtn.textContent = isRunningThis
        ? txt("Lihat Progres", "View Progress")
        : queuePos > 0
          ? txt("Batal Antrean", "Cancel Queue")
          : anyCampaignRunning
            ? txt("+ Masuk Antrean", "+ Add to Queue")
            : (ranToday || item.state === "done")
              ? txt("Jalankan Lagi", "Run Again")
              : tr("runNowBtn");
      runBtn.addEventListener("click", async () => {
        if (isRunningThis) {
          switchTab("create");
          return;
        }
        if (queuePos > 0) {
          await chrome.runtime.sendMessage({ action: "cancelQueuedSchedule", id: item.id });
          toast(txt("Dikeluarkan dari antrean.", "Removed from queue."));
          return;
        }
        const res = await chrome.runtime.sendMessage({ action: "runScheduledNow", id: item.id });
        if (res && !res.ok) {
          toast(res.error || txt("Tidak dapat menjalankan jadwal saat ini.", "Cannot start scheduled post now."));
          return;
        }
        if (res && res.queued) {
          toast(txt("Masuk antrean! Akan jalan otomatis setelah kampanye aktif selesai.", "Queued! Will run automatically after the active campaign finishes."));
          return;
        }
        switchTab("create");
        toast(txt("Postingan terjadwal dimulai.", "Scheduled post started."));
      });

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn-mini";
      editBtn.textContent = txt("Edit", "Edit");
      editBtn.addEventListener("click", () => openScheduleModal(item, true));

      const dupBtn = document.createElement("button");
      dupBtn.type = "button";
      dupBtn.className = "btn-mini";
      dupBtn.textContent = txt("Duplikat", "Duplicate");
      dupBtn.addEventListener("click", () => {
        const cloned = {
          ...item,
          id: null,
          label: item.label ? `${item.label} (Salinan)` : ""
        };
        openScheduleModal(cloned, true);
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn-mini";
      delBtn.textContent = tr("deleteBtn");
      delBtn.addEventListener("click", async () => {
        await chrome.runtime.sendMessage({ action: "deleteScheduledPost", id: item.id });
        state.scheduledPosts = state.scheduledPosts.filter((s) => s.id !== item.id);
        renderQueueTab();
        renderQueueBadge();
      });

      actions.append(runBtn, editBtn, dupBtn, delBtn);
      card.appendChild(actions);
      listEl.appendChild(card);
    }

    if (totalCount > visibleItems.length) {
      const moreBtn = document.createElement("button");
      moreBtn.type = "button";
      moreBtn.className = "btn-outline btn-sm";
      moreBtn.style.width = "100%";
      moreBtn.style.marginTop = "6px";
      const remaining = totalCount - visibleItems.length;
      moreBtn.textContent = txt(
        `Tampilkan Lebih Banyak (+${Math.min(50, remaining)} dari ${remaining} tersisa)`,
        `Load More (+${Math.min(50, remaining)} of ${remaining} remaining)`
      );
      moreBtn.addEventListener("click", () => {
        queueVisibleLimit += 50;
        renderQueueTab();
      });
      listEl.appendChild(moreBtn);
    }
  }

  function parseFacebookGroupUrl(raw) {
    const str = String(raw || "").trim();
    const gm = str.match(/facebook\.com\/groups\/([^/?#\s"']+)/i);
    if (gm) {
      return {
        id: gm[1],
        url: `https://www.facebook.com/groups/${gm[1]}/`,
        defaultName: `Group ${gm[1]}`
      };
    }
    const sm = str.match(/facebook\.com\/share\/g\/([^/?#\s"']+)/i);
    if (sm) {
      return {
        id: `share_${sm[1]}`,
        url: `https://www.facebook.com/share/g/${sm[1]}/`,
        defaultName: `Group Share ${sm[1]}`
      };
    }
    return null;
  }

  function normalizeGroupUrl(url) {
    const parsed = parseFacebookGroupUrl(url);
    if (parsed) return parsed.url.toLowerCase();
    return String(url || "").trim().toLowerCase();
  }

  async function removeGroupsFromAllLists(urls, labelHint = "") {
    const urlSet = new Set((Array.isArray(urls) ? urls : [urls]).filter(Boolean).map(normalizeGroupUrl));
    if (!urlSet.size) return;

    const matchNotRemoved = (g) => g && !urlSet.has(normalizeGroupUrl(g.url));
    state.selectedGroups = state.selectedGroups.filter(matchNotRemoved);
    state.joinedGroups = state.joinedGroups.filter(matchNotRemoved);
    state.groupLists = state.groupLists.map((list) => ({
      ...list,
      groups: Array.isArray(list.groups) ? list.groups.filter(matchNotRemoved) : []
    }));
    state.scheduledPosts = state.scheduledPosts.map((sched) => ({
      ...sched,
      groups: Array.isArray(sched.groups) ? sched.groups.filter(matchNotRemoved) : []
    }));

    await chrome.storage.local.set({
      joinedFacebookGroups: state.joinedGroups,
      relayGroupLists: state.groupLists,
      scheduledPosts: state.scheduledPosts
    });
    saveDraft();
    renderGroupSummary();
    renderQueueBadge();
    if (state.activeTab === "scheduled") renderQueueTab();
    if (state.inHistory) renderHistoryView();

    if (urlSet.size === 1) {
      toast(txt(
        `Grup "${labelHint || "terpilih"}" dihapus dari semua daftar & jadwal.`,
        `Removed "${labelHint || "group"}" from all lists & schedules.`
      ));
    } else {
      toast(txt(
        `${urlSet.size} grup gagal dihapus dari semua daftar & jadwal.`,
        `Removed ${urlSet.size} failed group(s) from all lists & schedules.`
      ));
    }
  }

  async function retryFailedGroups(failedResults, postPayload, deliveryPayload) {
    const failedGroups = (failedResults || [])
      .filter((g) => g && g.url)
      .map((g) => ({ id: g.groupId || g.id || null, name: g.name || g.url, url: g.url }));
    if (!failedGroups.length) return;
    const postToUse = postPayload || buildPostPayload();
    const deliveryToUse = deliveryPayload || state.delivery;
    const res = await chrome.runtime.sendMessage({
      action: "POST_PAYLOAD",
      payload: {
        post: postToUse,
        groups: failedGroups,
        delivery: deliveryToUse
      }
    });
    if (res && !res.ok) {
      toast(res.error || txt("Kampanye lain sedang berjalan.", "Another campaign is currently running."));
      return;
    }
    switchTab("create");
    toast(txt(
      `Mengirim ulang ke ${failedGroups.length} grup yang gagal.`,
      `Retrying ${failedGroups.length} failed group(s).`
    ));
  }

  function renderHistoryView() {
    const listEl = document.getElementById("historyList");
    const emptyEl = document.getElementById("historyEmpty");
    listEl.innerHTML = "";

    if (!state.postHistory.length) {
      emptyEl.hidden = false;
      return;
    }
    emptyEl.hidden = true;

    if (state.historyMode === "runs") {
      for (const run of state.postHistory) {
        const groups = (run.groups || []).filter((g) => {
          if (state.historyFilter === "success") return g.status === "success" || g.status === "pending";
          if (state.historyFilter === "failed") return g.status === "failed";
          return true;
        });
        if (!groups.length && state.historyFilter !== "all") continue;

        const failedInRun = (run.groups || []).filter((g) => g.status === "failed");
        const card = document.createElement("div");
        card.className = "card";
        card.innerHTML = `
          <div class="card-row">
            <strong>${new Date(run.startedAt).toLocaleString()}</strong>
            <span class="chip">${run.counts?.success || 0}/${run.counts?.total || 0} ${txt("terkirim", "sent")}</span>
          </div>
          <p class="muted-text">${escapeHtml(run.textPreview || txt("(Tanpa teks)", "(No text)"))}</p>
        `;
        if (failedInRun.length) {
          const actRow = document.createElement("div");
          actRow.className = "inline-actions";
          actRow.style.marginTop = "6px";

          if (run.post) {
            const retryBtn = document.createElement("button");
            retryBtn.type = "button";
            retryBtn.className = "btn-primary btn-sm";
            retryBtn.textContent = txt(
              `Kirim Ulang Gagal (${failedInRun.length})`,
              `Retry Failed (${failedInRun.length})`
            );
            retryBtn.addEventListener("click", () => retryFailedGroups(failedInRun, run.post, run.delivery));
            actRow.appendChild(retryBtn);
          }

          const cleanBtn = document.createElement("button");
          cleanBtn.type = "button";
          cleanBtn.className = "btn-mini";
          cleanBtn.textContent = txt(
            `Hapus ${failedInRun.length} Grup Gagal`,
            `Remove ${failedInRun.length} Failed`
          );
          cleanBtn.addEventListener("click", () => removeGroupsFromAllLists(failedInRun.map((g) => g.url)));
          actRow.appendChild(cleanBtn);
          card.appendChild(actRow);
        }

        const rows = document.createElement("div");
        rows.className = "progress-results";
        for (const g of groups) {
          const r = document.createElement("div");
          r.className = "res-row";
          const left = document.createElement("div");
          left.style.flex = "1";
          left.style.minWidth = "0";
          const link = document.createElement("a");
          link.href = g.url || "#";
          link.target = "_blank";
          link.rel = "noopener";
          link.textContent = g.name || g.url;
          left.appendChild(link);
          if (g.error) {
            const errEl = document.createElement("div");
            errEl.className = "muted-text";
            errEl.style.fontSize = "11px";
            errEl.textContent = g.error;
            left.appendChild(errEl);
          }

          const right = document.createElement("div");
          right.className = "inline-actions";
          const statusSpan = document.createElement("span");
          statusSpan.className = `res-status-${g.status}`;
          statusSpan.innerHTML = `${escapeHtml(g.status)}${g.postUrl ? ` · <a href="${escapeHtml(g.postUrl)}" target="_blank" rel="noopener">${txt("Buka", "Open")}</a>` : ""}`;
          right.appendChild(statusSpan);

          if (g.status === "failed") {
            const rmBtn = document.createElement("button");
            rmBtn.type = "button";
            rmBtn.className = "btn-mini";
            rmBtn.textContent = txt("Hapus", "Remove");
            rmBtn.title = txt("Hapus grup ini dari semua daftar & jadwal", "Remove this group from all lists & schedules");
            rmBtn.addEventListener("click", () => removeGroupsFromAllLists([g.url], g.name || g.url));
            right.appendChild(rmBtn);
          }

          r.append(left, right);
          rows.appendChild(r);
        }
        card.appendChild(rows);
        listEl.appendChild(card);
      }
    } else {
      const stats = new Map();
      for (const run of state.postHistory) {
        for (const g of run.groups || []) {
          const cur = stats.get(g.url) || { name: g.name || g.url, url: g.url, ok: 0, fail: 0, lastError: "" };
          if (g.status === "success" || g.status === "pending") cur.ok++;
          else {
            cur.fail++;
            if (g.error && !cur.lastError) cur.lastError = g.error;
          }
          stats.set(g.url, cur);
        }
      }
      const visibleItems = Array.from(stats.values()).filter((item) => {
        if (state.historyFilter === "failed" && item.fail === 0) return false;
        if (state.historyFilter === "success" && item.ok === 0) return false;
        return true;
      });
      const failedVisible = visibleItems.filter((i) => i.fail > 0);
      if (failedVisible.length && state.historyFilter === "failed") {
        const bulkBar = document.createElement("div");
        bulkBar.className = "inline-actions";
        bulkBar.style.marginBottom = "8px";
        const bulkBtn = document.createElement("button");
        bulkBtn.type = "button";
        bulkBtn.className = "btn-outline btn-sm";
        bulkBtn.textContent = txt(
          `Hapus Semua Grup Gagal (${failedVisible.length}) dari Daftar`,
          `Remove All Failed Groups (${failedVisible.length}) from Lists`
        );
        bulkBtn.addEventListener("click", () => removeGroupsFromAllLists(failedVisible.map((i) => i.url)));
        bulkBar.appendChild(bulkBtn);
        listEl.appendChild(bulkBar);
      }

      for (const item of visibleItems) {
        const card = document.createElement("div");
        card.className = "list-item";
        card.innerHTML = `
          <div style="min-width:0;flex:1;">
            <strong>${escapeHtml(item.name)}</strong>
            <div class="muted-text">${item.ok} ${txt("terkirim", "sent")}, ${item.fail} ${txt("gagal", "failed")}</div>
            ${item.lastError ? `<div class="muted-text" style="font-size:11px;">${escapeHtml(item.lastError)}</div>` : ""}
          </div>
        `;
        const btns = document.createElement("div");
        btns.className = "inline-actions";
        const openA = document.createElement("a");
        openA.href = item.url;
        openA.target = "_blank";
        openA.rel = "noopener";
        openA.className = "btn-mini";
        openA.textContent = txt("Buka", "Open");

        const rmBtn = document.createElement("button");
        rmBtn.type = "button";
        rmBtn.className = "btn-mini";
        rmBtn.textContent = txt("Hapus", "Remove");
        rmBtn.title = txt("Hapus grup ini dari semua daftar & jadwal", "Remove this group from all lists & schedules");
        rmBtn.addEventListener("click", () => removeGroupsFromAllLists([item.url], item.name));

        btns.append(openA, rmBtn);
        card.appendChild(btns);
        listEl.appendChild(card);
      }
    }
  }

  function renderProgressCard(progress) {
    const card = document.getElementById("liveProgressCard");
    if (!progress || progress.state === "completed" || progress.state === "idle") {
      if (!progress || !progress.results?.length) {
        card.hidden = true;
        return;
      }
    }
    card.hidden = false;
    const pct = progress.total ? Math.round((progress.done / progress.total) * 100) : 0;
    document.getElementById("progressFill").style.width = `${pct}%`;
    document.getElementById("progressCounts").textContent = `${progress.done} / ${progress.total}`;
    document.getElementById("progressHeadline").textContent =
      progress.state === "paused"
        ? tr("postingPaused")
        : progress.state === "completed"
          ? tr("postingDone")
          : progress.state === "stopped"
            ? tr("postingStopped")
            : tr("postingRunning");

    const nextText = progress.nextPostAt
      ? txt(
          `Post berikut pukul ${new Date(progress.nextPostAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`,
          `Next post at ${new Date(progress.nextPostAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`
        )
      : progress.currentGroup
        ? txt(
            `Mengirim ke ${progress.currentGroup.name || progress.currentGroup.url}`,
            `Posting to ${progress.currentGroup.name || progress.currentGroup.url}`
          )
        : txt(
            `${progress.successCount} terkirim, ${progress.pendingCount} tertunda, ${progress.failedCount} gagal`,
            `${progress.successCount} sent, ${progress.pendingCount} pending, ${progress.failedCount} failed`
          );
    document.getElementById("progressMeta").textContent = nextStrClean(nextText);

    const pauseBtn = document.getElementById("pauseResumeBtn");
    pauseBtn.querySelector("span:last-child").textContent = progress.state === "paused" ? tr("resumeBtn") : tr("pauseBtn");
    const stopBtn = document.getElementById("stopCampaignBtn");
    if (stopBtn) stopBtn.querySelector("span:last-child").textContent = tr("stopBtn");

    const resList = document.getElementById("progressGroupResults");
    resList.innerHTML = "";
    const failedAll = (progress.results || []).filter((r) => r.status === "failed");
    if (failedAll.length) {
      const bulkRow = document.createElement("div");
      bulkRow.className = "inline-actions";
      bulkRow.style.marginBottom = "6px";

      if (progress.state !== "started" && progress.state !== "paused") {
        const retryBtn = document.createElement("button");
        retryBtn.type = "button";
        retryBtn.className = "btn-primary btn-sm";
        retryBtn.textContent = txt(
          `Kirim Ulang Gagal (${failedAll.length})`,
          `Retry Failed (${failedAll.length})`
        );
        retryBtn.addEventListener("click", () => retryFailedGroups(failedAll, progress.post, progress.delivery));
        bulkRow.appendChild(retryBtn);
      }

      const bulkBtn = document.createElement("button");
      bulkBtn.type = "button";
      bulkBtn.className = "btn-mini";
      bulkBtn.textContent = txt(
        `Hapus ${failedAll.length} Grup Gagal`,
        `Remove ${failedAll.length} Failed`
      );
      bulkBtn.addEventListener("click", () => removeGroupsFromAllLists(failedAll.map((r) => r.url)));
      bulkRow.appendChild(bulkBtn);
      resList.appendChild(bulkRow);
    }

    for (const r of (progress.results || []).slice(-12).reverse()) {
      const row = document.createElement("div");
      row.className = "res-row";
      const nameLink = document.createElement("a");
      nameLink.href = r.url || "#";
      nameLink.target = "_blank";
      nameLink.rel = "noopener";
      nameLink.textContent = r.name || r.url;

      const right = document.createElement("div");
      right.className = "inline-actions";
      const st = document.createElement("span");
      st.className = `res-status-${r.status}`;
      st.textContent = `${r.status}${r.error ? `: ${r.error.slice(0, 42)}` : ""}`;
      right.appendChild(st);

      if (r.status === "failed") {
        const rmBtn = document.createElement("button");
        rmBtn.type = "button";
        rmBtn.className = "btn-mini";
        rmBtn.textContent = "×";
        rmBtn.title = txt("Hapus grup ini dari semua daftar & jadwal", "Remove this group from all lists & schedules");
        rmBtn.addEventListener("click", () => removeGroupsFromAllLists([r.url], r.name || r.url));
        right.appendChild(rmBtn);
      }

      row.append(nameLink, right);
      resList.appendChild(row);
    }
  }

  function nextStrClean(s) {
    return String(s || "");
  }

  // Modals
  function openGroupsModal() {
    openModal(txt("Pilih Grup Tujuan", "Choose Target Groups"), (body) => {
      const selectedUrls = new Set(state.selectedGroups.map((g) => g.url));
      const allPool = new Map();
      for (const g of state.joinedGroups) allPool.set(g.url, g);
      for (const l of state.groupLists) {
        for (const g of l.groups || []) allPool.set(g.url, g);
      }
      for (const g of state.selectedGroups) allPool.set(g.url, g);
      const poolArr = Array.from(allPool.values());

      const guide = document.createElement("p");
      guide.className = "helper-note";
      guide.textContent = txt(
        "Cara termudah: klik 'Ambil Otomatis dari Facebook' (pastikan sudah login Facebook), atau tempel link grup secara manual.",
        "Easiest way: click 'Auto-Scan Facebook' (stay signed in), or paste group links manually."
      );
      body.appendChild(guide);

      const controls = document.createElement("div");
      controls.className = "inline-actions";
      const scanBtn = document.createElement("button");
      scanBtn.type = "button";
      scanBtn.className = "btn-outline btn-sm";
      scanBtn.textContent = txt("Ambil Otomatis dari Facebook", "Auto-Scan Facebook");
      scanBtn.addEventListener("click", async () => {
        scanBtn.disabled = true;
        scanBtn.textContent = txt("Sedang mengambil grup...", "Scanning Facebook...");
        const res = await chrome.runtime.sendMessage({ action: "collectJoinedGroups" });
        scanBtn.disabled = false;
        scanBtn.textContent = txt("Ambil Otomatis dari Facebook", "Auto-Scan Facebook");
        if (res && res.ok) {
          state.joinedGroups = res.groups || [];
          toast(txt(`Ditemukan ${state.joinedGroups.length} grup.`, `Found ${state.joinedGroups.length} groups.`));
          openGroupsModal();
        } else {
          toast(res?.error || txt("Gagal mengambil daftar grup. Pastikan sudah login Facebook.", "Scan failed. Make sure Facebook is signed in."));
        }
      });

      const addManualBtn = document.createElement("button");
      addManualBtn.type = "button";
      addManualBtn.className = "btn-outline btn-sm";
      addManualBtn.textContent = txt("Tempel Link / CSV", "Paste URL / CSV");
      addManualBtn.addEventListener("click", openManualImportModal);

      const healthBtn = document.createElement("button");
      healthBtn.type = "button";
      healthBtn.className = "btn-outline btn-sm";
      healthBtn.id = "checkGroupsHealthBtn";
      healthBtn.textContent = txt("Cek Kesehatan", "Health Check");

      controls.style.flexWrap = "wrap";
      controls.append(scanBtn, addManualBtn, healthBtn);
      body.appendChild(controls);

      const healthBar = document.createElement("div");
      healthBar.className = "inline-actions";
      healthBar.hidden = true;
      healthBar.style.justifyContent = "space-between";
      const healthSummary = document.createElement("span");
      healthSummary.className = "muted-text";
      const cleanDeadBtn = document.createElement("button");
      cleanDeadBtn.type = "button";
      cleanDeadBtn.className = "btn-danger btn-sm";
      cleanDeadBtn.textContent = txt("Bersihkan Bermasalah", "Remove Inactive");
      healthBar.append(healthSummary, cleanDeadBtn);
      body.appendChild(healthBar);

      const healthMap = new Map();

      const searchWrap = document.createElement("div");
      searchWrap.className = "field";
      searchWrap.innerHTML = `<label for="grpSearch">${escapeHtml(txt("Cari grup", "Filter groups"))}</label><input id="grpSearch" class="input" type="search" placeholder="${escapeHtml(txt("Ketik nama atau link grup...", "Search by group name or URL..."))}" />`;
      body.appendChild(searchWrap);

      const listContainer = document.createElement("div");
      listContainer.className = "stack-list";
      listContainer.style.maxHeight = "240px";
      listContainer.style.overflowY = "auto";
      body.appendChild(listContainer);

      const renderPool = (query = "") => {
        listContainer.innerHTML = "";
        const q = query.trim().toLowerCase();
        const filtered = poolArr.filter(
          (g) => !q || (g.name || "").toLowerCase().includes(q) || (g.url || "").toLowerCase().includes(q)
        );
        if (!filtered.length) {
          listContainer.innerHTML = `<p class="muted-text">${escapeHtml(txt(
            "Belum ada grup tersimpan. Pilih 'Ambil Otomatis dari Facebook' atau 'Tempel Link / CSV' di atas.",
            "No groups saved yet. Click 'Auto-Scan Facebook' or 'Paste URL / CSV' above."
          ))}</p>`;
          return;
        }
        for (const g of filtered) {
          const lbl = document.createElement("label");
          lbl.className = "list-item";
          const cb = document.createElement("input");
          cb.type = "checkbox";
          cb.checked = selectedUrls.has(g.url);
          cb.addEventListener("change", () => {
            if (cb.checked) selectedUrls.add(g.url);
            else selectedUrls.delete(g.url);
          });
          const title = document.createElement("span");
          title.style.flex = "1";
          title.textContent = g.name || g.url;
          lbl.append(cb, title);
          const h = healthMap.get(g.url);
          if (h) {
            const badge = document.createElement("span");
            badge.className = "chip";
            if (h.status === "ok") {
              badge.style.background = "var(--ok-soft)";
              badge.style.color = "var(--ok)";
              badge.textContent = txt("Sehat", "Active");
            } else if (h.status === "archived") {
              badge.style.background = "var(--warn-soft)";
              badge.style.color = "var(--warn)";
              badge.textContent = txt("Diarsipkan", "Archived");
            } else {
              badge.style.background = "var(--err-soft)";
              badge.style.color = "var(--err)";
              badge.textContent = txt("Bermasalah", "Unavailable");
            }
            lbl.appendChild(badge);
          } else if (g.isBuySell) {
            const tag = document.createElement("span");
            tag.className = "chip";
            tag.textContent = txt("Jual Beli", "Buy & Sell");
            lbl.appendChild(tag);
          }
          listContainer.appendChild(lbl);
        }
      };

      healthBtn.addEventListener("click", async () => {
        if (!requirePro(txt("Cek Kesehatan Grup", "Group Health Check"))) return;
        if (!poolArr.length) {
          toast(txt("Belum ada grup untuk dicek.", "No groups to check yet."));
          return;
        }
        healthBtn.disabled = true;
        healthBtn.textContent = txt("Memeriksa...", "Checking...");
        const res = await chrome.runtime.sendMessage({ action: "checkGroupsHealth", groups: poolArr }).catch(() => null);
        healthBtn.disabled = false;
        healthBtn.textContent = txt("Cek Kesehatan", "Health Check");
        if (!res || !res.ok || !Array.isArray(res.results)) {
          toast(txt("Gagal memeriksa kesehatan grup.", "Group health check failed."));
          return;
        }
        healthMap.clear();
        let badCount = 0;
        for (const r of res.results) {
          healthMap.set(r.url, r);
          if (r.status !== "ok") badCount++;
        }
        const okCount = res.results.length - badCount;
        healthSummary.textContent = txt(
          `${okCount} sehat, ${badCount} bermasalah/diarsipkan`,
          `${okCount} active, ${badCount} inactive/archived`
        );
        cleanDeadBtn.hidden = badCount === 0;
        healthBar.hidden = false;
        renderPool(searchWrap.querySelector("input").value);
      });

      cleanDeadBtn.addEventListener("click", async () => {
        const badUrls = new Set(
          Array.from(healthMap.entries()).filter(([, v]) => v.status !== "ok").map(([k]) => k)
        );
        if (!badUrls.size) return;
        state.joinedGroups = state.joinedGroups.filter((g) => !badUrls.has(g.url));
        state.selectedGroups = state.selectedGroups.filter((g) => !badUrls.has(g.url));
        for (const u of badUrls) selectedUrls.delete(u);
        await chrome.storage.local.set({ joinedFacebookGroups: state.joinedGroups });
        saveDraft();
        renderGroupSummary();
        toast(txt(`${badUrls.size} grup bermasalah dihapus.`, `Removed ${badUrls.size} inactive group(s).`));
        openGroupsModal();
      });

      renderPool();
      searchWrap.querySelector("input").addEventListener("input", (e) => renderPool(e.target.value));

      const foot = document.createElement("div");
      foot.className = "inline-actions";
      const saveAsListBtn = document.createElement("button");
      saveAsListBtn.type = "button";
      saveAsListBtn.className = "btn-outline btn-sm";
      saveAsListBtn.textContent = txt("Simpan jadi Daftar", "Save as List");
      saveAsListBtn.addEventListener("click", async () => {
        const chosen = poolArr.filter((g) => selectedUrls.has(g.url));
        if (!chosen.length) {
          toast(txt("Centang minimal 1 grup dulu.", "Select at least one group first."));
          return;
        }
        const defaultName = txt(`Kelompok ${state.groupLists.length + 1}`, `Collection ${state.groupLists.length + 1}`);
        const inputName = window.prompt(txt("Beri nama kelompok grup ini:", "Name this group collection:"), defaultName);
        if (inputName === null) return;
        const name = inputName.trim() || defaultName;
        state.groupLists.unshift({ id: `list_${Date.now()}`, name, groups: chosen });
        await chrome.storage.local.set({ relayGroupLists: state.groupLists });
        renderGroupSummary();
        toast(txt(`Tersimpan "${name}" (${chosen.length} grup)`, `Saved "${name}" (${chosen.length} groups)`));
      });

      const confirmBtn = document.createElement("button");
      confirmBtn.type = "button";
      confirmBtn.className = "btn-primary btn-sm";
      confirmBtn.style.flex = "1";
      confirmBtn.textContent = txt("Pakai Grup Terpilih", "Use Selected Groups");
      confirmBtn.addEventListener("click", () => {
        state.selectedGroups = poolArr.filter((g) => selectedUrls.has(g.url));
        saveDraft();
        renderGroupSummary();
        closeModal();
      });

      foot.append(saveAsListBtn, confirmBtn);
      body.appendChild(foot);
    });
  }

  function openManualImportModal() {
    openModal(txt("Tempel Link Grup atau CSV", "Add Group URLs or CSV"), (body) => {
      const nameF = document.createElement("div");
      nameF.className = "field";
      nameF.innerHTML = `<label for="manualListName">${escapeHtml(txt("Nama Kelompok Grup (otomatis terisi dari nama file CSV)", "Group Collection Name (auto-filled from CSV filename)"))}</label>
        <input id="manualListName" class="input" type="text" placeholder="${escapeHtml(txt("Contoh: Grup Jual Beli Jakarta", "e.g. Jakarta Marketplace Groups"))}" />`;
      body.appendChild(nameF);

      const f = document.createElement("div");
      f.className = "field";
      f.innerHTML = `<label for="manualUrls">${escapeHtml(txt("Tempel link grup Facebook (satu baris satu link)", "Paste Facebook group URLs (one per line)"))}</label>
        <textarea id="manualUrls" class="input" rows="5" placeholder="https://www.facebook.com/groups/123456789/"></textarea>`;
      body.appendChild(f);

      const fileF = document.createElement("div");
      fileF.className = "field";
      fileF.innerHTML = `<label for="csvImport">${escapeHtml(txt("Atau unggah file .csv / .txt (dari Excel / Sheets)", "Or import .csv / .txt file (from Excel / Sheets)"))}</label>
        <div class="inline-actions">
          <input id="csvImport" type="file" accept=".csv,.txt" style="flex:1;" />
          <button type="button" class="btn-outline btn-sm" id="downloadSampleCsvBtn">${escapeHtml(txt("Unduh Contoh CSV", "Download Sample CSV"))}</button>
        </div>
        <p class="helper-note">${escapeHtml(txt("Format CSV: 1 kolom berisi Group URL (satu link per baris).", "CSV format: 1 column with Group URL (one link per row)."))}</p>`;
      body.appendChild(fileF);

      const optF = document.createElement("div");
      optF.className = "field";
      optF.innerHTML = `<label style="display:flex;align-items:center;gap:8px;font-weight:500;cursor:pointer;">
          <input id="manualAutoSelect" type="checkbox" checked />
          <span>${escapeHtml(txt("Langsung pilih semua grup ini & simpan jadi Kelompok Grup", "Auto-select all imported groups & save as a Collection"))}</span>
        </label>`;
      body.appendChild(optF);

      fileF.querySelector("#downloadSampleCsvBtn").addEventListener("click", () => {
        const csvSample = [
          "Group URL",
          "https://www.facebook.com/groups/123456789012345/",
          "https://www.facebook.com/groups/contohgrupjualbeli/"
        ].join("\r\n");
        const blob = new Blob(["\uFEFF" + csvSample], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = isId() ? "relaypost-contoh-grup.csv" : "relaypost-sample-groups.csv";
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
          URL.revokeObjectURL(url);
          a.remove();
        }, 1000);
        toast(txt("File contoh CSV diunduh.", "Sample CSV downloaded."));
      });

      fileF.querySelector("#csvImport").addEventListener("change", async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const nameInput = nameF.querySelector("#manualListName");
        if (nameInput && !nameInput.value.trim()) {
          nameInput.value = file.name.replace(/\.(csv|txt)$/i, "").replace(/[_-]+/g, " ").trim();
        }
        const text = await file.text();
        const ta = f.querySelector("textarea");
        ta.value = (ta.value ? ta.value + "\n" : "") + text.replace(/^\uFEFF/, "");
      });

      const addBtn = document.createElement("button");
      addBtn.type = "button";
      addBtn.className = "btn-primary btn-sm";
      addBtn.textContent = txt("Tambahkan & Pilih Grup", "Import & Select Groups");
      addBtn.addEventListener("click", async () => {
        const rawLines = f.querySelector("textarea").value.split(/[\r\n]+/).map((s) => s.trim()).filter(Boolean);
        const importedMap = new Map();
        let newlyAdded = 0;

        for (const rawLine of rawLines) {
          const cells = rawLine.split(/[,;\t]+/).map((c) => c.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
          for (let ci = 0; ci < cells.length; ci++) {
            const parsed = parseFacebookGroupUrl(cells[ci]);
            if (!parsed) continue;
            const url = parsed.url;
            const normKey = url.toLowerCase();
            let existing = state.joinedGroups.find((g) => normalizeGroupUrl(g.url) === normKey);
            if (!existing) {
              const maybeName = cells.find((c, idx) =>
                idx !== ci &&
                !/^\d+$/.test(c) &&
                !/facebook\.com\/(?:groups|share\/g)\//i.test(c) &&
                !/^(no|nama|name|nama_grup|nama\s+group|group_name|link|url)$/i.test(c)
              );
              existing = { id: parsed.id, name: maybeName || parsed.defaultName, url };
              state.joinedGroups.push(existing);
              newlyAdded += 1;
            }
            importedMap.set(normKey, existing);
          }
        }

        const importedGroups = Array.from(importedMap.values());
        if (!importedGroups.length) {
          toast(txt("Tidak ada link grup Facebook yang valid.", "No valid Facebook group URLs found."));
          return;
        }

        await chrome.storage.local.set({ joinedFacebookGroups: state.joinedGroups });

        const autoSelect = optF.querySelector("#manualAutoSelect")?.checked !== false;
        if (autoSelect) {
          const customName = nameF.querySelector("#manualListName")?.value.trim();
          const listName = customName || txt(`Import ${state.groupLists.length + 1}`, `Import ${state.groupLists.length + 1}`);
          state.groupLists.unshift({
            id: `list_${Date.now()}`,
            name: listName,
            groups: importedGroups.slice()
          });
          await chrome.storage.local.set({ relayGroupLists: state.groupLists });

          state.selectedGroups = importedGroups.slice();
          saveDraft();
          renderGroupSummary();
          closeModal();
          toast(txt(
            `${importedGroups.length} grup dipilih & disimpan sebagai kelompok "${listName}".`,
            `${importedGroups.length} group(s) selected & saved as "${listName}".`
          ));
          return;
        }

        toast(txt(`${newlyAdded} grup baru ditambahkan.`, `Added ${newlyAdded} new group(s).`));
        openGroupsModal();
      });
      body.appendChild(addBtn);
    });
  }

  function openListsModal() {
    openModal(txt("Kelompok Grup Tersimpan", "Saved Group Collections"), (body) => {
      if (!state.groupLists.length) {
        body.innerHTML = `<p class="muted-text">${escapeHtml(txt(
          "Belum ada kelompok tersimpan. Unggah CSV atau centang grup di 'Pilih Grup Tujuan' lalu simpan jadi kelompok.",
          "No saved collections yet. Import a CSV or select groups in 'Choose Target Groups' and save as a list."
        ))}</p>`;
        return;
      }
      for (const list of state.groupLists) {
        const row = document.createElement("div");
        row.className = "list-item";
        row.innerHTML = `<div><strong>${escapeHtml(list.name)}</strong><div class="muted-text">${list.groups.length} ${txt("grup", "group(s)")}</div></div>`;
        const btns = document.createElement("div");
        btns.className = "inline-actions";

        const useBtn = document.createElement("button");
        useBtn.type = "button";
        useBtn.className = "btn-primary btn-sm";
        useBtn.textContent = txt("Pakai", "Load");
        useBtn.addEventListener("click", () => {
          state.selectedGroups = list.groups.slice();
          saveDraft();
          renderGroupSummary();
          closeModal();
        });

        const mergeBtn = document.createElement("button");
        mergeBtn.type = "button";
        mergeBtn.className = "btn-mini";
        mergeBtn.textContent = txt("+ Gabung", "+ Merge");
        mergeBtn.addEventListener("click", () => {
          const map = new Map(state.selectedGroups.map((g) => [g.url, g]));
          for (const g of list.groups) map.set(g.url, g);
          state.selectedGroups = Array.from(map.values());
          saveDraft();
          renderGroupSummary();
          closeModal();
          toast(txt(`Kelompok "${list.name}" digabungkan (total ${state.selectedGroups.length} grup).`, `Merged "${list.name}" (${state.selectedGroups.length} groups total).`));
        });

        const editGroupsBtn = document.createElement("button");
        editGroupsBtn.type = "button";
        editGroupsBtn.className = "btn-mini";
        editGroupsBtn.textContent = txt("Edit Grup", "Edit Groups");
        editGroupsBtn.addEventListener("click", () => openEditListGroupsModal(list));

        const renameBtn = document.createElement("button");
        renameBtn.type = "button";
        renameBtn.className = "btn-mini";
        renameBtn.textContent = txt("Nama", "Rename");
        renameBtn.addEventListener("click", async () => {
          const next = window.prompt(txt("Ubah nama kelompok:", "Rename collection:"), list.name);
          if (!next || !next.trim()) return;
          list.name = next.trim();
          await chrome.storage.local.set({ relayGroupLists: state.groupLists });
          renderGroupSummary();
          openListsModal();
        });

        const splitBtn = document.createElement("button");
        splitBtn.type = "button";
        splitBtn.className = "btn-mini";
        splitBtn.textContent = txt("Pecah", "Split");
        splitBtn.addEventListener("click", () => openSplitListModal(list));

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn-mini";
        delBtn.textContent = tr("deleteBtn");
        delBtn.addEventListener("click", async () => {
          state.groupLists = state.groupLists.filter((l) => l.id !== list.id);
          await chrome.storage.local.set({ relayGroupLists: state.groupLists });
          renderGroupSummary();
          openListsModal();
        });

        btns.append(useBtn, mergeBtn, editGroupsBtn, renameBtn, splitBtn, delBtn);
        row.appendChild(btns);
        body.appendChild(row);
      }
    });
  }

  function openEditListGroupsModal(list) {
    openModal(txt(`Isi Kelompok: ${list.name}`, `Groups in: ${list.name}`), (body) => {
      const renderItems = () => {
        body.innerHTML = "";
        const backBtn = document.createElement("button");
        backBtn.type = "button";
        backBtn.className = "btn-outline btn-sm";
        backBtn.style.marginBottom = "10px";
        backBtn.textContent = txt("← Kembali ke Daftar Kelompok", "← Back to Collections");
        backBtn.addEventListener("click", openListsModal);
        body.appendChild(backBtn);

        if (!list.groups.length) {
          const p = document.createElement("p");
          p.className = "muted-text";
          p.textContent = txt("Kelompok ini sudah kosong.", "This collection is now empty.");
          body.appendChild(p);
          return;
        }

        const wrap = document.createElement("div");
        wrap.className = "stack-list";
        for (const g of list.groups) {
          const row = document.createElement("div");
          row.className = "list-item";
          const link = document.createElement("a");
          link.href = g.url;
          link.target = "_blank";
          link.rel = "noopener";
          link.textContent = g.name || g.url;
          link.style.flex = "1";
          link.style.minWidth = "0";
          link.style.wordBreak = "break-word";

          const rmBtn = document.createElement("button");
          rmBtn.type = "button";
          rmBtn.className = "btn-mini";
          rmBtn.textContent = txt("Hapus", "Remove");
          rmBtn.addEventListener("click", async () => {
            list.groups = list.groups.filter((x) => normalizeGroupUrl(x.url) !== normalizeGroupUrl(g.url));
            await chrome.storage.local.set({ relayGroupLists: state.groupLists });
            renderGroupSummary();
            renderItems();
            toast(txt(`"${g.name || g.url}" dihapus dari kelompok "${list.name}".`, `Removed "${g.name || g.url}" from "${list.name}".`));
          });

          row.append(link, rmBtn);
          wrap.appendChild(row);
        }
        body.appendChild(wrap);
      };
      renderItems();
    });
  }

  function openSplitListModal(list) {
    openModal(txt(`Pecah "${list.name}"`, `Split "${list.name}"`), (body) => {
      const f = document.createElement("div");
      f.className = "field";
      f.innerHTML = `<label for="splitSize">${escapeHtml(txt("Jumlah grup per daftar kecil", "Groups per smaller list"))}</label>
        <input id="splitSize" class="input" type="number" min="2" max="100" value="10" />`;
      body.appendChild(f);

      const goBtn = document.createElement("button");
      goBtn.type = "button";
      goBtn.className = "btn-primary btn-sm";
      goBtn.textContent = txt("Buat Pecahan Daftar", "Create Split Lists");
      goBtn.addEventListener("click", async () => {
        const size = Math.max(2, Number(f.querySelector("input").value) || 10);
        const created = [];
        for (let i = 0; i < list.groups.length; i += size) {
          const part = Math.floor(i / size) + 1;
          created.push({
            id: `list_${Date.now()}_${part}`,
            name: `${list.name} #${part}`,
            groups: list.groups.slice(i, i + size)
          });
        }
        state.groupLists = [...created, ...state.groupLists];
        await chrome.storage.local.set({ relayGroupLists: state.groupLists });
        toast(txt(`${created.length} daftar kecil dibuat.`, `Created ${created.length} split lists.`));
        openListsModal();
      });
      body.appendChild(goBtn);
    });
  }

  function openSpintaxModal() {
    if (!requirePro(txt("Variasi Kata (Spintax)", "Word Variations (Spintax)"))) return;
    openModal(txt("Buat Variasi Kalimat Otomatis", "Auto Text Variations (Spintax)"), (body) => {
      const tip = document.createElement("p");
      tip.className = "helper-note";
      tip.textContent = txt(
        "Masukkan beberapa pilihan kata. Setiap grup akan mendapat salah satu pilihan secara acak agar tulisan tidak sama persis.",
        "Add word choices below. Each group gets a random variation so posts look natural."
      );
      body.appendChild(tip);

      const optionsWrap = document.createElement("div");
      optionsWrap.className = "stack-list";
      const opts = isId()
        ? ["Halo semuanya!", "Permisi admin & teman-teman!", "Selamat pagi kakak!"]
        : ["Hello everyone!", "Hi group members!", "Hey friends!"];

      const renderOpts = () => {
        optionsWrap.innerHTML = "";
        opts.forEach((val, idx) => {
          const row = document.createElement("div");
          row.className = "inline-actions";
          const inp = document.createElement("input");
          inp.type = "text";
          inp.className = "input";
          inp.value = val;
          inp.setAttribute("aria-label", txt(`Pilihan ${idx + 1}`, `Variation option ${idx + 1}`));
          inp.addEventListener("input", () => {
            opts[idx] = inp.value;
          });
          row.appendChild(inp);
          if (opts.length > 2) {
            const rm = document.createElement("button");
            rm.type = "button";
            rm.className = "btn-mini";
            rm.textContent = txt("Hapus", "Remove");
            rm.addEventListener("click", () => {
              opts.splice(idx, 1);
              renderOpts();
            });
            row.appendChild(rm);
          }
          optionsWrap.appendChild(row);
        });
      };
      renderOpts();
      body.appendChild(optionsWrap);

      const addOptBtn = document.createElement("button");
      addOptBtn.type = "button";
      addOptBtn.className = "btn-outline btn-sm";
      addOptBtn.textContent = txt("+ Tambah Pilihan", "+ Add Option");
      addOptBtn.addEventListener("click", () => {
        if (opts.length >= 8) return;
        opts.push("");
        renderOpts();
      });

      const insertBtn = document.createElement("button");
      insertBtn.type = "button";
      insertBtn.className = "btn-primary btn-sm";
      insertBtn.textContent = txt("Sisipkan ke Postingan", "Insert into Post");
      insertBtn.addEventListener("click", () => {
        const clean = opts.map((s) => s.trim()).filter(Boolean);
        if (clean.length < 2) {
          toast(txt("Isi minimal 2 pilihan kata.", "Enter at least 2 options."));
          return;
        }
        const token = `{${clean.join("|")}}`;
        const ta = document.getElementById("postBodyInput");
        const pos = ta.selectionStart || ta.value.length;
        ta.value = ta.value.slice(0, pos) + token + ta.value.slice(pos);
        state.versions[state.activeVersionIdx] = ta.value;
        saveDraft();
        renderComposerMeta();
        closeModal();
      });

      const curText = state.versions[state.activeVersionIdx] || "";
      const permCount = window.RelaySpintax.countPermutations(curText);
      const permInfo = document.createElement("div");
      permInfo.className = "card";
      permInfo.innerHTML = `<strong>${escapeHtml(txt(`Kemungkinan kombinasi saat ini: ${permCount}`, `Current post combinations: ${permCount}`))}</strong>
        <p class="muted-text">${escapeHtml(txt("Contoh hasil", "Sample"))}: ${escapeHtml(window.RelaySpintax.expand(curText) || txt("(Kosong)", "(Empty post)"))}</p>`;

      body.append(addOptBtn, insertBtn, permInfo);
    });
  }

  function openTemplatesModal() {
    openModal(txt("Template Postingan", "Post Templates"), (body) => {
      const saveRow = document.createElement("div");
      saveRow.className = "inline-actions";
      const nameInp = document.createElement("input");
      nameInp.type = "text";
      nameInp.className = "input";
      nameInp.placeholder = txt("Nama template...", "Template name...");
      const saveBtn = document.createElement("button");
      saveBtn.type = "button";
      saveBtn.className = "btn-primary btn-sm";
      saveBtn.textContent = txt("Simpan Draft Ini", "Save Current");
      saveBtn.addEventListener("click", async () => {
        const text = state.versions[state.activeVersionIdx] || "";
        if (!text.trim()) {
          toast(txt("Tulis teks postingan dulu.", "Write post text first."));
          return;
        }
        state.templates.unshift({
          id: `tpl_${Date.now()}`,
          name: nameInp.value.trim() || text.slice(0, 32),
          versions: state.versions.slice(),
          comments: state.comments.slice(),
          savedAt: Date.now()
        });
        await chrome.storage.local.set({ relayTemplates: state.templates });
        toast(txt("Template tersimpan.", "Template saved."));
        openTemplatesModal();
      });
      saveRow.append(nameInp, saveBtn);
      body.appendChild(saveRow);

      if (!state.templates.length) {
        const p = document.createElement("p");
        p.className = "muted-text";
        p.textContent = txt("Belum ada template tersimpan.", "No templates saved yet.");
        body.appendChild(p);
        return;
      }

      for (const tpl of state.templates) {
        const item = document.createElement("div");
        item.className = "list-item";
        item.innerHTML = `<div><strong>${escapeHtml(tpl.name)}</strong><div class="muted-text">${escapeHtml((tpl.versions?.[0] || "").slice(0, 60))}</div></div>`;
        const btns = document.createElement("div");
        btns.className = "inline-actions";

        const loadBtn = document.createElement("button");
        loadBtn.type = "button";
        loadBtn.className = "btn-primary btn-sm";
        loadBtn.textContent = txt("Pakai", "Load");
        loadBtn.addEventListener("click", () => {
          state.versions = tpl.versions?.length ? tpl.versions.slice() : [""];
          state.activeVersionIdx = 0;
          state.comments = tpl.comments ? tpl.comments.slice() : [];
          saveDraft();
          renderComposer();
          closeModal();
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn-mini";
        delBtn.textContent = tr("deleteBtn");
        delBtn.addEventListener("click", async () => {
          state.templates = state.templates.filter((t) => t.id !== tpl.id);
          await chrome.storage.local.set({ relayTemplates: state.templates });
          openTemplatesModal();
        });

        btns.append(loadBtn, delBtn);
        item.appendChild(btns);
        body.appendChild(item);
      }
    });
  }

  function openImageSetsModal() {
    if (!requirePro(txt("Set Foto Acak", "Random Photo Sets"))) return;
    openModal(txt("Paket Foto Acak per Grup", "Image Sets (Randomize Photos per Group)"), (body) => {
      const toggleRow = document.createElement("label");
      toggleRow.className = "list-item";
      toggleRow.innerHTML = `<span>${escapeHtml(txt("Aktifkan acak paket foto", "Enable Image Sets mode"))}</span>`;
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = state.imageSetsEnabled;
      cb.addEventListener("change", () => {
        state.imageSetsEnabled = cb.checked;
        saveDraft();
        renderMediaList();
      });
      toggleRow.appendChild(cb);
      body.appendChild(toggleRow);

      const newSetBtn = document.createElement("button");
      newSetBtn.type = "button";
      newSetBtn.className = "btn-outline btn-sm";
      newSetBtn.textContent = txt("Simpan Foto Sekarang Jadi Paket", "Create Set from Current Media");
      newSetBtn.addEventListener("click", () => {
        if (!state.imageIds.length) {
          toast(txt("Tambahkan foto ke postingan dulu.", "Add photos to the post first."));
          return;
        }
        state.imageSets.push({
          id: `set_${Date.now()}`,
          name: txt(`Paket ${state.imageSets.length + 1}`, `Set ${state.imageSets.length + 1}`),
          imageIds: state.imageIds.slice()
        });
        state.imageSetsEnabled = true;
        saveDraft();
        renderMediaList();
        openImageSetsModal();
      });
      body.appendChild(newSetBtn);

      for (const s of state.imageSets) {
        const row = document.createElement("div");
        row.className = "list-item";
        row.innerHTML = `<span><strong>${escapeHtml(s.name)}</strong> (${s.imageIds.length} ${txt("foto", "photo(s)")})</span>`;
        const del = document.createElement("button");
        del.type = "button";
        del.className = "btn-mini";
        del.textContent = txt("Hapus", "Remove");
        del.addEventListener("click", () => {
          state.imageSets = state.imageSets.filter((x) => x.id !== s.id);
          saveDraft();
          renderMediaList();
          openImageSetsModal();
        });
        row.appendChild(del);
        body.appendChild(row);
      }
    });
  }

  function openCommentsModal() {
    if (!requirePro(txt("Komentar Pertama Otomatis", "Auto First Comment"))) return;
    openModal(txt("Komentar Pertama Otomatis", "First Comment & Comment Series"), (body) => {
      const renderList = () => {
        body.innerHTML = "";
        const info = document.createElement("p");
        info.className = "muted-text";
        info.textContent = txt(
          "Bisa isi hingga 3 komentar lanjutan. Isi 0 menit agar langsung berkomentar setelah posting.",
          "Up to 3 comments per post. Set 0 minutes to post right after publishing, or delay by minutes."
        );
        body.appendChild(info);

        state.comments.forEach((c, idx) => {
          const box = document.createElement("div");
          box.className = "card";
          box.innerHTML = `
            <div class="field">
              <label for="cmtTxt${idx}">${escapeHtml(txt(`Komentar ${idx + 1} (mendukung {variasi|kata})`, `Comment ${idx + 1} (supports {Spintax|variations})`))}</label>
              <textarea id="cmtTxt${idx}" class="input" rows="2">${escapeHtml(c.text)}</textarea>
            </div>
            <div class="field" style="margin-top:6px;">
              <label for="cmtDelay${idx}">${escapeHtml(txt("Jeda setelah posting (menit)", "Delay after post (minutes)"))}</label>
              <input id="cmtDelay${idx}" class="input" type="number" min="0" max="1440" value="${c.delayMinutes}" />
            </div>
          `;
          box.querySelector(`#cmtTxt${idx}`).addEventListener("input", (e) => {
            state.comments[idx].text = e.target.value;
            saveDraft();
            renderMediaList();
          });
          box.querySelector(`#cmtDelay${idx}`).addEventListener("input", (e) => {
            state.comments[idx].delayMinutes = Math.max(0, Number(e.target.value) || 0);
            saveDraft();
          });
          const rm = document.createElement("button");
          rm.type = "button";
          rm.className = "btn-mini";
          rm.style.marginTop = "6px";
          rm.textContent = txt("Hapus komentar", "Remove comment");
          rm.addEventListener("click", () => {
            state.comments.splice(idx, 1);
            saveDraft();
            renderMediaList();
            renderList();
          });
          box.appendChild(rm);
          body.appendChild(box);
        });

        if (state.comments.length < 3) {
          const addBtn = document.createElement("button");
          addBtn.type = "button";
          addBtn.className = "btn-primary btn-sm";
          addBtn.textContent = txt("+ Tambah Komentar", "Add Comment");
          addBtn.addEventListener("click", () => {
            state.comments.push({
              text: "",
              delayMinutes: state.comments.length === 0 ? 0 : state.comments.length * 15
            });
            saveDraft();
            renderMediaList();
            renderList();
          });
          body.appendChild(addBtn);
        }
      };
      renderList();
    });
  }

  function openProtectionModal() {
    openModal(txt("Pengaturan Kecepatan & Keamanan", "Speed & Safety Settings"), (body) => {
      const d = { ...state.delivery };
      body.innerHTML = `
        <div class="field">
          <label for="protMethod">${escapeHtml(txt("Cara Pengiriman", "Posting Method"))}</label>
          <select id="protMethod" class="select">
            <option value="fast" ${d.postingMethod === "fast" ? "selected" : ""}>${escapeHtml(txt("Latar Belakang (Lebih cepat & tanpa jendela terbuka)", "Fast Mode (Background Engine API)"))}</option>
            <option value="safe" ${d.postingMethod === "safe" ? "selected" : ""}>${escapeHtml(txt("Simulasi Manusia (Membuka jendela grup & mengetik langsung)", "Safe Mode (Human-paced Facebook window)"))}</option>
          </select>
        </div>
        <div class="field">
          <label for="protWait">${escapeHtml(txt("Jeda antar grup (menit)", "Wait between posts (minutes)"))}</label>
          <input id="protWait" class="input" type="number" min="0.5" max="60" step="0.5" value="${d.waitMinutes}" />
        </div>
        <div class="field">
          <label for="protRound">${escapeHtml(txt("Jumlah grup sebelum jeda", "Posts per round before wait"))}</label>
          <input id="protRound" class="input" type="number" min="1" max="10" value="${d.postsPerRound}" />
        </div>
        <div class="field">
          <label for="protPresence">${escapeHtml(txt("Simulasi Aktivitas Alami", "Natural Presence Level"))}</label>
          <select id="protPresence" class="select">
            <option value="0" ${d.humanLevel === 0 ? "selected" : ""}>0 - ${escapeHtml(txt("Mati", "Off"))}</option>
            <option value="1" ${d.humanLevel === 1 ? "selected" : ""}>1 - ${escapeHtml(txt("Cepat", "Fast"))}</option>
            <option value="2" ${d.humanLevel === 2 ? "selected" : ""}>2 - ${escapeHtml(txt("Seimbang (Disarankan)", "Balanced (Recommended)"))}</option>
            <option value="3" ${d.humanLevel === 3 ? "selected" : ""}>3 - ${escapeHtml(txt("Maksimal", "Maximum"))}</option>
          </select>
        </div>
        <label class="list-item"><span>${escapeHtml(txt("Acak durasi jeda agar tidak kaku", "Randomize wait length (anti-pattern jitter)"))}</span><input type="checkbox" id="protJitter" ${d.randomizeWait ? "checked" : ""} /></label>
        <label class="list-item"><span>${escapeHtml(txt("Acak urutan grup setiap kali kirim", "Randomize group order each run"))}</span><input type="checkbox" id="protOrder" ${d.randomizeOrder ? "checked" : ""} /></label>
        <label class="list-item"><span>${escapeHtml(txt("Perlindungan ekstra untuk kirim banyak grup", "Extra-safe daily volume scaling"))}</span><input type="checkbox" id="protExtra" ${d.extraSafePacing ? "checked" : ""} /></label>
      `;

      const saveBtn = document.createElement("button");
      saveBtn.type = "button";
      saveBtn.className = "btn-primary btn-sm";
      saveBtn.textContent = txt("Simpan Pengaturan", "Apply Protection Settings");
      saveBtn.addEventListener("click", async () => {
        state.delivery = {
          postingMethod: body.querySelector("#protMethod").value,
          waitMinutes: Math.max(0.5, Number(body.querySelector("#protWait").value) || 3.5),
          postsPerRound: Math.max(1, Number(body.querySelector("#protRound").value) || 1),
          humanLevel: Number(body.querySelector("#protPresence").value),
          randomizeWait: body.querySelector("#protJitter").checked,
          randomizeOrder: body.querySelector("#protOrder").checked,
          extraSafePacing: body.querySelector("#protExtra").checked
        };
        await chrome.storage.local.set({ relayDelivery: state.delivery });
        renderProtectionStrip();
        closeModal();
        toast(txt("Pengaturan kecepatan disimpan.", "Protection settings saved."));
      });
      body.appendChild(saveBtn);
    });
  }

  function openScheduleModal(existingItem = null, fromStandalone = false) {
    const isEdit = Boolean(existingItem && existingItem.id);
    const isClone = Boolean(existingItem && !existingItem.id);
    if (!fromStandalone && !existingItem && !validateBeforePublish()) return;

    const modalTitle = isEdit
      ? txt("Edit Jadwal Postingan", "Edit Scheduled Post")
      : fromStandalone
        ? txt("Tambah Jadwal Postingan Baru", "Add New Scheduled Post")
        : txt("Jadwalkan Postingan", "Schedule Post");

    openModal(modalTitle, (body) => {
      const limits = getPlanLimits();
      const defaultWhen = new Date(Date.now() + 3600 * 1000);
      const initSched = existingItem?.schedule || {
        frequency: "daily",
        date: formatLocalDateInput(defaultWhen),
        time: formatLocalTimeInput(defaultWhen),
        daysOfWeek: [defaultWhen.getDay()],
        daysOfMonth: [Math.min(28, defaultWhen.getDate())]
      };

      const initText = existingItem
        ? ((existingItem.post?.versions && existingItem.post.versions[0]) || existingItem.post?.text || "")
        : (fromStandalone ? "" : (state.versions[state.activeVersionIdx] || ""));
      let schedMediaIds = existingItem
        ? (Array.isArray(existingItem.post?.imageIds) ? existingItem.post.imageIds.slice() : [])
        : (fromStandalone ? [] : state.imageIds.slice());
      const initDelivery = {
        ...DEFAULT_DELIVERY,
        ...(existingItem?.delivery || state.delivery || {})
      };

      // Build group source options: Saved Collections + Current Composer Selection + Existing Item's Groups
      const groupOptions = [];
      if (existingItem && Array.isArray(existingItem.groups) && existingItem.groups.length) {
        groupOptions.push({
          key: "__existing__",
          label: existingItem.groupListName
            ? `${existingItem.groupListName} (${existingItem.groups.length} ${txt("grup", "groups")})`
            : txt(`Grup jadwal ini (${existingItem.groups.length} grup)`, `Current schedule groups (${existingItem.groups.length})`),
          name: existingItem.groupListName || "",
          groups: existingItem.groups.slice()
        });
      }
      if (state.selectedGroups.length) {
        groupOptions.push({
          key: "__selected__",
          label: txt(`Grup terpilih di Composer (${state.selectedGroups.length} grup)`, `Currently selected in Composer (${state.selectedGroups.length})`),
          name: "",
          groups: state.selectedGroups.slice()
        });
      }
      for (const list of state.groupLists) {
        if (!Array.isArray(list.groups) || !list.groups.length) continue;
        groupOptions.push({
          key: `list:${list.id}`,
          label: `${list.name} (${list.groups.length} ${txt("grup", "groups")})`,
          name: list.name,
          groups: list.groups.slice()
        });
      }

      const initGroupKey = existingItem
        ? "__existing__"
        : (!fromStandalone && state.selectedGroups.length)
          ? "__selected__"
          : (groupOptions[0]?.key || "");

      body.innerHTML = `
        <div class="field">
          <label for="schedLabel">${escapeHtml(txt("Nama Jadwal (Opsional)", "Schedule Label (Optional)"))}</label>
          <input id="schedLabel" class="input" type="text" value="${escapeHtml(existingItem?.label || "")}" placeholder="${escapeHtml(txt("Contoh: Promo Pagi - Produk A", "e.g. Morning Promo - Product A"))}" />
        </div>
        <div class="field">
          <label for="schedGroupSource">${escapeHtml(txt("Kelompok / Daftar Grup Tujuan", "Target Group List"))}</label>
          <select id="schedGroupSource" class="select">
            ${groupOptions.length
              ? groupOptions.map((o) => `<option value="${escapeHtml(o.key)}" ${o.key === initGroupKey ? "selected" : ""}>${escapeHtml(o.label)}</option>`).join("")
              : `<option value="">${escapeHtml(txt("Belum ada kelompok grup (buat dulu di Langkah 1)", "No group lists yet (add in Step 1)")) }</option>`}
          </select>
        </div>
        <div class="field">
          <label for="schedPostText">${escapeHtml(txt("Teks Postingan (mendukung Spintax {A|B})", "Post Text (supports Spintax {A|B})")) }</label>
          <textarea id="schedPostText" class="input" rows="4" placeholder="${escapeHtml(txt("Tulis teks khusus untuk jadwal ini...", "Write text specific to this schedule..."))}">${escapeHtml(initText)}</textarea>
        </div>
        <div class="field">
          <label for="schedMediaInput">${escapeHtml(txt("Aset Gambar / Video Khusus Jadwal Ini", "Media Assets for This Schedule"))}</label>
          <input id="schedMediaInput" type="file" accept="image/*,video/*" multiple />
          <p class="helper-note">${escapeHtml(txt(
            `Maksimal ${limits.maxMediaPerPost} file. Aset tersimpan terpisah dan tidak ikut terhapus saat Anda mengubah draft utama.`,
            `Up to ${limits.maxMediaPerPost} file(s). Stored independently from the main composer draft.`
          ))}</p>
          <div id="schedMediaPreview" class="stack-list" style="margin-top:6px;"></div>
        </div>
        <div class="field">
          <label for="schedFreq">${escapeHtml(txt("Frekuensi Pengulangan", "Repeat Frequency"))}</label>
          <select id="schedFreq" class="select">
            <option value="daily" ${initSched.frequency === "daily" ? "selected" : ""}>${escapeHtml(txt("Setiap hari (Otomatis tiap hari)", "Daily (Runs automatically every day)")) }</option>
            <option value="once" ${initSched.frequency === "once" ? "selected" : ""}>${escapeHtml(txt("Sekali saja", "Once"))}</option>
            <option value="weekly" ${initSched.frequency === "weekly" ? "selected" : ""}>${escapeHtml(txt("Mingguan", "Weekly"))}</option>
            <option value="monthly" ${initSched.frequency === "monthly" ? "selected" : ""}>${escapeHtml(txt("Bulanan", "Monthly"))}</option>
          </select>
        </div>
        <div class="field" id="schedDateWrap" ${initSched.frequency !== "once" ? "hidden" : ""}>
          <label for="schedDate">${escapeHtml(txt("Tanggal", "Date"))}</label>
          <input id="schedDate" class="input" type="date" value="${escapeHtml(initSched.date || formatLocalDateInput(defaultWhen))}" />
        </div>
        <div class="field" id="schedWeekWrap" ${initSched.frequency !== "weekly" ? "hidden" : ""}>
          <label>${escapeHtml(txt("Pilih hari", "Days of week"))}</label>
          <div class="inline-actions" id="weekDaysRow"></div>
        </div>
        <div class="field" id="schedMonthWrap" ${initSched.frequency !== "monthly" ? "hidden" : ""}>
          <label for="schedMonthDays">${escapeHtml(txt("Tanggal tiap bulan (1-28)", "Day of month (1-28)"))}</label>
          <input id="schedMonthDays" class="input" type="number" min="1" max="28" value="${escapeHtml(String((initSched.daysOfMonth && initSched.daysOfMonth[0]) || Math.min(28, defaultWhen.getDate())))}" />
        </div>
        <div class="field">
          <label for="schedTime">${escapeHtml(txt("Jam Mulai (waktu lokal)", "Start Time (local)"))}</label>
          <input id="schedTime" class="input" type="time" value="${escapeHtml(initSched.time || formatLocalTimeInput(defaultWhen))}" />
          <div class="inline-actions" id="quickTimeRow" style="margin-top:6px;flex-wrap:wrap;"></div>
        </div>
        <div class="field">
          <label for="schedMethod">${escapeHtml(txt("Cara Pengiriman Jadwal Ini", "Posting Method for This Schedule"))}</label>
          <select id="schedMethod" class="select">
            <option value="fast" ${initDelivery.postingMethod !== "safe" ? "selected" : ""}>${escapeHtml(txt("Latar Belakang (Lebih cepat & tanpa jendela terbuka)", "Fast Mode (Background Engine API)"))}</option>
            <option value="safe" ${initDelivery.postingMethod === "safe" ? "selected" : ""}>${escapeHtml(txt("Simulasi Manusia (Membuka jendela grup & mengetik langsung)", "Safe Mode (Human-paced Facebook window)"))}</option>
          </select>
        </div>
        <div class="field">
          <label for="schedWait">${escapeHtml(txt("Jeda antar grup (menit)", "Wait between groups (minutes)"))}</label>
          <input id="schedWait" class="input" type="number" min="0.5" max="120" step="0.5" value="${escapeHtml(String(initDelivery.waitMinutes))}" />
        </div>
        <label class="list-item"><span>${escapeHtml(txt("Acak durasi jeda agar alami", "Randomize wait duration"))}</span><input type="checkbox" id="schedJitter" ${initDelivery.randomizeWait !== false ? "checked" : ""} /></label>
        <label class="list-item"><span>${escapeHtml(txt("Acak urutan grup setiap kali jalan", "Randomize group order each run"))}</span><input type="checkbox" id="schedOrder" ${initDelivery.randomizeOrder ? "checked" : ""} /></label>
        <p class="muted-text">${escapeHtml(txt(
          "Jadwal berjalan otomatis setiap hari sesuai jam yang diatur selama Chrome terbuka. Jika terlewat saat laptop mati, jadwal harian tetap otomatis aktif untuk besok.",
          "Recurring schedules fire automatically while Chrome is open. If missed while asleep, daily/weekly schedules automatically stay armed for the next occurrence."
        ))}</p>
      `;

      const mediaPreviewEl = body.querySelector("#schedMediaPreview");
      const mediaFileInput = body.querySelector("#schedMediaInput");

      async function renderSchedMediaPreview() {
        mediaPreviewEl.innerHTML = "";
        if (!schedMediaIds.length) return;
        for (let idx = 0; idx < schedMediaIds.length; idx++) {
          const mid = schedMediaIds[idx];
          const rec = await window.RelayMediaDB.getMediaRecord(mid).catch(() => null);
          const row = document.createElement("div");
          row.className = "list-item";
          const left = document.createElement("div");
          left.style.display = "flex";
          left.style.alignItems = "center";
          left.style.gap = "8px";

          if (rec && rec.blob && String(rec.type || rec.blob.type || "").startsWith("image/")) {
            const img = document.createElement("img");
            img.src = await window.RelayMediaDB.blobToDataUrl(rec.blob);
            img.alt = rec.name || "media";
            img.style.width = "36px";
            img.style.height = "36px";
            img.style.objectFit = "cover";
            img.style.borderRadius = "6px";
            left.appendChild(img);
          }
          const nameSpan = document.createElement("span");
          nameSpan.style.fontSize = "12px";
          nameSpan.textContent = rec ? rec.name : txt("(Media tidak ditemukan)", "(Missing media)");
          left.appendChild(nameSpan);

          const rm = document.createElement("button");
          rm.type = "button";
          rm.className = "btn-mini";
          rm.textContent = txt("Hapus", "Remove");
          rm.addEventListener("click", () => {
            schedMediaIds.splice(idx, 1);
            renderSchedMediaPreview();
          });

          row.append(left, rm);
          mediaPreviewEl.appendChild(row);
        }
      }
      renderSchedMediaPreview();

      mediaFileInput.addEventListener("change", async (e) => {
        const files = Array.from(e.target.files || []);
        if (!files.length) return;
        for (const file of files) {
          if (schedMediaIds.length >= limits.maxMediaPerPost) {
            toast(txt(
              `Batas maksimal ${limits.maxMediaPerPost} media per postingan tercapai.`,
              `Maximum of ${limits.maxMediaPerPost} media file(s) per post reached.`
            ));
            break;
          }
          if (file.size > 100 * 1024 * 1024) {
            toast(txt(`"${file.name}" melebihi batas 100 MB.`, `"${file.name}" exceeds 100 MB limit.`));
            continue;
          }
          const key = `sched_${file.name}_${file.size}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          await window.RelayMediaDB.saveMediaBlob(key, file, { name: file.name, type: file.type, size: file.size });
          schedMediaIds.push(key);
        }
        mediaFileInput.value = "";
        renderSchedMediaPreview();
      });

      const quickTimeRow = body.querySelector("#quickTimeRow");
      const timeSlots = [
        { label: txt("Pagi 08:00", "Morning 08:00"), val: "08:00" },
        { label: txt("Siang 12:15", "Noon 12:15"), val: "12:15" },
        { label: txt("Sore 16:00", "Afternoon 16:00"), val: "16:00" },
        { label: txt("Malam 19:30", "Evening 19:30"), val: "19:30" }
      ];
      const timeInput = body.querySelector("#schedTime");
      for (const slot of timeSlots) {
        const sb = document.createElement("button");
        sb.type = "button";
        sb.className = "ver-pill" + (timeInput.value === slot.val ? " is-active" : "");
        sb.dataset.quickTime = slot.val;
        sb.textContent = slot.label;
        sb.addEventListener("click", () => {
          timeInput.value = slot.val;
          quickTimeRow.querySelectorAll(".ver-pill").forEach((x) => x.classList.remove("is-active"));
          sb.classList.add("is-active");
        });
        quickTimeRow.appendChild(sb);
      }

      const weekRow = body.querySelector("#weekDaysRow");
      const dayLabels = isId() ? ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"] : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
      const activeDays = Array.isArray(initSched.daysOfWeek) && initSched.daysOfWeek.length
        ? initSched.daysOfWeek
        : [defaultWhen.getDay()];
      dayLabels.forEach((lbl, idx) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "ver-pill" + (activeDays.includes(idx) ? " is-active" : "");
        b.dataset.day = String(idx);
        b.textContent = lbl;
        b.addEventListener("click", () => b.classList.toggle("is-active"));
        weekRow.appendChild(b);
      });

      const freqSel = body.querySelector("#schedFreq");
      freqSel.addEventListener("change", () => {
        const f = freqSel.value;
        body.querySelector("#schedDateWrap").hidden = f !== "once";
        body.querySelector("#schedWeekWrap").hidden = f !== "weekly";
        body.querySelector("#schedMonthWrap").hidden = f !== "monthly";
      });

      const saveBtn = document.createElement("button");
      saveBtn.type = "button";
      saveBtn.className = "btn-primary btn-sm";
      saveBtn.textContent = isEdit ? txt("Simpan Perubahan", "Save Changes") : txt("Simpan Jadwal", "Save Schedule");
      saveBtn.addEventListener("click", async () => {
        const chosenSourceKey = body.querySelector("#schedGroupSource").value;
        const chosenSource = groupOptions.find((o) => o.key === chosenSourceKey);
        if (!chosenSource || !chosenSource.groups.length) {
          toast(txt("Pilih kelompok grup tujuan terlebih dahulu.", "Select a target group list first."));
          return;
        }
        if (chosenSource.groups.length > limits.maxGroupsPerCampaign) {
          toast(txt(
            `Paket Gratis maksimal ${limits.maxGroupsPerCampaign} grup. Upgrade ke PRO untuk tanpa batas grup.`,
            `Free plan supports up to ${limits.maxGroupsPerCampaign} groups. Upgrade to PRO for unlimited groups.`
          ));
          return;
        }

        const postText = body.querySelector("#schedPostText").value.trim();
        if (!postText && !schedMediaIds.length) {
          toast(txt("Isi teks postingan atau tambahkan minimal 1 gambar.", "Enter post text or attach at least 1 media file."));
          return;
        }

        const freq = freqSel.value;
        const selectedDays = Array.from(weekRow.querySelectorAll(".is-active")).map((b) => Number(b.dataset.day));
        if (freq === "weekly" && !selectedDays.length) {
          toast(txt("Pilih minimal 1 hari untuk jadwal mingguan.", "Select at least 1 day for a weekly schedule."));
          return;
        }

        const schedule = {
          frequency: freq,
          date: body.querySelector("#schedDate").value,
          time: body.querySelector("#schedTime").value,
          daysOfWeek: selectedDays,
          daysOfMonth: [Math.max(1, Math.min(28, Number(body.querySelector("#schedMonthDays").value) || 1))]
        };

        const basePost = (!fromStandalone && !existingItem)
          ? buildPostPayload()
          : (existingItem?.post ? { ...existingItem.post } : {
              background: BG_PRESETS[0],
              imageSetsEnabled: false,
              imageSets: [],
              comments: [],
              shareUrl: null
            });

        const postPayload = {
          ...basePost,
          text: postText,
          versions: (!fromStandalone && !existingItem && state.versions.length >= 2)
            ? state.versions.slice()
            : [postText],
          imageIds: schedMediaIds.slice()
        };

        const parsedWait = Number(body.querySelector("#schedWait").value);
        const schedDelivery = {
          ...initDelivery,
          postingMethod: body.querySelector("#schedMethod").value === "safe" ? "safe" : "fast",
          waitMinutes: Number.isFinite(parsedWait) && parsedWait >= 0.5 ? Math.min(120, parsedWait) : (Number(initDelivery.waitMinutes) || 3.5),
          randomizeWait: Boolean(body.querySelector("#schedJitter").checked),
          randomizeOrder: Boolean(body.querySelector("#schedOrder").checked)
        };

        const res = await chrome.runtime.sendMessage({
          action: "schedulePost",
          id: isEdit ? existingItem.id : undefined,
          label: body.querySelector("#schedLabel").value.trim(),
          groupListName: chosenSource.name || "",
          post: postPayload,
          groups: chosenSource.groups,
          delivery: schedDelivery,
          schedule
        });
        if (!res || !res.ok) {
          toast(res?.error || txt("Gagal menjadwalkan postingan.", "Could not schedule post."));
          return;
        }
        const { scheduledPosts = [] } = await chrome.storage.local.get("scheduledPosts");
        state.scheduledPosts = scheduledPosts;
        renderQueueBadge();
        renderQueueTab();
        closeModal();
        switchTab("scheduled");
        toast(isEdit
          ? txt("Jadwal berhasil diperbarui.", "Schedule updated.")
          : isClone
            ? txt("Jadwal baru hasil duplikat tersimpan.", "Duplicated schedule saved.")
            : txt("Postingan dijadwalkan.", "Post scheduled."));
      });
      body.appendChild(saveBtn);
    });
  }

  function detectCsvDelimiter(rawText) {
    const firstLine = String(rawText || "").split(/\r?\n/)[0] || "";
    let commas = 0;
    let semis = 0;
    let inQ = false;
    for (let i = 0; i < firstLine.length; i++) {
      const ch = firstLine[i];
      if (ch === '"') inQ = !inQ;
      else if (!inQ && ch === ",") commas++;
      else if (!inQ && ch === ";") semis++;
    }
    return semis > commas ? ";" : ",";
  }

  function parseCsvTable(rawText) {
    const clean = String(rawText || "").replace(/^\uFEFF/, "");
    if (!clean.trim()) return [];
    const delim = detectCsvDelimiter(clean);
    const rows = [];
    let row = [];
    let cur = "";
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      if (ch === '"') {
        if (inQuotes && clean[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delim && !inQuotes) {
        row.push(cur.trim());
        cur = "";
      } else if ((ch === "\n" || ch === "\r") && !inQuotes) {
        if (ch === "\r" && clean[i + 1] === "\n") i++;
        row.push(cur.trim());
        cur = "";
        if (row.some((c) => c.length > 0)) rows.push(row);
        row = [];
      } else {
        cur += ch;
      }
    }
    row.push(cur.trim());
    if (row.some((c) => c.length > 0)) rows.push(row);
    return rows;
  }

  function extractBlueHeartProduct(caption) {
    const lines = String(caption || "").split(/\r?\n/);
    for (const rawLine of lines) {
      const m = rawLine.trim().match(/^💙\s*(.+)$/);
      if (m && m[1]) return m[1].trim();
    }
    return "";
  }

  function normalizeFuzzyKey(str) {
    return String(str || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  }

  function mapBulkCsvRows(rawText) {
    const rows = parseCsvTable(rawText);
    if (!rows.length) return [];

    const firstNorm = rows[0].map((c) => c.toLowerCase().replace(/[\s_-]+/g, ""));
    const knownHeaders = new Set([
      "caption", "captionfinal", "finalcaption", "teks", "tekspostingan", "posttext", "pesan", "isi",
      "foto", "gambar", "photo", "photos", "media", "image", "images",
      "komentar", "comment", "tanggal", "date", "jam", "time",
      "frekuensi", "frequency", "label", "judul", "nama", "linkgrup", "grup", "groupurls", "no"
    ]);
    const hasHeader = firstNorm.some((h) => knownHeaders.has(h));
    const dataRows = hasHeader ? rows.slice(1) : rows;

    const findCol = (aliases) => (hasHeader ? firstNorm.findIndex((h) => aliases.includes(h)) : -1);
    const colMap = hasHeader
      ? {
          caption: findCol(["caption", "captionfinal", "finalcaption", "tekspostingan", "teks", "posttext", "pesan", "isi"]),
          foto: findCol(["foto", "gambar", "photo", "photos", "media", "image", "images"]),
          komentar: findCol(["komentar", "comment"]),
          tanggal: findCol(["tanggal", "date"]),
          jam: findCol(["jam", "time"]),
          frekuensi: findCol(["frekuensi", "frequency"]),
          label: findCol(["label", "judul", "nama"]),
          grup: findCol(["linkgrup", "grup", "groupurls"])
        }
      : {
          // Legacy positional fallback: tanggal, jam, frekuensi, teks_postingan, link_grup
          tanggal: 0,
          jam: 1,
          frekuensi: 2,
          caption: 3,
          grup: 4,
          foto: -1,
          komentar: -1,
          label: -1
        };

    const getCell = (r, idx) => (idx >= 0 && idx < r.length ? String(r[idx] || "").trim() : "");

    return dataRows.map((r, idx) => {
      const caption = getCell(r, colMap.caption);
      const fotoRaw = getCell(r, colMap.foto);
      const autoProduct = extractBlueHeartProduct(caption);
      const photoNames = fotoRaw
        ? fotoRaw.split(/[|;]+/).map((s) => s.trim()).filter(Boolean)
        : (autoProduct ? [autoProduct] : []);
      const productKey = normalizeFuzzyKey(photoNames[0] || autoProduct || caption.slice(0, 60));
      return {
        rowNum: idx + (hasHeader ? 2 : 1),
        caption,
        photoNames,
        autoPhotoDetected: !fotoRaw && Boolean(autoProduct),
        productKey,
        comment: getCell(r, colMap.komentar),
        date: getCell(r, colMap.tanggal),
        time: getCell(r, colMap.jam),
        frequency: getCell(r, colMap.frekuensi).toLowerCase(),
        label: getCell(r, colMap.label) || autoProduct.slice(0, 40),
        groupsRaw: getCell(r, colMap.grup)
      };
    });
  }

  function buildIntervalTimeSlots(startHHMM, endHHMM, intervalMins) {
    const parseMin = (str, fallback) => {
      const m = String(str || "").trim().match(/^(\d{1,2}):(\d{2})$/);
      if (!m) return fallback;
      return Math.max(0, Math.min(23 * 60 + 59, Number(m[1]) * 60 + Number(m[2])));
    };
    const startM = parseMin(startHHMM, 8 * 60);
    const endM = Math.max(startM, parseMin(endHHMM, 21 * 60));
    const step = Math.max(5, Math.min(360, Number(intervalMins) || 30));
    const slots = [];
    for (let t = startM; t <= endM; t += step) {
      const hh = String(Math.floor(t / 60)).padStart(2, "0");
      const mm = String(t % 60).padStart(2, "0");
      slots.push(`${hh}:${mm}`);
      if (slots.length >= 120) break;
    }
    return slots.length ? slots : ["08:00"];
  }

  // Round-robin rolling distribution: assigns each CSV row to 1 target group,
  // choosing from the product with the most remaining unused rows not yet seen by that group
  // so each group receives up to maxPerGroup unique captions & distinct products.
  function planRollingDistribution(entries, groups, maxPerGroup) {
    if (!Array.isArray(entries) || !entries.length || !Array.isArray(groups) || !groups.length) return [];
    const cap = Number(maxPerGroup) > 0 ? Math.floor(Number(maxPerGroup)) : Infinity;
    const buckets = [];
    const bucketByKey = new Map();
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      const key = entry.productKey || `__row_${i}`;
      let b = bucketByKey.get(key);
      if (!b) {
        b = { key, items: [], head: 0 };
        bucketByKey.set(key, b);
        buckets.push(b);
      }
      b.items.push(entry);
    }

    const groupCounts = groups.map(() => 0);
    const groupSeenProducts = groups.map(() => new Set());
    const planned = [];
    const maxTotal = Number.isFinite(cap) ? Math.min(entries.length, groups.length * cap) : entries.length;

    let guard = 0;
    while (planned.length < maxTotal && guard < maxTotal + groups.length + 5) {
      let progressed = false;
      for (let gIdx = 0; gIdx < groups.length && planned.length < maxTotal; gIdx++) {
        if (groupCounts[gIdx] >= cap) continue;
        const seen = groupSeenProducts[gIdx];
        let bestUnseen = null;
        let bestUnseenRem = 0;
        let bestAny = null;
        let bestAnyRem = 0;
        for (let bIdx = 0; bIdx < buckets.length; bIdx++) {
          const b = buckets[bIdx];
          const rem = b.items.length - b.head;
          if (rem <= 0) continue;
          if (!seen.has(b.key) && rem > bestUnseenRem) {
            bestUnseen = b;
            bestUnseenRem = rem;
          }
          if (rem > bestAnyRem) {
            bestAny = b;
            bestAnyRem = rem;
          }
        }
        const chosenBucket = bestUnseen || bestAny;
        if (!chosenBucket) break;
        const entry = chosenBucket.items[chosenBucket.head++];
        groupCounts[gIdx]++;
        seen.add(chosenBucket.key);
        planned.push({
          entry,
          group: groups[gIdx],
          groupIndex: gIdx,
          postNumInGroup: groupCounts[gIdx]
        });
        progressed = true;
      }
      if (!progressed) break;
      guard++;
    }
    return planned;
  }

  function parseDailyTimeSlots(rawSlots) {
    const parts = String(rawSlots || "")
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter((s) => /^\d{1,2}:\d{2}$/.test(s))
      .map((s) => {
        const [h, m] = s.split(":").map(Number);
        if (h < 0 || h > 23 || m < 0 || m > 59) return null;
        return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
      })
      .filter(Boolean);
    return parts.length ? Array.from(new Set(parts)).sort() : ["08:00", "12:00", "16:00", "20:00"];
  }

  function buildAutoSlotDateTime(startDateStr, slots, slotIndex) {
    const [sy, sm, sd] = String(startDateStr || "").split("-").map(Number);
    const baseDate = (sy && sm && sd) ? new Date(sy, sm - 1, sd, 0, 0, 0, 0) : new Date(Date.now() + 24 * 3600 * 1000);
    const dayOffset = Math.floor(slotIndex / slots.length);
    const timeStr = slots[slotIndex % slots.length];
    const target = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + dayOffset, 0, 0, 0, 0);
    return {
      date: formatLocalDateInput(target),
      time: timeStr
    };
  }

  function openBulkScheduleCsvModal() {
    if (!requirePro(txt("Impor Massal Jadwal CSV", "Bulk Schedule CSV Import"))) return;
    // Chrome automatically closes toolbar popups when an OS file/folder dialog opens;
    // launch the Bulk Importer in a dedicated full Chrome tab so folder picking never closes it.
    const curParams = new URLSearchParams(location.search);
    if (curParams.get("view") !== "tab") {
      chrome.tabs.create({
        url: chrome.runtime.getURL("popup/index.html?view=tab&open=bulk-csv")
      });
      return;
    }
    openModal(txt("Impor Jadwal Massal (CSV + Folder Foto)", "Bulk Schedule Import (CSV + Photo Folder)"), (body) => {
      const limits = getPlanLimits();
      const nextDay = formatLocalDateInput(new Date(Date.now() + 24 * 3600 * 1000));
      const initDelivery = { ...DEFAULT_DELIVERY, ...(state.delivery || {}) };

      // Group source options (Saved Collections + Current Composer Selection)
      const groupOptions = [];
      for (const list of state.groupLists) {
        if (!Array.isArray(list.groups) || !list.groups.length) continue;
        groupOptions.push({
          key: `list:${list.id}`,
          label: `${list.name} (${list.groups.length} ${txt("grup", "groups")})`,
          name: list.name,
          groups: list.groups.slice()
        });
      }
      if (state.selectedGroups.length) {
        groupOptions.push({
          key: "__selected__",
          label: txt(`Grup terpilih di Composer (${state.selectedGroups.length} grup)`, `Currently selected in Composer (${state.selectedGroups.length})`),
          name: "",
          groups: state.selectedGroups.slice()
        });
      }

      const fileMapByRelPath = new Map();
      const folderFilesMap = new Map();
      const folderFuzzyMap = new Map(); // alphanumeric-only folder key -> File[]
      const folderDisplayMap = new Map(); // lowercase leaf/path -> { label, files: File[] }
      const looseFilesList = [];
      const fileMapByName = new Map();
      const fileMapByStem = new Map();
      let totalLoadedFiles = 0;
      let loadedListLimit = 80;
      let parsedEntries = [];

      const naturalCompare = (a, b) => String(a || "").localeCompare(String(b || ""), undefined, { numeric: true, sensitivity: "base" });

      const matchPhotoFiles = (entryRaw) => {
        const norm = String(entryRaw || "").trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").toLowerCase();
        if (!norm) return [];
        // 1. Exact relative path match (e.g. "Produk-A/1.jpg" or "Induk/Produk-A/1.jpg")
        if (fileMapByRelPath.has(norm)) return [fileMapByRelPath.get(norm)];
        // 2. Subfolder match (e.g. "Produk-A", "Kategori/Produk-A", or full path "/home/.../Produk-A" -> attaches ALL photos in that folder!)
        if (folderFilesMap.has(norm)) {
          return folderFilesMap.get(norm).slice().sort((a, b) => naturalCompare(a.name, b.name));
        }
        const leaf = norm.replace(/^.*\//, "");
        if (folderFilesMap.has(leaf)) {
          return folderFilesMap.get(leaf).slice().sort((a, b) => naturalCompare(a.name, b.name));
        }
        // 3. Fuzzy alphanumeric folder match (handles minor spacing/dash/underscore diffs from 💙 product lines)
        const fuzzy = normalizeFuzzyKey(leaf);
        if (fuzzy && folderFuzzyMap.has(fuzzy)) {
          return folderFuzzyMap.get(fuzzy).slice().sort((a, b) => naturalCompare(a.name, b.name));
        }
        // 3b. Prefix fuzzy match (e.g. caption "EVERCOIN 9PRO S" -> folder "EVERCOIN 9PRO S Muslim Smartwatch ... _ Shopee Indonesia")
        // Rejects immediate trailing digits so "Model" won't accidentally hijack "Model 2" / "Model 3".
        if (fuzzy.length >= 8) {
          let bestPrefixFiles = null;
          let bestPrefixLen = Infinity;
          let bestReverseFiles = null;
          let bestReverseLen = 0;
          for (const [fk, fList] of folderFuzzyMap.entries()) {
            if (fk.startsWith(fuzzy) && !/^\d/.test(fk.slice(fuzzy.length))) {
              if (fk.length < bestPrefixLen) {
                bestPrefixLen = fk.length;
                bestPrefixFiles = fList;
              }
            } else if (fk.length >= 10 && fuzzy.startsWith(fk) && !/^\d/.test(fuzzy.slice(fk.length))) {
              if (fk.length > bestReverseLen) {
                bestReverseLen = fk.length;
                bestReverseFiles = fList;
              }
            }
          }
          const prefixHit = bestPrefixFiles || bestReverseFiles;
          if (prefixHit) {
            return prefixHit.slice().sort((a, b) => naturalCompare(a.name, b.name));
          }
        }
        // 4. Fallback plain filename / stem match (e.g. "foto1.jpg" or "foto1")
        if (fileMapByName.has(leaf)) return [fileMapByName.get(leaf)];
        const stem = leaf.replace(/\.[^.]+$/, "");
        if (fileMapByStem.has(stem)) return [fileMapByStem.get(stem)];
        return [];
      };

      const intro = document.createElement("p");
      intro.className = "helper-note";
      intro.textContent = txt(
        "Siapkan 1 file CSV (kolom: caption, foto, komentar, tanggal, jam) lalu pilih folder induk foto. Jika tiap produk beda folder, di kolom foto cukup tulis nama foldernya (misal: Produk-A) atau path (Produk-A/1.jpg). Tanggal/jam kosong otomatis dibagi sesuai slot harian.",
        "Prepare 1 CSV (columns: caption, foto, komentar, tanggal, jam) and pick the parent photo folder. If photos are in separate subfolders, write the subfolder name (e.g. Product-A) or relative path (Product-A/1.jpg). Blank date/time rows auto-spread across daily slots."
      );
      body.appendChild(intro);

      // Step 1: CSV file + Excel/CSV Template download
      const csvRow = document.createElement("div");
      csvRow.className = "field";
      csvRow.innerHTML = `
        <label for="schedCsvFile">${escapeHtml(txt("1. File CSV Jadwal (hasil Save As CSV dari Excel / Calc)", "1. Schedule CSV File (Save As CSV from Excel / Calc)"))}</label>
        <div class="inline-actions" style="flex-wrap:wrap;">
          <input id="schedCsvFile" type="file" accept=".csv,.txt" style="flex:1;min-width:180px;" />
          <button type="button" class="btn-outline btn-sm" id="downloadSchedXlsxBtn">${escapeHtml(txt("Unduh Template Excel (.xlsx)", "Download Excel (.xlsx)"))}</button>
          <button type="button" class="btn-outline btn-sm" id="downloadSchedCsvBtn">${escapeHtml(txt("Template CSV", "CSV Template"))}</button>
        </div>
      `;
      body.appendChild(csvRow);

      // Step 2: Photo folder or multi-photo picker (supports nested subfolders & adding multiple folders)
      const photoRow = document.createElement("div");
      photoRow.className = "field";
      photoRow.innerHTML = `
        <label>${escapeHtml(txt("2. Folder Induk / Subfolder Foto (bisa klik berulang untuk tambah folder lain)", "2. Parent / Subfolder Photos (click again to add more folders)"))}</label>
        <div class="inline-actions" style="flex-wrap:wrap;">
          <button type="button" class="btn-outline btn-sm" id="pickPhotoFolderBtn">${escapeHtml(txt("Pilih Folder Foto", "Pick Photo Folder"))}</button>
          <button type="button" class="btn-outline btn-sm" id="pickMultiPhotoBtn">${escapeHtml(txt("Pilih Banyak Foto", "Pick Multiple Photos"))}</button>
          <button type="button" class="btn-mini" id="clearLoadedPhotosBtn" hidden>${escapeHtml(txt("Reset Foto", "Clear Photos"))}</button>
          <input id="bulkPhotoFolderInput" type="file" webkitdirectory directory multiple hidden />
          <input id="bulkPhotoFilesInput" type="file" accept="image/*" multiple hidden />
        </div>
        <p class="helper-note" id="bulkPhotoSummary">${escapeHtml(txt("Belum ada foto dipilih.", "No photos loaded yet."))}</p>
        <div id="bulkLoadedPanel" class="card" style="padding:8px 10px;margin-top:6px;" hidden>
          <div class="card-row" style="margin-bottom:6px;gap:8px;">
            <strong style="font-size:12px;" id="bulkLoadedHeading">${escapeHtml(txt("Folder & Foto Terbaca", "Loaded Folders & Photos"))}</strong>
            <button type="button" class="btn-mini" id="copyFolderNamesBtn">${escapeHtml(txt("Salin Nama Folder", "Copy Folder Names"))}</button>
          </div>
          <div id="bulkLoadedList" style="max-height:150px;overflow-y:auto;display:flex;flex-direction:column;gap:4px;font-size:11.5px;"></div>
        </div>
      `;
      body.appendChild(photoRow);

      // Live CSV + Photo Match preview box
      const previewEl = document.createElement("div");
      previewEl.className = "card";
      previewEl.style.padding = "8px 10px";
      previewEl.style.marginBottom = "8px";
      previewEl.hidden = true;
      body.appendChild(previewEl);

      // Optional manual CSV paste area (collapsed/compact)
      const taWrap = document.createElement("div");
      taWrap.className = "field";
      taWrap.innerHTML = `<label for="schedCsvText">${escapeHtml(txt("Pratinjau / Tempel Isi CSV", "Preview / Paste CSV Content"))}</label>
        <textarea id="schedCsvText" class="input" rows="4" placeholder="caption,foto,komentar,tanggal,jam"></textarea>`;
      body.appendChild(taWrap);

      // Step 3: Target Group List + Rolling Distribution
      const groupWrap = document.createElement("div");
      groupWrap.className = "field";
      const optsHtml = groupOptions.length
        ? groupOptions.map((o) => `<option value="${escapeHtml(o.key)}">${escapeHtml(o.label)}</option>`).join("")
        : `<option value="">${escapeHtml(txt("Belum ada grup tersimpan/terpilih", "No saved/selected groups"))}</option>`;
      groupWrap.innerHTML = `
        <label for="bulkGroupSource">${escapeHtml(txt("3. Kelompok Grup Tujuan (default jika kolom link_grup kosong)", "3. Target Group Collection (default when group_urls is blank)"))}</label>
        <select id="bulkGroupSource" class="input">${optsHtml}</select>
      `;
      body.appendChild(groupWrap);

      const distGrid = document.createElement("div");
      distGrid.className = "split-fields";
      distGrid.innerHTML = `
        <div class="field">
          <label for="bulkGroupDist">${escapeHtml(txt("Distribusi ke Grup", "Group Distribution"))}</label>
          <select id="bulkGroupDist" class="input">
            <option value="rolling" selected>${escapeHtml(txt("Rolling: 1 Grup / Baris (Beda Caption)", "Rolling: 1 Group / Row (Unique Captions)"))}</option>
            <option value="all">${escapeHtml(txt("Semua Grup / Baris (Broadcast)", "All Groups / Row (Broadcast)"))}</option>
          </select>
        </div>
        <div class="field" id="bulkMaxPerGroupWrap">
          <label for="bulkMaxPerGroup">${escapeHtml(txt("Maks Post / Grup (0 = semua)", "Max Posts / Group (0 = all)"))}</label>
          <input id="bulkMaxPerGroup" class="input" type="number" min="0" max="500" step="1" value="10" />
        </div>
      `;
      body.appendChild(distGrid);

      // Step 4: Auto-schedule date & daily time mode (Slots or Interval)
      const autoModeGrid = document.createElement("div");
      autoModeGrid.className = "split-fields";
      autoModeGrid.innerHTML = `
        <div class="field">
          <label for="bulkStartDate">${escapeHtml(txt("4. Tanggal Mulai (Auto-Jadwal)", "4. Start Date (Auto-Schedule)"))}</label>
          <input id="bulkStartDate" class="input" type="date" value="${nextDay}" />
        </div>
        <div class="field">
          <label for="bulkTimeMode">${escapeHtml(txt("Pola Jam Auto-Jadwal", "Auto-Schedule Time Mode"))}</label>
          <select id="bulkTimeMode" class="input">
            <option value="interval" selected>${escapeHtml(txt("Interval Menit (Otomatis)", "Minute Interval (Auto)"))}</option>
            <option value="slots">${escapeHtml(txt("Slot Jam Harian (Manual)", "Daily Time Slots (Manual)"))}</option>
          </select>
        </div>
      `;
      body.appendChild(autoModeGrid);

      const slotsWrap = document.createElement("div");
      slotsWrap.className = "field";
      slotsWrap.hidden = true;
      slotsWrap.innerHTML = `
        <label for="bulkTimeSlots">${escapeHtml(txt("Jam Tayang Harian (pisahkan koma)", "Daily Time Slots (comma-separated)"))}</label>
        <input id="bulkTimeSlots" class="input" type="text" value="08:00, 12:00, 16:00, 20:00" placeholder="08:00, 12:00, 16:00, 20:00" />
      `;
      body.appendChild(slotsWrap);

      const intervalWrap = document.createElement("div");
      intervalWrap.className = "split-fields";
      intervalWrap.innerHTML = `
        <div class="field">
          <label for="bulkIntStart">${escapeHtml(txt("Jam Aktif (Mulai – Sampai)", "Active Window (Start – End)"))}</label>
          <div class="inline-actions" style="gap:6px;">
            <input id="bulkIntStart" class="input" type="time" value="08:00" style="flex:1;" />
            <input id="bulkIntEnd" class="input" type="time" value="21:00" style="flex:1;" />
          </div>
        </div>
        <div class="field">
          <label for="bulkIntMins">${escapeHtml(txt("Jeda Antar Jadwal (menit)", "Interval Between Schedules (min)"))}</label>
          <input id="bulkIntMins" class="input" type="number" min="5" max="360" step="1" value="20" />
        </div>
      `;
      body.appendChild(intervalWrap);

      const getActiveTimeSlots = () => {
        const mode = autoModeGrid.querySelector("#bulkTimeMode").value;
        if (mode === "interval") {
          return buildIntervalTimeSlots(
            intervalWrap.querySelector("#bulkIntStart").value,
            intervalWrap.querySelector("#bulkIntEnd").value,
            intervalWrap.querySelector("#bulkIntMins").value
          );
        }
        return parseDailyTimeSlots(slotsWrap.querySelector("#bulkTimeSlots").value);
      };

      // Step 5: Delivery speed / gap
      const delivGrid = document.createElement("div");
      delivGrid.className = "split-fields";
      delivGrid.innerHTML = `
        <div class="field">
          <label for="bulkMethod">${escapeHtml(txt("Mode Kirim", "Posting Mode"))}</label>
          <select id="bulkMethod" class="input">
            <option value="fast" ${initDelivery.postingMethod !== "safe" ? "selected" : ""}>${escapeHtml(txt("Cepat (Latar Belakang)", "Fast (Background)"))}</option>
            <option value="safe" ${initDelivery.postingMethod === "safe" ? "selected" : ""}>${escapeHtml(txt("Aman (Simulasi Manusia)", "Safe (Human Simulation)"))}</option>
          </select>
        </div>
        <div class="field">
          <label for="bulkWait">${escapeHtml(txt("Jeda Antar Grup (menit)", "Gap Between Groups (min)"))}</label>
          <input id="bulkWait" class="input" type="number" min="0.5" max="120" step="0.5" value="${Number(initDelivery.waitMinutes) || 3.5}" />
        </div>
      `;
      body.appendChild(delivGrid);

      const refreshPreview = () => {
        const raw = taWrap.querySelector("#schedCsvText").value;
        parsedEntries = mapBulkCsvRows(raw);
        const distMode = distGrid.querySelector("#bulkGroupDist").value;
        distGrid.querySelector("#bulkMaxPerGroupWrap").hidden = distMode !== "rolling";
        const timeMode = autoModeGrid.querySelector("#bulkTimeMode").value;
        slotsWrap.hidden = timeMode !== "slots";
        intervalWrap.hidden = timeMode !== "interval";

        if (!parsedEntries.length) {
          previewEl.hidden = true;
          return;
        }
        const chosenKey = groupWrap.querySelector("#bulkGroupSource").value;
        const chosenSource = groupOptions.find((o) => o.key === chosenKey);
        const selGroups = chosenSource ? chosenSource.groups : [];
        const maxPerGrp = Math.max(0, Number(distGrid.querySelector("#bulkMaxPerGroup").value) || 0);
        const hasExplicitGroups = parsedEntries.some((e) => Boolean(e.groupsRaw));
        const activePlan = distMode === "rolling" && selGroups.length && !hasExplicitGroups
          ? planRollingDistribution(parsedEntries, selGroups, maxPerGrp)
          : parsedEntries.map((entry) => ({ entry }));
        const activeEntries = activePlan.map((p) => p.entry);

        let rowsNeedingMedia = 0;
        let rowsMatchedMedia = 0;
        let totalMatchedFiles = 0;
        let autoBlueCount = 0;
        let placeholderCount = 0;
        const missing = [];
        for (const e of activeEntries) {
          if (/link\s*xxx|gu&g|butuh\s*&a/i.test(e.caption)) placeholderCount++;
          if (e.autoPhotoDetected) autoBlueCount++;
          if (e.photoNames.length) {
            rowsNeedingMedia++;
            let rowHasAny = false;
            for (const pn of e.photoNames) {
              const found = matchPhotoFiles(pn);
              if (found.length) {
                rowHasAny = true;
                totalMatchedFiles += found.length;
              } else if (missing.length < 4 && !missing.includes(pn)) {
                missing.push(pn);
              }
            }
            if (rowHasAny) rowsMatchedMedia++;
          }
        }
        const slots = getActiveTimeSlots();
        const autoCount = activeEntries.filter((e) => !e.date || !e.time).length;
        const daysNeeded = autoCount ? Math.ceil(autoCount / slots.length) : 0;
        const distSummary = hasExplicitGroups
          ? txt(
              `${activeEntries.length} jadwal terbaca (pakai kolom link_grup dari CSV)`,
              `${activeEntries.length} schedules parsed (using link_grup column from CSV)`
            )
          : distMode === "rolling" && selGroups.length
            ? txt(
                `Rolling: ${activeEntries.length} jadwal ke ${selGroups.length} grup (~${Math.ceil(activeEntries.length / selGroups.length)} beda caption/grup)`,
                `Rolling: ${activeEntries.length} schedules across ${selGroups.length} groups (~${Math.ceil(activeEntries.length / selGroups.length)} unique/group)`
              )
            : txt(
                `${activeEntries.length} jadwal terbaca dari CSV`,
                `${activeEntries.length} schedules parsed from CSV`
              );

        previewEl.hidden = false;
        previewEl.innerHTML = `
          <div style="font-size:12px;line-height:1.45;">
            <strong>${escapeHtml(distSummary)}</strong>
            ${daysNeeded ? ` · ${escapeHtml(txt(`Auto-bagi ${daysNeeded} hari (${slots.length} slot/hari)`, `Auto-spread ${daysNeeded} day(s) (${slots.length} slots/day)`))}` : ""}<br/>
            <span class="muted-text">
              ${rowsNeedingMedia
                ? escapeHtml(txt(
                    `Foto cocok: ${rowsMatchedMedia}/${rowsNeedingMedia} baris (${totalMatchedFiles} file)${autoBlueCount ? " · auto-baca 💙" : ""}${missing.length ? ` · belum ketemu: ${missing.join(", ")}` : " · semua cocok!"}`,
                    `Photos matched: ${rowsMatchedMedia}/${rowsNeedingMedia} rows (${totalMatchedFiles} files)${autoBlueCount ? " · auto 💙" : ""}${missing.length ? ` · missing: ${missing.join(", ")}` : " · all matched!"}`
                  ))
                : escapeHtml(txt("Semua baris berupa postingan teks saja.", "All rows are text-only posts."))}
            </span>
            ${placeholderCount ? `<div style="color:var(--warn);font-size:11px;margin-top:3px;">${escapeHtml(txt(`Perhatian: ${placeholderCount} baris masih mengandung "link xxx" atau typo "gu&g".`, `Notice: ${placeholderCount} row(s) still contain "link xxx" or typo "gu&g".`))}</div>` : ""}
          </div>
        `;
      };

      let skippedVideosCount = 0;

      const renderLoadedMediaPanel = () => {
        const panel = photoRow.querySelector("#bulkLoadedPanel");
        const listEl = photoRow.querySelector("#bulkLoadedList");
        const heading = photoRow.querySelector("#bulkLoadedHeading");
        const copyBtn = photoRow.querySelector("#copyFolderNamesBtn");
        if (!totalLoadedFiles) {
          panel.hidden = true;
          listEl.innerHTML = "";
          return;
        }
        panel.hidden = false;
        const folderEntries = Array.from(folderDisplayMap.values()).sort((a, b) => naturalCompare(a.label, b.label));
        copyBtn.hidden = folderEntries.length === 0;
        heading.textContent = folderEntries.length
          ? txt(`Folder Terbaca (${folderEntries.length} folder · ${totalLoadedFiles} foto)`, `Loaded Folders (${folderEntries.length} folders · ${totalLoadedFiles} photos)`)
          : txt(`Foto Terbaca (${looseFilesList.length} foto)`, `Loaded Photos (${looseFilesList.length} photos)`);

        listEl.innerHTML = "";
        const frag = document.createDocumentFragment();
        const visibleFolders = folderEntries.slice(0, loadedListLimit);
        for (const fe of visibleFolders) {
          const row = document.createElement("div");
          row.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:8px;padding:4px 6px;border-radius:6px;background:var(--surface-2);";
          const sampleNames = fe.files.slice(0, 2).map((f) => f.name).join(", ") + (fe.files.length > 2 ? ", ..." : "");
          row.innerHTML = `
            <div style="min-width:0;flex:1;">
              <div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="${escapeHtml(fe.label)}">${escapeHtml(fe.label)}</div>
              <div class="muted-text" style="font-size:10.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(sampleNames)}</div>
            </div>
            <span class="chip" style="flex-shrink:0;">${fe.files.length} ${escapeHtml(txt("foto", "photos"))}</span>
          `;
          frag.appendChild(row);
        }

        if (looseFilesList.length) {
          const visibleLoose = looseFilesList.slice(0, Math.max(20, loadedListLimit - visibleFolders.length));
          for (const lf of visibleLoose) {
            const row = document.createElement("div");
            row.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:8px;padding:3px 6px;border-radius:6px;background:var(--surface-2);";
            row.innerHTML = `<span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(lf.name)}</span><span class="muted-text" style="font-size:10.5px;flex-shrink:0;">${Math.max(1, Math.round((lf.size || 0) / 1024))} KB</span>`;
            frag.appendChild(row);
          }
        }

        const totalEntries = folderEntries.length + looseFilesList.length;
        const shownEntries = visibleFolders.length + Math.min(looseFilesList.length, Math.max(20, loadedListLimit - visibleFolders.length));
        if (totalEntries > shownEntries) {
          const moreBtn = document.createElement("button");
          moreBtn.type = "button";
          moreBtn.className = "btn-mini";
          moreBtn.style.marginTop = "4px";
          moreBtn.textContent = txt(`Tampilkan semua (${totalEntries - shownEntries} lainnya)`, `Show more (${totalEntries - shownEntries} remaining)`);
          moreBtn.addEventListener("click", () => {
            loadedListLimit += 150;
            renderLoadedMediaPanel();
          });
          frag.appendChild(moreBtn);
        }
        listEl.appendChild(frag);
      };

      photoRow.querySelector("#copyFolderNamesBtn").addEventListener("click", async () => {
        const names = Array.from(folderDisplayMap.values())
          .sort((a, b) => naturalCompare(a.label, b.label))
          .map((e) => e.label)
          .join("\n");
        if (!names) return;
        try {
          await navigator.clipboard.writeText(names);
          toast(txt(`${folderDisplayMap.size} nama folder disalin! Tinggal Paste ke kolom "foto" di Excel.`, `Copied ${folderDisplayMap.size} folder name(s)! Paste directly into Excel.`));
        } catch {
          toast(txt("Gagal menyalin ke clipboard.", "Could not copy to clipboard."));
        }
      });

      const ingestMediaFiles = (fileList) => {
        const all = Array.from(fileList || []);
        const isVideo = (f) => /^video\//i.test(f.type || "") || /\.(mp4|mov|mkv|avi|webm|m4v|3gp|wmv)$/i.test(f.name || "");
        const isImage = (f) => !isVideo(f) && (/^image\//i.test(f.type || "") || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(f.name || ""));
        skippedVideosCount += all.filter(isVideo).length;
        const files = all.filter(isImage);
        for (const f of files) {
          totalLoadedFiles++;
          const base = String(f.name || "").toLowerCase();
          const stem = base.replace(/\.[^.]+$/, "");
          if (!fileMapByName.has(base)) fileMapByName.set(base, f);
          if (!fileMapByStem.has(stem)) fileMapByStem.set(stem, f);

          const rawRel = String(f.webkitRelativePath || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
          const rel = rawRel.toLowerCase();
          if (rel) {
            fileMapByRelPath.set(rel, f);
            const parts = rel.split("/");
            const rawParts = rawRel.split("/");
            if (parts.length >= 2) {
              // Also index without root folder prefix: "induk/produk-a/1.jpg" -> "produk-a/1.jpg"
              const withoutRoot = parts.slice(1).join("/");
              fileMapByRelPath.set(withoutRoot, f);

              // Preserve original casing for display list & Copy Folder Names
              const rawDirParts = rawParts.slice(0, -1);
              const displayLabel = rawDirParts.length >= 2 ? rawDirParts.slice(1).join("/") : rawDirParts[0];
              const displayKey = displayLabel.toLowerCase();
              if (!folderDisplayMap.has(displayKey)) {
                folderDisplayMap.set(displayKey, { label: displayLabel, files: [] });
              }
              const dispArr = folderDisplayMap.get(displayKey).files;
              if (!dispArr.includes(f)) dispArr.push(f);

              // Index immediate folder name ("produk-a") & full folder path ("induk/produk-a" and "kategori/produk-a")
              const folderPaths = new Set();
              const dirParts = parts.slice(0, -1);
              folderPaths.add(dirParts[dirParts.length - 1]); // leaf folder name, e.g. "produk-a"
              folderPaths.add(dirParts.join("/")); // full path, e.g. "induk/produk-a"
              if (dirParts.length >= 2) {
                folderPaths.add(dirParts.slice(1).join("/")); // path without root, e.g. "kategori/produk-a"
              }
              for (const fp of folderPaths) {
                if (!folderFilesMap.has(fp)) folderFilesMap.set(fp, []);
                const arr = folderFilesMap.get(fp);
                if (!arr.includes(f)) arr.push(f);
                const fz = normalizeFuzzyKey(fp);
                if (fz) {
                  if (!folderFuzzyMap.has(fz)) folderFuzzyMap.set(fz, []);
                  const fzArr = folderFuzzyMap.get(fz);
                  if (!fzArr.includes(f)) fzArr.push(f);
                }
              }
            } else {
              looseFilesList.push(f);
            }
          } else {
            looseFilesList.push(f);
          }
        }
        const clearBtn = photoRow.querySelector("#clearLoadedPhotosBtn");
        if (clearBtn) clearBtn.hidden = totalLoadedFiles === 0;
        const vidNote = skippedVideosCount
          ? txt(` · ${skippedVideosCount} video diabaikan`, ` · ${skippedVideosCount} video(s) ignored`)
          : "";
        photoRow.querySelector("#bulkPhotoSummary").textContent = txt(
          `${totalLoadedFiles} foto terbaca (${folderDisplayMap.size} folder terindeks${vidNote}). Bisa klik Pilih Folder lagi jika ada folder terpisah.`,
          `${totalLoadedFiles} photo(s) loaded (${folderDisplayMap.size} folders indexed${vidNote}). Click Pick Folder again to add another folder.`
        );
        renderLoadedMediaPanel();
        refreshPreview();
      };

      photoRow.querySelector("#pickPhotoFolderBtn").addEventListener("click", () => {
        const inp = photoRow.querySelector("#bulkPhotoFolderInput");
        inp.value = "";
        inp.click();
      });
      photoRow.querySelector("#pickMultiPhotoBtn").addEventListener("click", () => {
        const inp = photoRow.querySelector("#bulkPhotoFilesInput");
        inp.value = "";
        inp.click();
      });
      photoRow.querySelector("#clearLoadedPhotosBtn").addEventListener("click", () => {
        fileMapByRelPath.clear();
        folderFilesMap.clear();
        folderFuzzyMap.clear();
        folderDisplayMap.clear();
        looseFilesList.length = 0;
        fileMapByName.clear();
        fileMapByStem.clear();
        totalLoadedFiles = 0;
        skippedVideosCount = 0;
        loadedListLimit = 80;
        photoRow.querySelector("#clearLoadedPhotosBtn").hidden = true;
        photoRow.querySelector("#bulkPhotoSummary").textContent = txt("Belum ada foto dipilih.", "No photos loaded yet.");
        renderLoadedMediaPanel();
        refreshPreview();
      });
      photoRow.querySelector("#bulkPhotoFolderInput").addEventListener("change", (e) => ingestMediaFiles(e.target.files));
      photoRow.querySelector("#bulkPhotoFilesInput").addEventListener("change", (e) => ingestMediaFiles(e.target.files));

      csvRow.querySelector("#downloadSchedXlsxBtn").addEventListener("click", async () => {
        try {
          const res = await fetch(chrome.runtime.getURL("assets/template-jadwal-massal.xlsx"));
          const blob = await res.blob();
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = isId() ? "relaypost-template-jadwal-massal.xlsx" : "relaypost-bulk-schedule-template.xlsx";
          document.body.appendChild(a);
          a.click();
          setTimeout(() => {
            URL.revokeObjectURL(url);
            a.remove();
          }, 1000);
          toast(txt("Template Excel (.xlsx) diunduh. Isi di Excel/Calc lalu Save As CSV.", "Excel (.xlsx) template downloaded. Fill in Excel/Calc then Save As CSV."));
        } catch {
          toast(txt("Gagal mengunduh template Excel.", "Failed to download Excel template."));
        }
      });

      csvRow.querySelector("#downloadSchedCsvBtn").addEventListener("click", () => {
        const sample = [
          "caption,foto,komentar,tanggal,jam,label",
          `"Promo Produk A!\nSemua foto di folder Produk-A otomatis terupload.",Produk-A,"Link order: wa.me/628123456789",,,Produk A`,
          `"Ready Produk B (ambil file spesifik dari subfolder).",Produk-B/1.jpg|Produk-B/2.jpg,"Tanya ukuran langsung komentar ya",,,Produk B`,
          `"Update stok siang ini, gratis ongkir min. 2 pcs.",Produk-C,,${nextDay},12:30,Produk C`,
          `"Contoh file langsung tanpa subfolder.",foto1.jpg,,,,Promo 4`,
          `"Flash sale malam cuma sampai jam 22.00 WIB!",Produk-D,"Komen MAU untuk dapat voucher",,,Flash Sale`
        ].join("\r\n");
        const blob = new Blob(["\uFEFF" + sample], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = isId() ? "relaypost-template-jadwal-massal.csv" : "relaypost-bulk-schedule-template.csv";
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
          URL.revokeObjectURL(url);
          a.remove();
        }, 1000);
        toast(txt("Template CSV jadwal massal diunduh (bisa langsung dibuka di Excel).", "Bulk schedule CSV template downloaded."));
      });

      csvRow.querySelector("#schedCsvFile").addEventListener("change", async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const raw = (await file.text()).replace(/^\uFEFF/, "");
        taWrap.querySelector("#schedCsvText").value = raw;
        refreshPreview();
      });
      taWrap.querySelector("#schedCsvText").addEventListener("input", refreshPreview);
      groupWrap.querySelector("#bulkGroupSource").addEventListener("change", refreshPreview);
      distGrid.querySelector("#bulkGroupDist").addEventListener("change", refreshPreview);
      distGrid.querySelector("#bulkMaxPerGroup").addEventListener("input", refreshPreview);
      autoModeGrid.querySelector("#bulkTimeMode").addEventListener("change", refreshPreview);
      slotsWrap.querySelector("#bulkTimeSlots").addEventListener("input", refreshPreview);
      intervalWrap.querySelector("#bulkIntStart").addEventListener("change", refreshPreview);
      intervalWrap.querySelector("#bulkIntEnd").addEventListener("change", refreshPreview);
      intervalWrap.querySelector("#bulkIntMins").addEventListener("input", refreshPreview);

      const importBtn = document.createElement("button");
      importBtn.type = "button";
      importBtn.className = "btn-primary btn-sm";
      importBtn.textContent = txt("Impor Semua ke Antrean Jadwal", "Import All to Schedule Queue");
      importBtn.addEventListener("click", async () => {
        refreshPreview();
        if (!parsedEntries.length) {
          toast(txt("Pilih atau tempel isi CSV terlebih dahulu.", "Choose or paste CSV content first."));
          return;
        }
        const chosenKey = groupWrap.querySelector("#bulkGroupSource").value;
        const chosenSource = groupOptions.find((o) => o.key === chosenKey);
        const defaultGroups = chosenSource ? chosenSource.groups : [];
        const distMode = distGrid.querySelector("#bulkGroupDist").value;
        const maxPerGrp = Math.max(0, Number(distGrid.querySelector("#bulkMaxPerGroup").value) || 0);
        const hasExplicitGroups = parsedEntries.some((e) => Boolean(e.groupsRaw));
        if (!hasExplicitGroups && distMode !== "rolling" && defaultGroups.length > limits.maxGroupsPerCampaign) {
          toast(txt(`Maksimal ${limits.maxGroupsPerCampaign} grup per jadwal.`, `Max ${limits.maxGroupsPerCampaign} groups per schedule.`));
          return;
        }

        const startDateStr = autoModeGrid.querySelector("#bulkStartDate").value || nextDay;
        const slots = getActiveTimeSlots();
        const waitVal = Number(delivGrid.querySelector("#bulkWait").value);
        const bulkDelivery = {
          ...initDelivery,
          postingMethod: delivGrid.querySelector("#bulkMethod").value === "safe" ? "safe" : "fast",
          waitMinutes: Number.isFinite(waitVal) && waitVal >= 0.5 ? Math.min(120, waitVal) : (Number(initDelivery.waitMinutes) || 3.5)
        };

        const workItems = distMode === "rolling" && defaultGroups.length && !hasExplicitGroups
          ? planRollingDistribution(parsedEntries, defaultGroups, maxPerGrp)
          : parsedEntries.map((entry) => ({ entry, group: null, postNumInGroup: 0 }));

        importBtn.disabled = true;
        const savedMediaCache = new Map(); // deduplicate same photo file across rows
        const itemsToSchedule = [];
        let autoSlotCursor = 0;
        let skipped = 0;

        try {
          for (let i = 0; i < workItems.length; i++) {
            const plan = workItems[i];
            const entry = plan.entry;
            if (i % 15 === 0) {
              importBtn.textContent = txt(`Memproses ${i + 1}/${workItems.length}...`, `Processing ${i + 1}/${workItems.length}...`);
            }

            // Save matched photos (supports subfolder name -> all photos in folder, relative path, or filename)
            const imageIds = [];
            for (const pn of entry.photoNames) {
              const matchedList = matchPhotoFiles(pn);
              for (const file of matchedList) {
                const cacheKey = `${(file.webkitRelativePath || file.name).toLowerCase()}_${file.size}_${file.lastModified || 0}`;
                let mediaKey = savedMediaCache.get(cacheKey);
                if (!mediaKey) {
                  mediaKey = `bulk_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 7)}`;
                  await window.RelayMediaDB.saveMediaBlob(mediaKey, file, {
                    name: file.name,
                    type: file.type || "image/jpeg",
                    size: file.size
                  });
                  savedMediaCache.set(cacheKey, mediaKey);
                }
                if (!imageIds.includes(mediaKey)) imageIds.push(mediaKey);
              }
            }

            if (!entry.caption && !imageIds.length) {
              skipped++;
              continue;
            }

            // Resolve groups: explicit row link_grup OR Rolling 1-group plan OR all defaultGroups
            const rowGroups = [];
            for (const part of String(entry.groupsRaw || "").split("|").map((s) => s.trim()).filter(Boolean)) {
              const parsed = parseFacebookGroupUrl(part);
              if (parsed) rowGroups.push({ id: parsed.id, name: parsed.defaultName, url: parsed.url });
            }
            const targetGroups = rowGroups.length
              ? rowGroups
              : (plan.group ? [plan.group] : defaultGroups);
            if (!targetGroups.length || targetGroups.length > limits.maxGroupsPerCampaign) {
              skipped++;
              continue;
            }

            // Resolve date & time: explicit CSV values OR Auto-Schedule slots
            let dateVal = /^\d{4}-\d{2}-\d{2}$/.test(entry.date) ? entry.date : "";
            let timeVal = /^\d{1,2}:\d{2}$/.test(entry.time) ? entry.time.padStart(5, "0") : "";
            if (!dateVal || !timeVal) {
              const autoDt = buildAutoSlotDateTime(startDateStr, slots, autoSlotCursor++);
              if (!dateVal) dateVal = autoDt.date;
              if (!timeVal) timeVal = autoDt.time;
            }

            const freq = ["once", "daily", "weekly", "monthly"].includes(entry.frequency) ? entry.frequency : "once";
            const comments = entry.comment
              ? [{ id: `cmt_${i}`, text: entry.comment, delayMinutes: 0, imageId: null }]
              : [];

            const baseLabel = entry.label || txt(`Jadwal #${i + 1}`, `Schedule #${i + 1}`);
            const itemLabel = plan.group && plan.postNumInGroup
              ? `${baseLabel} · #${plan.postNumInGroup}`
              : baseLabel;

            itemsToSchedule.push({
              label: itemLabel,
              groupListName: rowGroups.length ? "" : (plan.group?.name || chosenSource?.name || ""),
              post: {
                text: entry.caption,
                versions: [entry.caption],
                background: BG_PRESETS[0],
                imageIds,
                imageSetsEnabled: false,
                imageSets: [],
                comments,
                shareUrl: null
              },
              groups: targetGroups,
              delivery: bulkDelivery,
              schedule: {
                frequency: freq,
                date: dateVal,
                time: timeVal,
                daysOfWeek: [new Date(`${dateVal}T00:00:00`).getDay()],
                daysOfMonth: [Math.min(28, Number(dateVal.slice(8, 10)) || 1)]
              }
            });
          }

          if (!itemsToSchedule.length) {
            toast(txt("Tidak ada baris valid untuk diimpor (cek grup tujuan / isi CSV).", "No valid rows to import (check target groups / CSV)."));
            return;
          }

          importBtn.textContent = txt(`Menyimpan ${itemsToSchedule.length} jadwal...`, `Saving ${itemsToSchedule.length} schedules...`);
          const res = await chrome.runtime.sendMessage({
            action: "bulkSchedulePosts",
            items: itemsToSchedule
          }).catch(() => null);

          if (!res || !res.ok) {
            toast(res?.error || txt("Gagal menyimpan jadwal massal.", "Failed to save bulk schedules."));
            return;
          }

          const { scheduledPosts = [] } = await chrome.storage.local.get("scheduledPosts");
          state.scheduledPosts = scheduledPosts;
          renderQueueBadge();
          renderQueueTab();
          closeModal();
          switchTab("scheduled");
          const totalSkipped = skipped + (Number(res.skipped) || 0);
          toast(txt(
            `${res.imported} jadwal berhasil diimpor (${savedMediaCache.size} foto tersimpan)${totalSkipped ? `, ${totalSkipped} dilewati` : ""}.`,
            `Imported ${res.imported} schedules (${savedMediaCache.size} photos saved)${totalSkipped ? `, ${totalSkipped} skipped` : ""}.`
          ));
        } finally {
          importBtn.disabled = false;
          importBtn.textContent = txt("Impor Semua ke Antrean Jadwal", "Import All to Schedule Queue");
        }
      });
      body.appendChild(importBtn);
    });
  }

  async function exportFullBackup() {
    const keys = [
      "relayDraft",
      "relayGroupLists",
      "joinedFacebookGroups",
      "scheduledPosts",
      "schedulerPaused",
      "relayTemplates",
      "relayWordSets",
      "relayDelivery",
      "quietHours",
      "keepComputerAwake",
      "autoResumeOnStartup",
      "shareButtonEnabled",
      "relayTheme",
      "relayLang"
    ];
    const storageData = await chrome.storage.local.get(keys);

    // Collect all media IDs referenced by draft, imageSets, comments, and scheduledPosts
    const mediaIdSet = new Set();
    const collectFromPost = (p) => {
      if (!p || typeof p !== "object") return;
      if (Array.isArray(p.imageIds)) p.imageIds.forEach((id) => id && mediaIdSet.add(id));
      if (p.videoId) mediaIdSet.add(p.videoId);
      if (Array.isArray(p.imageSets)) {
        p.imageSets.forEach((s) => Array.isArray(s?.imageIds) && s.imageIds.forEach((id) => id && mediaIdSet.add(id)));
      }
      if (Array.isArray(p.comments)) {
        p.comments.forEach((c) => c?.imageId && mediaIdSet.add(c.imageId));
      }
    };
    collectFromPost(storageData.relayDraft);
    if (Array.isArray(storageData.scheduledPosts)) {
      storageData.scheduledPosts.forEach((s) => collectFromPost(s?.post));
    }

    const mediaAssets = [];
    let skippedLarge = 0;
    const MAX_MEDIA_BYTES = 20 * 1024 * 1024;
    for (const id of mediaIdSet) {
      try {
        const rec = await window.RelayMediaDB.getMediaRecord(id);
        if (!rec || !rec.blob) continue;
        if (rec.blob.size > MAX_MEDIA_BYTES) {
          skippedLarge++;
          continue;
        }
        const dataUrl = await window.RelayMediaDB.blobToDataUrl(rec.blob);
        mediaAssets.push({
          key: id,
          name: rec.name || "media",
          type: rec.type || rec.blob.type || "image/jpeg",
          size: rec.blob.size || 0,
          createdAt: rec.createdAt || Date.now(),
          dataUrl
        });
      } catch {
        // Ignore unreadable media blob
      }
    }

    const backup = {
      format: "relaypost-backup",
      version: 1,
      exportedAt: new Date().toISOString(),
      storage: storageData,
      mediaAssets
    };

    const blob = new Blob([JSON.stringify(backup)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const stamp = formatLocalDateInput(new Date());
    a.href = url;
    a.download = `relaypost-backup-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
      a.remove();
    }, 1200);

    const listCount = Array.isArray(storageData.relayGroupLists) ? storageData.relayGroupLists.length : 0;
    const schedCount = Array.isArray(storageData.scheduledPosts) ? storageData.scheduledPosts.length : 0;
    toast(txt(
      `Backup diunduh (${listCount} kelompok grup, ${schedCount} jadwal, ${mediaAssets.length} media${skippedLarge ? `, ${skippedLarge} file >20MB dilewati` : ""}).`,
      `Backup downloaded (${listCount} group lists, ${schedCount} schedules, ${mediaAssets.length} media${skippedLarge ? `, ${skippedLarge} >20MB skipped` : ""}).`
    ));
  }

  async function importFullBackup(file) {
    const raw = await file.text();
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error(txt("File backup bukan JSON yang valid.", "Backup file is not valid JSON."));
    }
    if (!parsed || parsed.format !== "relaypost-backup" || !parsed.storage || typeof parsed.storage !== "object") {
      throw new Error(txt("Format file backup RelayPost tidak dikenali.", "Unrecognized RelayPost backup file format."));
    }

    // 1. Restore media blobs into IndexedDB first
    let restoredMedia = 0;
    if (Array.isArray(parsed.mediaAssets)) {
      for (const item of parsed.mediaAssets) {
        if (!item || !item.key || !item.dataUrl) continue;
        try {
          const resp = await fetch(item.dataUrl);
          const blob = await resp.blob();
          await window.RelayMediaDB.saveMediaBlob(item.key, blob, {
            name: item.name || "media",
            type: item.type || blob.type || "image/jpeg",
            size: blob.size || item.size || 0,
            createdAt: item.createdAt || Date.now()
          });
          restoredMedia++;
        } catch {
          // Ignore single broken media asset
        }
      }
    }

    // 2. Restore whitelisted storage keys only (preserve license & FB session)
    const allowedKeys = [
      "relayDraft",
      "relayGroupLists",
      "joinedFacebookGroups",
      "scheduledPosts",
      "schedulerPaused",
      "relayTemplates",
      "relayWordSets",
      "relayDelivery",
      "quietHours",
      "keepComputerAwake",
      "autoResumeOnStartup",
      "shareButtonEnabled",
      "relayTheme",
      "relayLang"
    ];
    const toWrite = {};
    for (const k of allowedKeys) {
      if (parsed.storage[k] !== undefined) {
        toWrite[k] = parsed.storage[k];
      }
    }
    await chrome.storage.local.set(toWrite);
    await chrome.runtime.sendMessage({ action: "rearmScheduler" }).catch(() => {});

    // 3. Reload popup UI state cleanly
    state.imageThumbs = {};
    await loadAllState();
    applyLocale();
    renderComposer();
    renderQueueBadge();
    if (state.activeTab === "scheduled") renderQueueTab();

    const listCount = state.groupLists.length;
    const schedCount = state.scheduledPosts.length;
    toast(txt(
      `Backup dipulihkan: ${listCount} kelompok grup, ${schedCount} jadwal, ${restoredMedia} media.`,
      `Backup restored: ${listCount} group lists, ${schedCount} schedules, ${restoredMedia} media.`
    ));
  }

  function openSettingsModal() {
    openModal(tr("btnSettings"), async (body) => {
      const {
        shareButtonEnabled = true,
        keepComputerAwake = true,
        autoResumeOnStartup = true,
        quietHours = { enabled: false, start: "23:00", end: "06:00" }
      } = await chrome.storage.local.get([
        "shareButtonEnabled",
        "keepComputerAwake",
        "autoResumeOnStartup",
        "quietHours"
      ]);
      const qh = {
        enabled: Boolean(quietHours && quietHours.enabled),
        start: (quietHours && quietHours.start) || "23:00",
        end: (quietHours && quietHours.end) || "06:00"
      };

      body.innerHTML = `
        <label class="list-item">
          <span>${escapeHtml(txt("Tampilkan tombol 'Share to groups' di Facebook", "Show 'Share to groups' button on Facebook posts"))}</span>
          <input type="checkbox" id="setShareBtn" ${shareButtonEnabled ? "checked" : ""} />
        </label>
        <label class="list-item">
          <span>${escapeHtml(txt("Cegah komputer sleep sebelum jadwal jalan", "Keep computer awake before scheduled posts"))}</span>
          <input type="checkbox" id="setAwake" ${keepComputerAwake ? "checked" : ""} />
        </label>
        <label class="list-item">
          <span>${escapeHtml(txt("Lanjutkan kampanye otomatis saat Chrome dibuka kembali (setelah shutdown)", "Auto-resume interrupted campaign when Chrome reopens"))}</span>
          <input type="checkbox" id="setAutoResume" ${autoResumeOnStartup ? "checked" : ""} />
        </label>
        <div class="card" style="margin-top: 8px;">
          <label class="list-item" style="border:none;padding:0;margin-bottom:8px;">
            <span><strong>${escapeHtml(txt("Jam Istirahat (Quiet Hours)", "Quiet Hours"))}</strong><br/><span class="muted-text">${escapeHtml(txt("Jeda otomatis saat jam sepi / tengah malam", "Pause posting automatically during quiet hours"))}</span></span>
            <input type="checkbox" id="setQuietEnabled" ${qh.enabled ? "checked" : ""} />
          </label>
          <div class="inline-actions" id="quietTimeWrap" ${qh.enabled ? "" : "hidden"}>
            <div class="field" style="flex:1;margin:0;">
              <label for="setQuietStart">${escapeHtml(txt("Mulai istirahat", "Pause from"))}</label>
              <input id="setQuietStart" class="input" type="time" value="${escapeHtml(qh.start)}" />
            </div>
            <div class="field" style="flex:1;margin:0;">
              <label for="setQuietEnd">${escapeHtml(txt("Lanjut lagi pukul", "Resume at"))}</label>
              <input id="setQuietEnd" class="input" type="time" value="${escapeHtml(qh.end)}" />
            </div>
          </div>
        </div>
      `;

      body.querySelector("#setShareBtn").addEventListener("change", async (e) => {
        await chrome.runtime.sendMessage({ action: "mgpShareButtonSetting", enabled: e.target.checked });
        toast(txt("Preferensi tombol Share diperbarui.", "Share button preference updated."));
      });
      body.querySelector("#setAwake").addEventListener("change", async (e) => {
        await chrome.storage.local.set({ keepComputerAwake: e.target.checked });
      });
      body.querySelector("#setAutoResume").addEventListener("change", async (e) => {
        await chrome.storage.local.set({ autoResumeOnStartup: e.target.checked });
        toast(txt("Pengaturan auto-resume disimpan.", "Auto-resume setting saved."));
      });

      const saveQuietHours = async () => {
        const nextQh = {
          enabled: body.querySelector("#setQuietEnabled").checked,
          start: body.querySelector("#setQuietStart").value || "23:00",
          end: body.querySelector("#setQuietEnd").value || "06:00"
        };
        body.querySelector("#quietTimeWrap").hidden = !nextQh.enabled;
        await chrome.storage.local.set({ quietHours: nextQh });
        toast(nextQh.enabled
          ? txt(`Jam istirahat aktif (${nextQh.start} - ${nextQh.end}).`, `Quiet hours active (${nextQh.start} - ${nextQh.end}).`)
          : txt("Jam istirahat dimatikan.", "Quiet hours disabled."));
      };
      body.querySelector("#setQuietEnabled").addEventListener("change", saveQuietHours);
      body.querySelector("#setQuietStart").addEventListener("change", saveQuietHours);
      body.querySelector("#setQuietEnd").addEventListener("change", saveQuietHours);

      // Backup & Restore card (Groups, Captions, Templates, Schedules, Images, Settings)
      const backupCard = document.createElement("div");
      backupCard.className = "card";
      backupCard.style.marginTop = "8px";
      backupCard.innerHTML = `
        <strong>${escapeHtml(txt("Backup & Pulihkan Data", "Backup & Restore Data"))}</strong>
        <p class="muted-text" style="margin: 4px 0 10px;">${escapeHtml(txt(
          "Simpan semua Kelompok Grup, jadwal, caption, template, foto/media, dan pengaturan ke 1 file .json agar aman saat ganti laptop atau install ulang Chrome.",
          "Export all group lists, schedules, captions, templates, images, and settings to a single .json file."
        ))}</p>
        <div class="inline-actions">
          <button type="button" class="btn-primary btn-sm" id="exportBackupBtn">${escapeHtml(txt("Unduh Backup (.json)", "Export Backup (.json)"))}</button>
          <button type="button" class="btn-outline btn-sm" id="importBackupBtn">${escapeHtml(txt("Pulihkan Backup", "Restore Backup"))}</button>
          <input type="file" id="importBackupFile" accept=".json,application/json" hidden />
        </div>
      `;
      backupCard.querySelector("#exportBackupBtn").addEventListener("click", async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        btn.textContent = txt("Menyiapkan backup...", "Preparing backup...");
        try {
          await exportFullBackup();
        } catch (err) {
          toast(err?.message || txt("Gagal membuat backup.", "Failed to create backup."));
        } finally {
          btn.disabled = false;
          btn.textContent = txt("Unduh Backup (.json)", "Export Backup (.json)");
        }
      });
      const importInput = backupCard.querySelector("#importBackupFile");
      backupCard.querySelector("#importBackupBtn").addEventListener("click", () => importInput.click());
      importInput.addEventListener("change", async (e) => {
        const file = e.target.files?.[0];
        importInput.value = "";
        if (!file) return;
        if (!window.confirm(txt(
          "Pulihkan backup ini? Daftar grup, jadwal, caption, template, dan pengaturan saat ini akan diganti dengan isi file backup.",
          "Restore this backup? Current group lists, schedules, captions, templates, and settings will be replaced."
        ))) return;
        try {
          await importFullBackup(file);
          closeModal();
        } catch (err) {
          toast(err?.message || txt("Gagal memulihkan backup.", "Failed to restore backup."));
        }
      });
      body.appendChild(backupCard);

      const engBtn = document.createElement("button");
      engBtn.type = "button";
      engBtn.className = "btn-outline btn-sm";
      engBtn.textContent = txt("Buka Tab Engine Command Center", "Open Engine Command Center Tab");
      engBtn.addEventListener("click", async () => {
        await chrome.runtime.sendMessage({ action: "openEngineTab" });
      });
      body.appendChild(engBtn);
    });
  }

  function openHelpModal() {
    openModal(txt("Panduan Singkat RelayPost", "RelayPost Quick Guide"), (body) => {
      body.innerHTML = `
        <div class="card">
          <strong>${escapeHtml(txt("Langkah 1: Pilih Grup", "Step 1: Choose Groups"))}</strong>
          <p class="muted-text">${escapeHtml(txt(
            "Klik tombol Pilih Grup, lalu pilih 'Ambil Otomatis dari Facebook' atau tempel link grup Anda.",
            "Click Choose Groups, then run 'Auto-Scan Facebook' or paste your group links."
          ))}</p>
        </div>
        <div class="card">
          <strong>${escapeHtml(txt("Langkah 2: Tulis & Buat Variasi", "Step 2: Write & Vary"))}</strong>
          <p class="muted-text">${escapeHtml(txt(
            "Gunakan tanda {Halo|Hai|Permisi} atau tombol Variasi Kata agar setiap grup mendapat kalimat berbeda.",
            "Wrap synonyms like {Hi|Hello|Hey} or click Word Variations so each group gets unique wording."
          ))}</p>
        </div>
        <div class="card">
          <strong>${escapeHtml(txt("Langkah 3: Atur Jeda & Kirim", "Step 3: Pick Speed & Publish"))}</strong>
          <p class="muted-text">${escapeHtml(txt(
            "Untuk akun baru, gunakan preset Aman (3.5 menit per grup). Tekan Alt+Shift+R kapan saja untuk membuka jendela penuh.",
            "For newer accounts, stick to Safe (3.5 min gap). Press Alt+Shift+R anytime to open full workspace."
          ))}</p>
        </div>
      `;
    });
  }

  function buildPostPayload() {
    return {
      text: state.versions[state.activeVersionIdx] || "",
      versions: state.versions.slice(),
      background: state.background,
      imageIds: state.imageIds.slice(),
      imageSetsEnabled: state.imageSetsEnabled,
      imageSets: state.imageSets.slice(),
      comments: state.comments.slice(),
      shareUrl: state.shareStagedPost && state.shareMode === "share" ? state.shareStagedPost.permalink : null
    };
  }

  function validateBeforePublish() {
    showComposeAlert("");
    const limits = getPlanLimits();
    const hasText = state.versions.some((v) => String(v || "").trim().length > 0);
    const hasMedia = state.imageIds.length > 0 || (state.imageSetsEnabled && state.imageSets.length > 0);
    if (!state.selectedGroups.length) {
      showComposeAlert(txt("Pilih minimal 1 grup tujuan terlebih dahulu.", "Select at least one target group first."));
      return false;
    }
    if (state.selectedGroups.length > limits.maxGroupsPerCampaign) {
      showComposeAlert(txt(
        `Paket Gratis maksimal ${limits.maxGroupsPerCampaign} grup per kampanye. Upgrade ke PRO untuk tanpa batas grup.`,
        `Free plan supports up to ${limits.maxGroupsPerCampaign} groups per run. Upgrade to PRO for unlimited groups.`
      ));
      openLicenseModal(txt("Kirim Lebih dari 5 Grup", "More than 5 Groups"));
      return false;
    }
    if (!hasText && !hasMedia && !state.shareStagedPost) {
      showComposeAlert(txt("Tulis teks postingan atau tambahkan foto terlebih dahulu.", "Write post text or attach media before publishing."));
      return false;
    }
    return true;
  }

  async function publishCampaign() {
    if (!validateBeforePublish()) return;
    const res = await chrome.runtime.sendMessage({
      action: "POST_PAYLOAD",
      payload: {
        post: buildPostPayload(),
        groups: state.selectedGroups,
        delivery: state.delivery
      }
    });
    if (res && !res.ok) {
      toast(res.error || txt("Kampanye lain sedang berjalan.", "Another campaign is currently running."));
      return;
    }
    toast(txt("Pengiriman dimulai!", "Campaign started."));
  }

  // Share Sheet initialization when embedded inside Facebook
  async function initShareSheetMode() {
    const res = await chrome.runtime.sendMessage({ action: "mgpTakeShare", token: SHARE_TOKEN }).catch(() => null);
    if (!res || !res.ok || !res.post) {
      showComposeAlert(txt(
        "Gagal memuat postingan Facebook ini. Tutup lalu klik 'Share to groups' lagi.",
        "Could not load this Facebook post. Close and click Share to groups again."
      ));
      return;
    }
    state.shareStagedPost = res.post;
    state.versions = [res.post.text ? `${res.post.text}\n\n${res.post.permalink || ""}`.trim() : (res.post.permalink || "")];
    state.activeVersionIdx = 0;
    renderComposer();
    toast(txt("Postingan dimuat ke Share Sheet.", "Post loaded into Share Sheet."));
  }

  // Event bindings
  const langToggleBtn = document.getElementById("langToggleBtn");
  if (langToggleBtn) {
    langToggleBtn.addEventListener("click", async () => {
      state.lang = state.lang === "id" ? "en" : "id";
      await chrome.storage.local.set({ relayLang: state.lang });
      applyLocale();
      renderComposer();
      await refreshFbStatus();
      if (state.activeTab === "scheduled") renderQueueTab();
      if (state.inHistory) renderHistoryView();
      toast(state.lang === "id" ? "Bahasa diubah ke Indonesia" : "Language switched to English");
    });
  }

  const toggleExtraBtn = document.getElementById("toggleExtraOptionsBtn");
  if (toggleExtraBtn) {
    toggleExtraBtn.addEventListener("click", () => {
      state.extraOptionsOpen = !state.extraOptionsOpen;
      const drawer = document.getElementById("extraOptionsDrawer");
      if (drawer) drawer.hidden = !state.extraOptionsOpen;
      toggleExtraBtn.setAttribute("aria-expanded", String(state.extraOptionsOpen));
      setTextIfPresent(
        "extraOptionsLabel",
        state.extraOptionsOpen ? tr("moreOptionsHide") : tr("moreOptionsShow")
      );
    });
  }

  document.querySelectorAll(".preset-btn[data-speed-preset]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const preset = SPEED_PRESETS[btn.dataset.speedPreset];
      if (!preset) return;
      state.delivery = { ...state.delivery, ...preset };
      await chrome.storage.local.set({ relayDelivery: state.delivery });
      renderProtectionStrip();
    });
  });

  document.getElementById("actorDropdownBtn").addEventListener("click", () => {
    const menu = document.getElementById("actorMenu");
    const next = menu.hidden;
    menu.hidden = !next;
    document.getElementById("actorDropdownBtn").setAttribute("aria-expanded", String(next));
  });

  document.getElementById("refreshActorBtn").addEventListener("click", async () => {
    await chrome.runtime.sendMessage({ action: "refreshFbSession" });
    await refreshFbStatus();
  });

  document.getElementById("loadPagesBtn").addEventListener("click", async () => {
    await chrome.runtime.sendMessage({ action: "fetchManagedPages" });
    await refreshFbStatus();
    toast(txt("Daftar Halaman diperbarui.", "Pages refreshed."));
  });

  document.getElementById("themeBtn").addEventListener("click", async () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    applyTheme(next);
    await chrome.storage.local.set({ relayTheme: next });
  });

  document.getElementById("workspaceBtn").addEventListener("click", async () => {
    await chrome.runtime.sendMessage({ action: "openPopupWorkspace" });
    window.close();
  });

  const dismissIntroBtn = document.getElementById("dismissIntroBtn");
  if (dismissIntroBtn) {
    dismissIntroBtn.addEventListener("click", async () => {
      const introCard = document.getElementById("introCard");
      if (introCard) introCard.hidden = true;
      await chrome.storage.local.set({ relayIntroDismissed: true });
    });
  }

  document.getElementById("historyBtn").addEventListener("click", async () => {
    const { postHistory = [] } = await chrome.storage.local.get("postHistory");
    state.postHistory = Array.isArray(postHistory) ? postHistory : [];
    switchTab("history");
  });

  document.getElementById("historyBackBtn").addEventListener("click", () => switchTab("create"));
  document.getElementById("settingsBtn").addEventListener("click", openSettingsModal);
  document.getElementById("helpBtn").addEventListener("click", openHelpModal);

  document.getElementById("openGroupsModalBtn").addEventListener("click", openGroupsModal);
  document.getElementById("openListsModalBtn").addEventListener("click", openListsModal);
  document.getElementById("openSpintaxBtn").addEventListener("click", openSpintaxModal);
  document.getElementById("openTemplatesBtn").addEventListener("click", openTemplatesModal);
  document.getElementById("openImageSetsBtn").addEventListener("click", openImageSetsModal);
  document.getElementById("openCommentsBtn").addEventListener("click", openCommentsModal);
  document.getElementById("openProtectionBtn").addEventListener("click", openProtectionModal);
  document.getElementById("openScheduleBtn").addEventListener("click", openScheduleModal);
  document.getElementById("publishNowBtn").addEventListener("click", publishCampaign);

  document.getElementById("addMediaBtn").addEventListener("click", () => {
    const pickerUrl = chrome.runtime.getURL("picker/media-picker.html");
    chrome.windows.create({ url: pickerUrl, type: "popup", width: 430, height: 420 });
  });

  document.getElementById("addVersionBtn").addEventListener("click", () => {
    if (!requirePro(txt("Multi-Versi Teks (A-E)", "Multi-Version Text (A-E)"))) return;
    if (state.versions.length >= 5) return;
    state.versions.push(state.versions[0] || "");
    state.activeVersionIdx = state.versions.length - 1;
    saveDraft();
    renderComposer();
  });

  document.getElementById("postBodyInput").addEventListener("input", (e) => {
    state.versions[state.activeVersionIdx] = e.target.value;
    saveDraft();
    renderComposerMeta();
  });

  document.querySelectorAll(".tool-btn[data-fmt]").forEach((btn) => {
    btn.addEventListener("click", () => applyTextFormat(btn.dataset.fmt));
  });

  document.getElementById("togglePreviewBtn").addEventListener("click", () => {
    state.previewOpen = !state.previewOpen;
    renderPreview();
  });
  document.getElementById("shufflePreviewBtn").addEventListener("click", renderPreview);

  document.getElementById("pauseResumeBtn").addEventListener("click", async () => {
    const { isPostingInProgress } = await chrome.storage.local.get("isPostingInProgress");
    if (isPostingInProgress === "paused") {
      await chrome.runtime.sendMessage({ action: "resumePosting" });
    } else {
      await chrome.runtime.sendMessage({ action: "pausePosting" });
    }
  });

  document.getElementById("stopCampaignBtn").addEventListener("click", async () => {
    await chrome.runtime.sendMessage({ action: "stopPosting" });
  });

  document.getElementById("toggleSchedulerBtn").addEventListener("click", async () => {
    state.schedulerPaused = !state.schedulerPaused;
    await chrome.runtime.sendMessage({ action: "toggleSchedulerPaused", paused: state.schedulerPaused });
    renderQueueTab();
  });

  document.getElementById("emptyScheduleCta").addEventListener("click", () => switchTab("create"));

  document.getElementById("missedOpenQueueBtn").addEventListener("click", async () => {
    await chrome.runtime.sendMessage({ action: "clearMissedBadge" });
    document.getElementById("missedBanner").hidden = true;
    switchTab("scheduled");
  });

  document.getElementById("missedDismissBtn").addEventListener("click", async () => {
    await chrome.runtime.sendMessage({ action: "clearMissedBadge" });
    document.getElementById("missedBanner").hidden = true;
  });

  document.querySelectorAll("[data-hist-mode]").forEach((b) => {
    b.addEventListener("click", () => {
      document.querySelectorAll("[data-hist-mode]").forEach((x) => x.classList.remove("is-active"));
      b.classList.add("is-active");
      state.historyMode = b.dataset.histMode;
      renderHistoryView();
    });
  });

  document.querySelectorAll("[data-hist-filter]").forEach((b) => {
    b.addEventListener("click", () => {
      document.querySelectorAll("[data-hist-filter]").forEach((x) => x.classList.remove("is-active"));
      b.classList.add("is-active");
      state.historyFilter = b.dataset.histFilter;
      renderHistoryView();
    });
  });

  document.getElementById("exportCsvBtn").addEventListener("click", () => {
    if (!requirePro(txt("Ekspor Riwayat CSV", "Export History CSV"))) return;
    const rows = ["RunStarted,Group,Status,PostURL,Error"];
    for (const run of state.postHistory) {
      for (const g of run.groups || []) {
        rows.push([
          new Date(run.startedAt).toISOString(),
          `"${String(g.name || g.url).replace(/"/g, '""')}"`,
          g.status,
          `"${String(g.postUrl || "").replace(/"/g, '""')}"`,
          `"${String(g.error || "").replace(/"/g, '""')}"`
        ].join(","));
      }
    }
    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `relaypost-history-${Date.now()}.csv`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
      a.remove();
    }, 1000);
  });

  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area !== "local") return;
    if (changes.campaignProgress) {
      state.activeCampaignProgress = changes.campaignProgress.newValue || null;
      renderProgressCard(changes.campaignProgress.newValue);
      if (state.activeTab === "scheduled") renderQueueTab();
    }
    if (changes.relayDraft && changes.relayDraft.newValue) {
      const nextIds = changes.relayDraft.newValue.imageIds || [];
      if (JSON.stringify(nextIds) !== JSON.stringify(state.imageIds)) {
        state.imageIds = nextIds;
        await refreshMediaThumbs();
        renderMediaList();
        renderPreview();
      }
    }
    if (changes.scheduledPosts) {
      state.scheduledPosts = changes.scheduledPosts.newValue || [];
      renderQueueBadge();
      if (state.activeTab === "scheduled") renderQueueTab();
      chrome.storage.local.get("_missedSchedules").then((d) => renderMissedBanner(d._missedSchedules));
    }
    if (changes._missedSchedules) {
      renderMissedBanner(changes._missedSchedules.newValue);
    }
  });

  const licenseBtn = document.getElementById("licenseBtn");
  if (licenseBtn) {
    licenseBtn.addEventListener("click", () => openLicenseModal());
  }

  const addNewSchedBtn = document.getElementById("addNewScheduleBtn");
  if (addNewSchedBtn) {
    addNewSchedBtn.addEventListener("click", () => openScheduleModal(null, true));
  }

  const importSchedBtn = document.getElementById("importScheduleCsvBtn");
  if (importSchedBtn) {
    importSchedBtn.addEventListener("click", openBulkScheduleCsvModal);
  }

  (async function boot() {
    const bootParams = new URLSearchParams(location.search);
    if (bootParams.get("view") === "tab") {
      document.documentElement.dataset.view = "tab";
    }
    if (window.RelayIcons) window.RelayIcons.applyIcons(document);
    await loadAllState();
    await refreshLicenseState();
    renderComposer();
    await refreshFbStatus();
    const { isPostingInProgress } = await chrome.storage.local.get("isPostingInProgress");
    if (isPostingInProgress !== "started" && isPostingInProgress !== "paused") {
      chrome.runtime.sendMessage({ action: "clearToolbarBadge" }).catch(() => {});
    }
    if (SHARE_TOKEN) {
      await initShareSheetMode();
    } else if (bootParams.get("open") === "bulk-csv") {
      switchTab("scheduled");
      openBulkScheduleCsvModal();
    }
  })();
})();
