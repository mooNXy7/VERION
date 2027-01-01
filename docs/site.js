/* VERION — site V1
   Edite apenas o CONFIG abaixo para trocar contato, horário e endereço. */

const CONFIG = {
  // Número no formato internacional, só dígitos: 55 + DDD + número (ex.: "5592900000000")
  whatsapp: "5500000000000",
  whatsappMessage: "Olá! Vim pelo site da VERION e gostaria de um orçamento.",
  email: "contato@verion.com.br",
  hours: "Seg a Sex, 9h–18h · Sáb, 9h–13h",
  address: "Atendimento presencial e por envio",
  instagram: "", // ex.: "https://instagram.com/seu_perfil" (opcional)
};

(function () {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  // ---------- contato dinâmico ----------
  const waHref = "https://wa.me/" + CONFIG.whatsapp +
    (CONFIG.whatsappMessage ? "?text=" + encodeURIComponent(CONFIG.whatsappMessage) : "");

  $$("[data-whatsapp]").forEach((el) => {
    el.setAttribute("href", waHref);
    el.setAttribute("target", "_blank");
    el.setAttribute("rel", "noopener");
  });
  $$("[data-email]").forEach((el) => {
    el.setAttribute("href", "mailto:" + CONFIG.email);
    if (el.textContent.trim().toLowerCase() === "prefiro e-mail") {
      el.textContent = "Prefiro e-mail";
    }
  });
  $$("[data-hours]").forEach((el) => { el.textContent = CONFIG.hours; });
  $$("[data-address]").forEach((el) => { el.textContent = CONFIG.address; });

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
    $$("a", nav).forEach((a) => a.addEventListener("click", close));
    document.addEventListener("click", (e) => {
      if (!nav.contains(e.target) && !toggle.contains(e.target)) close();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") close();
    });
  }

  // ---------- reveal ao rolar ----------
  const reveals = $$(".reveal");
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
})();
