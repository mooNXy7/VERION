/* VERION — site V4 (aluguel do app + checkout Pix + i18n + UI)
   Edite apenas o CONFIG abaixo para trocar a API ou o endereço do chat. */

const CONFIG = {
  apiBase: "https://verion-chat.monteirodelima077.workers.dev",
  chatWs: "wss://verion-chat.monteirodelima077.workers.dev/api/ws",
};

const PLANS = {
  "24h": { id: "24h", days: 1, priceCents: 1990 },
  "7d": { id: "7d", days: 7, priceCents: 3990 },
  "30d": { id: "30d", days: 30, priceCents: 6990 },
};

(function () {
  "use strict";

  const I18N = window.VERION_I18N;
  const t = (key, vars) => (I18N ? I18N.t(key, vars) : key);
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  window.VERION_CONFIG = CONFIG;

  const ano = $("#ano");
  if (ano) ano.textContent = String(new Date().getFullYear());

  // ---------- modal helpers ----------
  const overlays = () => $$(".modal-overlay");
  function syncBodyLock() {
    const anyOpen = overlays().some((m) => !m.hidden);
    document.body.classList.toggle("modal-open", anyOpen);
  }

  // ---------- header ----------
  const header = $(".site-header");
  const progress = $("#scrollProgress");
  const onScroll = () => {
    if (header) header.classList.toggle("scrolled", window.scrollY > 12);
    if (progress) {
      const doc = document.documentElement;
      const max = doc.scrollHeight - window.innerHeight;
      const pct = max > 0 ? Math.min(100, Math.max(0, (window.scrollY / max) * 100)) : 0;
      progress.style.width = pct + "%";
    }
  };
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll, { passive: true });

  // ---------- menu mobile ----------
  const toggle = $("#navToggle");
  const nav = $("#nav");
  const closeNav = () => {
    if (!nav || !toggle) return;
    nav.classList.remove("open");
    toggle.classList.remove("open");
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-label", t("nav.menu"));
  };
  if (toggle && nav) {
    toggle.addEventListener("click", () => {
      const open = !nav.classList.contains("open");
      nav.classList.toggle("open", open);
      toggle.classList.toggle("open", open);
      toggle.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-label", open ? t("nav.menuClose") : t("nav.menu"));
    });
    $$("a, button", nav).forEach((el) => el.addEventListener("click", closeNav));
    document.addEventListener("click", (e) => {
      if (!nav.contains(e.target) && !toggle.contains(e.target)) closeNav();
    });
  }

  // ---------- configurações (idioma + termos) ----------
  const settingsBtn = $("#settingsBtn");
  const settingsPanel = $("#settingsPanel");
  const settingsClose = $("#settingsClose");
  function setSettings(open) {
    if (!settingsPanel || !settingsBtn) return;
    settingsPanel.hidden = !open;
    settingsBtn.setAttribute("aria-expanded", String(open));
  }
  if (settingsBtn && settingsPanel) {
    settingsBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      setSettings(settingsPanel.hidden);
    });
    if (settingsClose) settingsClose.addEventListener("click", () => setSettings(false));
    document.addEventListener("click", (e) => {
      if (!settingsPanel.hidden && !settingsPanel.contains(e.target) && !settingsBtn.contains(e.target)) {
        setSettings(false);
      }
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !settingsPanel.hidden) setSettings(false);
    });
  }

  // ---------- idiomas ----------
  function bindLangButtons() {
    $$("[data-lang]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const lang = btn.getAttribute("data-lang");
        if (I18N && lang) I18N.setLang(lang);
      });
    });
  }
  bindLangButtons();
  if (I18N) {
    I18N.onChange(() => {
      if (toggle && nav) {
        toggle.setAttribute("aria-label", nav.classList.contains("open") ? t("nav.menuClose") : t("nav.menu"));
      }
      refreshDynamicText();
      positionBlob(currentLink || hoverLink);
    });
  }

  // ---------- bolha líquida do menu + seção ativa ----------
  const navLinks = $$(".nav > a");
  const navBlob = $("#navBlob");
  let hoverLink = null;
  let currentLink = null;
  let blobRaf = 0;

  function positionBlob(link) {
    if (!navBlob || !link) {
      if (navBlob) navBlob.classList.remove("on");
      return;
    }
    if (window.innerWidth <= 760) { navBlob.classList.remove("on"); return; }
    cancelAnimationFrame(blobRaf);
    blobRaf = requestAnimationFrame(() => {
      navBlob.style.left = link.offsetLeft + "px";
      navBlob.style.width = link.offsetWidth + "px";
      navBlob.classList.add("on");
    });
  }
  navLinks.forEach((link) => {
    link.addEventListener("mouseenter", () => { hoverLink = link; positionBlob(link); });
    link.addEventListener("focus", () => { hoverLink = link; positionBlob(link); });
    link.addEventListener("blur", () => { hoverLink = null; positionBlob(currentLink); });
  });
  if (nav) {
    nav.addEventListener("mouseleave", () => { hoverLink = null; positionBlob(currentLink); });
  }

  const sectionMap = {};
  navLinks.forEach((link) => {
    const id = (link.getAttribute("href") || "").replace("#", "");
    if (id && document.getElementById(id)) sectionMap[id] = link;
  });
  if ("IntersectionObserver" in window && Object.keys(sectionMap).length) {
    const spy = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const link = sectionMap[entry.target.id];
        if (!link) return;
        navLinks.forEach((l) => l.classList.toggle("current", l === link));
        currentLink = link;
        if (!hoverLink) positionBlob(link);
      });
    }, { rootMargin: "-42% 0px -52% 0px", threshold: 0 });
    Object.keys(sectionMap).forEach((id) => spy.observe(document.getElementById(id)));
  }
  window.addEventListener("resize", () => positionBlob(hoverLink || currentLink), { passive: true });

  // ---------- reveal ao rolar (variações progressivas) ----------
  const revealSel = ".reveal, .reveal-left, .reveal-right, .reveal-scale";
  const reveals = $$(revealSel + ":not(.visible)");
  if ("IntersectionObserver" in window && reveals.length) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("visible");
        io.unobserve(entry.target);
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
    reveals.forEach((el, i) => {
      el.style.transitionDelay = Math.min(i % 4, 3) * 70 + "ms";
      io.observe(el);
    });
  } else {
    reveals.forEach((el) => el.classList.add("visible"));
  }

  // ---------- contadores ----------
  const counters = $$("[data-count]");
  const animateCount = (el) => {
    const target = Number(el.dataset.count || 0);
    const suffix = el.dataset.suffix || "";
    const duration = 1200;
    const start = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(target * eased) + suffix;
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  if ("IntersectionObserver" in window && counters.length) {
    const co = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        animateCount(entry.target);
        co.unobserve(entry.target);
      });
    }, { threshold: 0.4 });
    counters.forEach((el) => {
      el.textContent = "0";
      co.observe(el);
    });
  } else {
    counters.forEach((el) => {
      el.textContent = el.dataset.count + (el.dataset.suffix || "");
    });
  }

  // ---------- accordion ----------
  const items = $$(".faq-list details");
  items.forEach((d) => {
    d.addEventListener("toggle", () => {
      if (!d.open) return;
      items.forEach((other) => { if (other !== d) other.open = false; });
    });
  });

  // ---------- demonstração 3D do app (3 estados progressivos) ----------
  const phone = $("#phoneDemo");
  const modesWrap = $("#phoneModes");
  const modes = $$(".mode", modesWrap || document);
  let modeIdx = 0;
  let modeTimer = null;
  const setMode = (idx, restartTimer) => {
    if (!phone) return;
    modeIdx = idx;
    phone.setAttribute("data-mode", String(idx));
    modes.forEach((m, i) => m.classList.toggle("active", i === idx));
    if (restartTimer) {
      if (modeTimer) clearInterval(modeTimer);
      if (!reduceMotion) {
        modeTimer = setInterval(() => setMode((modeIdx + 1) % 3, false), 4200);
      }
    }
  };
  if (phone && modes.length) {
    modes.forEach((btn) => {
      btn.addEventListener("click", () => setMode(Number(btn.dataset.mode) || 0, true));
    });
    setMode(0, true);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        if (modeTimer) { clearInterval(modeTimer); modeTimer = null; }
      } else if (!modeTimer && !reduceMotion) {
        setMode(modeIdx, true);
      }
    });
  }

  // ---------- paralaxe suave no celular ----------
  const stage = $("#phoneStage");
  const finePointer = window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  if (phone && stage && finePointer && !reduceMotion) {
    stage.addEventListener("pointermove", (e) => {
      const r = stage.getBoundingClientRect();
      const mx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width - 0.5) * 2));
      const my = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height - 0.5) * 2));
      phone.style.setProperty("--mx", mx.toFixed(3));
      phone.style.setProperty("--my", my.toFixed(3));
    });
    stage.addEventListener("pointerleave", () => {
      phone.style.setProperty("--mx", "0");
      phone.style.setProperty("--my", "0");
    });
  }

  // ---------- inclinação 3D dos cartões ----------
  if (finePointer && !reduceMotion) {
    $$(".tilt").forEach((el) => {
      el.addEventListener("pointermove", (e) => {
        const r = el.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width - 0.5;
        const py = (e.clientY - r.top) / r.height - 0.5;
        el.style.transform = "perspective(900px) rotateY(" + (px * 8).toFixed(2) + "deg) rotateX(" +
          (-py * 8).toFixed(2) + "deg) translateY(-4px)";
      });
      el.addEventListener("pointerleave", () => { el.style.transform = ""; });
    });
  }

  // ---------- boas-vindas e termos ----------
  const WELCOME_KEY = "verion_terms_ok_v1";
  const welcomeModal = $("#welcomeModal");
  const welcomeOk = $("#welcomeOk");
  const welcomeTerms = $("#welcomeTerms");
  const termsModal = $("#termsModal");
  const termsClose = $("#termsClose");
  const termsClose2 = $("#termsClose2");

  function openTerms() {
    if (!termsModal) return;
    setSettings(false);
    termsModal.hidden = false;
    syncBodyLock();
    if (termsClose) termsClose.focus();
  }
  function closeTerms() {
    if (!termsModal) return;
    termsModal.hidden = true;
    syncBodyLock();
  }
  $$("[data-open-terms]").forEach((btn) => btn.addEventListener("click", openTerms));
  if (termsClose) termsClose.addEventListener("click", closeTerms);
  if (termsClose2) termsClose2.addEventListener("click", closeTerms);
  if (termsModal) {
    termsModal.addEventListener("click", (e) => { if (e.target === termsModal) closeTerms(); });
  }

  function closeWelcome(accepted) {
    if (!welcomeModal) return;
    welcomeModal.hidden = true;
    if (accepted) {
      try { localStorage.setItem(WELCOME_KEY, "1"); } catch (_) {}
    }
    syncBodyLock();
  }
  if (welcomeModal) {
    let accepted = false;
    try { accepted = localStorage.getItem(WELCOME_KEY) === "1"; } catch (_) {}
    if (!accepted) {
      welcomeModal.hidden = false;
      syncBodyLock();
    }
    if (welcomeOk) welcomeOk.addEventListener("click", () => closeWelcome(true));
    if (welcomeTerms) welcomeTerms.addEventListener("click", openTerms);
  }

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (termsModal && !termsModal.hidden) { closeTerms(); return; }
    const checkoutModal = $("#checkoutModal");
    if (checkoutModal && !checkoutModal.hidden) { closeCheckout(); return; }
    if (settingsPanel && !settingsPanel.hidden) setSettings(false);
  });

  // ---------- utilidades ----------
  const brl = (cents) => "R$ " + (Number(cents || 0) / 100).toFixed(2).replace(".", ",");
  const DEVICE_RE = /^VN-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$/;

  async function copyText(text, btn) {
    const done = () => {
      if (!btn) return;
      const old = btn.getAttribute("data-label") || btn.textContent;
      btn.setAttribute("data-label", old);
      btn.textContent = t("co.copied");
      setTimeout(() => { btn.textContent = btn.getAttribute("data-label") || old; }, 1600);
    };
    try {
      await navigator.clipboard.writeText(text);
      done();
    } catch (_) {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
        done();
      } catch (_) {}
    }
  }

  function drawQr(canvas, text) {
    if (!canvas || typeof window.qrcode !== "function") return false;
    try {
      let qr = null;
      for (let type = 0; type <= 40; type++) {
        try {
          qr = window.qrcode(type, "M");
          qr.addData(text);
          qr.make();
          break;
        } catch (_) { qr = null; }
      }
      if (!qr) return false;
      const count = qr.getModuleCount();
      const size = canvas.width;
      const margin = Math.round(size * 0.07);
      const usable = size - margin * 2;
      const cell = usable / count;
      const offset = margin;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, size, size);
      ctx.fillStyle = "#05101f";
      for (let r = 0; r < count; r++) {
        for (let c = 0; c < count; c++) {
          if (qr.isDark(r, c)) {
            ctx.fillRect(offset + c * cell, offset + r * cell, Math.ceil(cell), Math.ceil(cell));
          }
        }
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  // ---------- checkout ----------
  const modal = $("#checkoutModal");
  const step1 = $("#coStep1");
  const step2 = $("#coStep2");
  const step3 = $("#coStep3");
  const elPlan = $("#coPlanSummary");
  const elDevice = $("#coDevice");
  const elName = $("#coName");
  const elError = $("#coError");
  const elError2 = $("#coError2");
  const payBtn = $("#coPayBtn");
  const pixCode = $("#coPixCode");
  const qrImg = $("#coQrImg");
  const qrCanvas = $("#coQrCanvas");
  const amountEl = $("#coAmount");
  const statusText = $("#coStatusText");
  const licenseInput = $("#coLicense");
  const paidHint = $("#coPaidHint");

  let currentPlan = null;
  let currentOrder = null;
  let pollTimer = null;
  let pollStarted = 0;
  let statusTimedOut = false;

  function stopPoll() {
    if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
  }

  function showStep(n) {
    if (step1) step1.hidden = n !== 1;
    if (step2) step2.hidden = n !== 2;
    if (step3) step3.hidden = n !== 3;
  }

  function planSummary() {
    if (!currentPlan) return "";
    return t("co.planSuffix", { plan: I18N ? I18N.planName(currentPlan.id) : currentPlan.id, price: brl(currentPlan.priceCents) });
  }

  function paidHintText(order, license) {
    if (!order) return "";
    return license
      ? t("co.paidWithLic", { device: order.device })
      : t("co.paidNoLic", { device: order.device });
  }

  function refreshDynamicText() {
    if (!payBtn || !modal) return;
    if (!modal.hidden && currentPlan) {
      if (elPlan) elPlan.textContent = planSummary();
      if (step1 && !step1.hidden) payBtn.textContent = payBtn.disabled ? t("co.payBusy") : t("co.pay");
      if (step2 && !step2.hidden && statusText) {
        statusText.textContent = statusTimedOut ? t("co.timeout") : t("co.waiting");
      }
      if (step3 && !step3.hidden && paidHint && currentOrder) {
        paidHint.textContent = paidHintText(currentOrder, licenseInput ? licenseInput.value : "");
      }
    }
  }

  function openCheckout(planId) {
    const plan = PLANS[planId];
    if (!plan || !modal) return;
    currentPlan = plan;
    currentOrder = null;
    statusTimedOut = false;
    stopPoll();
    if (elError) elError.textContent = "";
    if (elError2) elError2.textContent = "";
    if (elPlan) elPlan.textContent = planSummary();
    if (payBtn) {
      payBtn.disabled = false;
      payBtn.textContent = t("co.pay");
    }
    if (elDevice) elDevice.value = savedDevice();
    if (elName) elName.value = localStorage.getItem("verion_name") || "";
    showStep(1);
    modal.hidden = false;
    syncBodyLock();
    setSettings(false);
    setTimeout(() => { if (elDevice && !elDevice.value) elDevice.focus(); }, 60);
  }

  function closeCheckout() {
    if (!modal) return;
    stopPoll();
    modal.hidden = true;
    syncBodyLock();
    currentPlan = null;
    currentOrder = null;
  }

  function savedDevice() {
    const params = new URLSearchParams(location.search);
    const fromUrl = (params.get("device") || "").toUpperCase();
    if (DEVICE_RE.test(fromUrl)) {
      localStorage.setItem("verion_device", fromUrl);
      return fromUrl;
    }
    return localStorage.getItem("verion_device") || "";
  }

  async function apiFetch(path, options) {
    const res = await fetch(CONFIG.apiBase + path, Object.assign({
      headers: { "content-type": "application/json" },
    }, options || {}));
    let data = {};
    try { data = await res.json(); } catch (_) {}
    return { ok: res.ok, status: res.status, data };
  }

  async function createOrder() {
    if (!currentPlan || !payBtn) return;
    const device = (elDevice ? elDevice.value : "").trim().toUpperCase();
    const name = (elName ? elName.value : "").trim();
    if (elError) elError.textContent = "";
    if (!DEVICE_RE.test(device)) {
      if (elError) elError.textContent = t("co.errDevice");
      if (elDevice) elDevice.focus();
      return;
    }
    localStorage.setItem("verion_device", device);
    if (name) localStorage.setItem("verion_name", name);
    payBtn.disabled = true;
    payBtn.textContent = t("co.payBusy");
    try {
      const { ok, data } = await apiFetch("/api/orders", {
        method: "POST",
        body: JSON.stringify({ plan: currentPlan.id, device, name }),
      });
      if (!ok || !data.order) {
        const msg = data.error === "invalid_device" ? t("co.errDevice")
          : data.error === "payment_unavailable" ? t("co.errUnavailable")
          : t("co.errGeneric");
        throw new Error(msg);
      }
      currentOrder = data.order;
      renderPix(data.order);
      showStep(2);
      startPoll();
    } catch (err) {
      if (elError) elError.textContent = err.message || t("co.errFail");
    } finally {
      payBtn.disabled = false;
      payBtn.textContent = t("co.pay");
    }
  }

  function renderPix(order) {
    statusTimedOut = false;
    if (amountEl) amountEl.textContent = brl(order.amountCents);
    if (pixCode) pixCode.value = order.pixCode || "";
    const code = order.pixCode || "";
    if (order.qrBase64 && qrImg) {
      qrImg.src = "data:image/png;base64," + order.qrBase64;
      qrImg.hidden = false;
      if (qrCanvas) qrCanvas.style.display = "none";
    } else if (qrCanvas) {
      if (qrImg) qrImg.hidden = true;
      qrCanvas.style.display = "block";
      if (!drawQr(qrCanvas, code)) qrCanvas.style.display = "none";
    }
    if (statusText) statusText.textContent = t("co.waiting");
  }

  function startPoll() {
    stopPoll();
    pollStarted = Date.now();
    const tick = async () => {
      if (!modal || modal.hidden || !currentOrder) return;
      if (Date.now() - pollStarted > 30 * 60 * 1000) {
        statusTimedOut = true;
        if (statusText) statusText.textContent = t("co.timeout");
        return;
      }
      try {
        const { ok, data } = await apiFetch("/api/orders/" + encodeURIComponent(currentOrder.id));
        if (ok && data.order && data.order.status === "paid") {
          onPaid(data.order, data.license);
          return;
        }
      } catch (_) {}
      pollTimer = setTimeout(tick, 4000);
    };
    pollTimer = setTimeout(tick, 2500);
  }

  function onPaid(order, license) {
    stopPoll();
    if (licenseInput) licenseInput.value = license || "";
    if (paidHint) paidHint.textContent = paidHintText(order, license);
    showStep(3);
  }

  $$("[data-buy]").forEach((btn) => {
    btn.addEventListener("click", () => openCheckout(btn.dataset.buy));
  });
  if (payBtn) payBtn.addEventListener("click", createOrder);
  if (elDevice) {
    elDevice.addEventListener("input", () => {
      elDevice.value = elDevice.value.toUpperCase();
    });
  }
  const coClose = $("#coClose");
  if (coClose) coClose.addEventListener("click", closeCheckout);
  if (modal) {
    modal.addEventListener("click", (e) => { if (e.target === modal) closeCheckout(); });
  }
  const copyPix = $("#coCopyPix");
  if (copyPix) copyPix.addEventListener("click", () => copyText(pixCode ? pixCode.value : "", copyPix));
  const copyLic = $("#coCopyLic");
  if (copyLic) copyLic.addEventListener("click", () => copyText(licenseInput ? licenseInput.value : "", copyLic));

  // Se o app abriu o site com ?device=..., já deixa o código salvo.
  if (savedDevice()) localStorage.setItem("verion_device", savedDevice());
})();
