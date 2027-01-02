/* VERION — site V3 (aluguel do app + checkout Pix)
   Edite apenas o CONFIG abaixo para trocar a API ou o endereço do chat. */

const CONFIG = {
  apiBase: "https://verion-chat.monteirodelima077.workers.dev",
  chatWs: "wss://verion-chat.monteirodelima077.workers.dev/api/ws",
};

const PLANS = {
  "24h": { id: "24h", name: "Licença 24 horas", days: 1, priceCents: 1990 },
  "7d": { id: "7d", name: "Licença 7 dias", days: 7, priceCents: 3990 },
  "30d": { id: "30d", name: "Licença 30 dias", days: 30, priceCents: 6990 },
};

(function () {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  window.VERION_CONFIG = CONFIG;

  const ano = $("#ano");
  if (ano) ano.textContent = String(new Date().getFullYear());

  // ---------- header ----------
  const header = $(".site-header");
  const onScroll = () => {
    if (!header) return;
    header.classList.toggle("scrolled", window.scrollY > 12);
  };
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });

  // ---------- menu mobile ----------
  const toggle = $("#navToggle");
  const nav = $("#nav");
  if (toggle && nav) {
    const close = () => {
      nav.classList.remove("open");
      toggle.classList.remove("open");
      toggle.setAttribute("aria-expanded", "false");
      toggle.setAttribute("aria-label", "Abrir menu");
    };
    toggle.addEventListener("click", () => {
      const open = !nav.classList.contains("open");
      nav.classList.toggle("open", open);
      toggle.classList.toggle("open", open);
      toggle.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-label", open ? "Fechar menu" : "Abrir menu");
    });
    $$("a, button", nav).forEach((el) => el.addEventListener("click", close));
    document.addEventListener("click", (e) => {
      if (!nav.contains(e.target) && !toggle.contains(e.target)) close();
    });
  }

  // ---------- reveal ao rolar ----------
  const reveals = $$(".reveal:not(.visible)");
  if ("IntersectionObserver" in window && reveals.length) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("visible");
        io.unobserve(entry.target);
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
    reveals.forEach((el, i) => {
      el.style.transitionDelay = Math.min(i % 4, 3) * 60 + "ms";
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

  // ---------- accordion: mantém um aberto por vez ----------
  const items = $$(".faq-list details");
  items.forEach((d) => {
    d.addEventListener("toggle", () => {
      if (!d.open) return;
      items.forEach((other) => { if (other !== d) other.open = false; });
    });
  });

  // ---------- utilidades ----------
  const brl = (cents) => "R$ " + (Number(cents || 0) / 100).toFixed(2).replace(".", ",");
  const DEVICE_RE = /^VN-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$/;

  async function copyText(text, btn) {
    const done = () => {
      if (!btn) return;
      const old = btn.textContent;
      btn.textContent = "Copiado";
      setTimeout(() => { btn.textContent = old; }, 1600);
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

  function stopPoll() {
    if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
  }

  function showStep(n) {
    if (step1) step1.hidden = n !== 1;
    if (step2) step2.hidden = n !== 2;
    if (step3) step3.hidden = n !== 3;
  }

  function openCheckout(planId) {
    const plan = PLANS[planId];
    if (!plan || !modal) return;
    currentPlan = plan;
    currentOrder = null;
    stopPoll();
    if (elError) elError.textContent = "";
    if (elError2) elError2.textContent = "";
    if (elPlan) elPlan.textContent = plan.name + " — " + brl(plan.priceCents);
    if (payBtn) {
      payBtn.disabled = false;
      payBtn.textContent = "Gerar Pix";
    }
    if (elDevice) elDevice.value = savedDevice();
    if (elName) elName.value = localStorage.getItem("verion_name") || "";
    showStep(1);
    modal.hidden = false;
    document.body.classList.add("modal-open");
    setTimeout(() => { if (elDevice && !elDevice.value) elDevice.focus(); }, 60);
  }

  function closeCheckout() {
    if (!modal) return;
    stopPoll();
    modal.hidden = true;
    document.body.classList.remove("modal-open");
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
      if (elError) elError.textContent = "Código inválido. Copie o código VN-XXXX-XXXX-XXXX-XXXX mostrado no app.";
      if (elDevice) elDevice.focus();
      return;
    }
    localStorage.setItem("verion_device", device);
    if (name) localStorage.setItem("verion_name", name);
    payBtn.disabled = true;
    payBtn.textContent = "Gerando Pix…";
    try {
      const { ok, data } = await apiFetch("/api/orders", {
        method: "POST",
        body: JSON.stringify({ plan: currentPlan.id, device, name }),
      });
      if (!ok || !data.order) {
        const msg = data.error === "invalid_device" ? "Código do aparelho inválido."
          : data.error === "payment_unavailable" ? "O pagamento Pix está temporariamente indisponível. Fale com a gente no chat do site."
          : "Não foi possível gerar o Pix agora. Tente de novo em instantes.";
        throw new Error(msg);
      }
      currentOrder = data.order;
      renderPix(data.order);
      showStep(2);
      startPoll();
    } catch (err) {
      if (elError) elError.textContent = err.message || "Falha ao gerar o Pix.";
    } finally {
      payBtn.disabled = false;
      payBtn.textContent = "Gerar Pix";
    }
  }

  function renderPix(order) {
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
    if (statusText) statusText.textContent = "Aguardando pagamento…";
  }

  function startPoll() {
    stopPoll();
    pollStarted = Date.now();
    const tick = async () => {
      if (!modal || modal.hidden || !currentOrder) return;
      if (Date.now() - pollStarted > 30 * 60 * 1000) {
        if (statusText) statusText.textContent = "Tempo esgotado. Gere um novo Pix ou fale no chat.";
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
    if (paidHint) {
      paidHint.textContent = license
        ? "Abra o app no celular de código " + order.device + " e toque em “Já paguei — verificar agora”. Ele ativa sozinho. Ou copie o código abaixo e cole no app."
        : "Pagamento confirmado. Abra o app no celular de código " + order.device + " e toque em “Já paguei — verificar agora”.";
    }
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
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && modal && !modal.hidden) closeCheckout();
  });
  const copyPix = $("#coCopyPix");
  if (copyPix) copyPix.addEventListener("click", () => copyText(pixCode ? pixCode.value : "", copyPix));
  const copyLic = $("#coCopyLic");
  if (copyLic) copyLic.addEventListener("click", () => copyText(licenseInput ? licenseInput.value : "", copyLic));

  // Se o app abriu o site com ?device=..., já deixa o código salvo.
  if (savedDevice()) localStorage.setItem("verion_device", savedDevice());
})();
