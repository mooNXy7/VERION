/* VERION — painel: pedidos Pix, licenças e revogação */
(function () {
  "use strict";

  const API = "https://verion-chat.monteirodelima077.workers.dev";
  const KEY = "verion_admin_token";
  const $ = (s) => document.querySelector(s);
  const DEVICE_RE = /^VN-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$/;

  const tabChats = $("#tabChats");
  const tabOrders = $("#tabOrders");
  const tabLicenses = $("#tabLicenses");
  const convsPane = $("#convsPane");
  const ordersPane = $("#ordersPane");
  const licensesPane = $("#licensesPane");
  const orderList = $("#orderList");
  const licList = $("#licList");
  const ordersView = $("#ordersView");
  const licsView = $("#licsView");
  const chatHead = $("#chatHead");
  const threadEl = $("#thread");
  const replyForm = $("#replyForm");
  const badge = $("#ordersBadge");
  const appEl = $("#app");
  const searchEl = $("#orderSearch");
  const chipsEl = $("#orderChips");

  let orders = [];
  let licenses = [];
  let selectedOrderId = null;
  let selectedLicenseDevice = null;
  let filter = "all";
  let searchText = "";
  let tab = "chats";
  let loading = false;
  let lastError = "";
  let ordersBuilt = false;
  let licsBuilt = false;
  let orderDetailKey = "";
  let licDetailKey = "";

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;",
  }[c]));

  const brl = (cents) => "R$ " + (Number(cents || 0) / 100).toFixed(2).replace(".", ",");

  const fmt = (ts) => {
    if (!ts) return "—";
    const d = new Date(ts);
    return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) + " " +
      d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  };

  const daysLeft = (exp) => Math.ceil((Number(exp || 0) * 1000 - Date.now()) / 86400000);
  const isLicenseActive = (lic) => Boolean(lic && Number(lic.exp || 0) * 1000 > Date.now());

  function token() { return localStorage.getItem(KEY) || ""; }

  async function api(path, method, body) {
    const t = token();
    if (!t) return { ok: false, status: 401, data: {} };
    try {
      const res = await fetch(API + path, {
        method: method || "GET",
        headers: { authorization: "Bearer " + t, "content-type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
      let data = {};
      try { data = await res.json(); } catch (_) {}
      return { ok: res.ok, status: res.status, data };
    } catch (_) {
      return { ok: false, status: 0, data: {} };
    }
  }

  async function copyText(text, btn, label) {
    try {
      await navigator.clipboard.writeText(text);
      if (btn) {
        btn.textContent = "Copiado";
        setTimeout(() => { btn.textContent = label; }, 1500);
      }
    } catch (_) {}
  }

  function orderState(o) {
    if (o.revokedAt) return "revoked";
    if (o.status !== "paid") return "pending";
    if (o.expiresAt && Number(o.expiresAt) * 1000 <= Date.now()) return "expired";
    return "paid";
  }

  function licenseFor(device) {
    return licenses.find((l) => l.device === device) || null;
  }

  // ------------------------------------------------------------ tabs

  function setTab(next) {
    tab = next;
    const isChats = tab === "chats";
    const isOrders = tab === "orders";
    const isLics = tab === "licenses";

    tabChats.classList.toggle("active", isChats);
    tabOrders.classList.toggle("active", isOrders);
    tabLicenses.classList.toggle("active", isLics);

    convsPane.hidden = !isChats;
    chatHead.hidden = !isChats;
    threadEl.hidden = !isChats;
    replyForm.hidden = !isChats;

    ordersPane.hidden = !isOrders;
    ordersView.hidden = !isOrders;
    licensesPane.hidden = !isLics;
    licsView.hidden = !isLics;

    if (isOrders) {
      buildOrdersView();
      renderOrderList();
      renderOrderDetail();
      loadNow();
    } else if (isLics) {
      buildLicsView();
      renderLicList();
      renderLicDetail();
      loadNow();
    }
  }

  // ------------------------------------------------------------ data

  async function loadNow() {
    if (!appEl || appEl.hidden || !token()) return;
    if (loading) return;
    loading = true;
    try {
      const [oRes, lRes] = await Promise.all([
        api("/api/admin/orders"),
        api("/api/admin/licenses"),
      ]);
      if (oRes.ok) orders = Array.isArray(oRes.data.orders) ? oRes.data.orders : [];
      if (lRes.ok) licenses = Array.isArray(lRes.data.licenses) ? lRes.data.licenses : [];
      if (oRes.status === 401 || lRes.status === 401) lastError = "unauthorized";
      else if (!oRes.ok && !lRes.ok) lastError = "offline";
      else lastError = "";

      renderBadge();
      if (tab === "orders") {
        renderOrderList();
        renderOrderDetail();
      } else if (tab === "licenses") {
        renderLicList();
        renderLicDetail();
      }
    } finally {
      loading = false;
    }
  }

  function renderBadge() {
    if (!badge) return;
    const pending = orders.filter((o) => o.status !== "paid").length;
    badge.hidden = pending === 0;
    badge.textContent = pending > 9 ? "9+" : String(pending);
  }

  function setFlash(kind, text, bad) {
    const el = $(kind === "orders" ? "#orderFlash" : "#licFlash");
    if (!el) return;
    if (!text) { el.hidden = true; el.textContent = ""; return; }
    el.hidden = false;
    el.className = "flash" + (bad ? " bad" : "");
    el.textContent = text;
  }

  // ------------------------------------------------------------ orders

  function buildOrdersView() {
    if (ordersBuilt || !ordersView) return;
    ordersBuilt = true;
    ordersView.innerHTML =
      '<div class="order-detail">' +
        '<div class="flash" id="orderFlash" hidden></div>' +
        '<div id="orderDetail"></div>' +
      "</div>";
  }

  function filterOrders() {
    const q = searchText.trim().toLowerCase();
    return orders.filter((o) => {
      const st = orderState(o);
      if (filter === "pending" && st !== "pending") return false;
      if (filter === "paid" && !(st === "paid" || st === "expired")) return false;
      if (filter === "revoked" && st !== "revoked") return false;
      if (!q) return true;
      const hay = [o.id, o.name, o.device, o.planName, o.plan].join(" ").toLowerCase();
      return hay.includes(q);
    });
  }

  function renderOrderList() {
    if (!orderList) return;
    if (!orders.length) {
      orderList.innerHTML = '<div class="empty">' + (lastError === "unauthorized"
        ? "Sessão expirada. Saia e entre de novo com a chave."
        : "Nenhum pedido ainda. Quando alguém gerar um Pix no site, aparece aqui.") + "</div>";
    } else {
      const list = filterOrders().slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      if (!list.length) {
        orderList.innerHTML = '<div class="empty">Nenhum pedido com esse filtro.</div>';
      } else {
        orderList.innerHTML = "";
        list.forEach((o) => {
          const st = orderState(o);
          const div = document.createElement("div");
          div.className = "order" + (o.id === selectedOrderId ? " active" : "");
          const icon = st === "paid" ? "✓" : st === "revoked" ? "×" : st === "expired" ? "!" : "P";
          const cls = st === "paid" ? " paid" : st === "revoked" ? " revoked" : st === "expired" ? " expired" : "";
          div.innerHTML =
            '<div class="ov' + cls + '">' + icon + "</div>" +
            '<div class="order-body">' +
              '<div class="order-top"><span>' + esc(o.name || "Sem nome") + "</span><time>" + fmt(o.createdAt) + "</time></div>" +
              '<div class="order-sub">' + brl(o.amountCents) + " · " + esc(o.planName || o.plan) + "</div>" +
              '<div class="order-sub mono">' + esc(o.device) + "</div>" +
            "</div>";
          div.addEventListener("click", () => {
            selectedOrderId = o.id;
            orderDetailKey = "";
            renderOrderList();
            renderOrderDetail();
          });
          orderList.appendChild(div);
        });
      }
    }
    updateChips();
  }

  function updateChips() {
    if (!chipsEl) return;
    const st = orders.map(orderState);
    const counts = {
      all: orders.length,
      pending: st.filter((x) => x === "pending").length,
      paid: st.filter((x) => x === "paid" || x === "expired").length,
      revoked: st.filter((x) => x === "revoked").length,
    };
    chipsEl.querySelectorAll(".chip").forEach((chip) => {
      const key = chip.dataset.filter;
      chip.classList.toggle("active", key === filter);
      const label = { all: "Todos", pending: "Pendentes", paid: "Pagos", revoked: "Revogados" }[key];
      chip.textContent = label + " (" + counts[key] + ")";
    });
  }

  function renderOrderDetail() {
    const box = $("#orderDetail");
    if (!box) return;
    const o = selectedOrderId ? orders.find((x) => x.id === selectedOrderId) : null;
    if (!o) {
      if (!selectedOrderId) orderDetailKey = "";
      box.innerHTML = '<div class="od-card"><div class="placeholder" style="margin:8px auto">Selecione um pedido na lista ao lado para ver os detalhes, confirmar o Pix ou revogar a licença.</div></div>';
      return;
    }

    const st = orderState(o);
    const lic = licenseFor(o.device);
    const key = JSON.stringify([o.id, o.status, o.revokedAt || 0, o.paidAt || 0, o.expiresAt || 0, o.name, o.device, o.amountCents]) + "|" + (lic ? lic.exp : 0);
    if (key === orderDetailKey) return;
    orderDetailKey = key;

    const pill =
      st === "paid" ? '<span class="pill-status paid">Pago</span>' :
      st === "revoked" ? '<span class="pill-status revoked">Revogado</span>' :
      st === "expired" ? '<span class="pill-status expired">Expirado</span>' :
      '<span class="pill-status pending">Aguardando Pix</span>';

    const exp = o.expiresAt ? fmt(Number(o.expiresAt) * 1000) : (lic ? fmt(Number(lic.exp) * 1000) : "—");

    box.innerHTML =
      '<div class="od-card">' +
        "<h3>" + esc(o.planName || o.plan) + " — " + brl(o.amountCents) + "</h3>" +
        "<p>Pedido " + esc(o.id) + " · criado em " + fmt(o.createdAt) + "</p>" +
        '<div class="od-grid">' +
          '<div class="od-item"><small>Cliente</small><strong>' + esc(o.name || "não informado") + "</strong></div>" +
          '<div class="od-item"><small>Status</small><strong>' + pill + "</strong></div>" +
          '<div class="od-item"><small>Código do aparelho</small><strong class="mono">' + esc(o.device) + "</strong></div>" +
          '<div class="od-item"><small>Modo do Pix</small><strong>' + (o.pixMode === "mp" ? "Mercado Pago" : "Pix direto") + "</strong></div>" +
          '<div class="od-item"><small>Pagamento</small><strong>' + (o.paidAt ? fmt(o.paidAt) : "—") + "</strong></div>" +
          '<div class="od-item"><small>Licença válida até</small><strong>' + exp + "</strong></div>" +
          (o.revokedAt ? '<div class="od-item"><small>Revogada em</small><strong>' + fmt(o.revokedAt) + "</strong></div>" : "") +
          (lic ? '<div class="od-item"><small>Licença no servidor</small><strong>' + (isLicenseActive(lic) ? "Ativa (" + daysLeft(lic.exp) + " dia(s))" : "Expirada") + "</strong></div>" : "") +
        "</div>" +
        '<div class="od-actions">' +
          (st === "pending"
            ? '<button class="od-btn" id="odConfirm" type="button">Confirmar pagamento e liberar</button>'
            : "") +
          ((st === "paid" && isLicenseActive(lic))
            ? '<button class="od-btn danger-ghost" id="odRevoke" type="button">Cancelar assinatura / revogar licença</button>'
            : "") +
          '<button class="od-btn ghost" id="odCopyDevice" type="button">Copiar código do aparelho</button>' +
          '<button class="od-btn ghost" id="odDelete" type="button" style="color:#ff9aa9">Excluir pedido</button>' +
        "</div>" +
        '<div class="od-note">' + (st === "pending"
          ? "Confirme somente depois de ver o Pix caindo na conta. A liberação é imediata para o aparelho " + esc(o.device) + "."
          : st === "revoked"
            ? "Licença revogada. O app volta para a ativação em até 30 segundos (se estiver com internet)."
            : st === "expired"
              ? "Licença expirada pelo prazo. Se o cliente pagou de novo, um pedido novo com nova licença deve aparecer."
              : "Licença liberada. O app ativa sozinho ao tocar em “Já paguei — verificar agora”.") + "</div>" +
      "</div>";

    const confirmBtn = $("#odConfirm");
    if (confirmBtn) {
      confirmBtn.addEventListener("click", async () => {
        confirmBtn.disabled = true;
        confirmBtn.textContent = "Confirmando…";
        const { ok, data } = await api("/api/admin/orders/" + encodeURIComponent(o.id) + "/confirm", "POST", {});
        if (!ok) {
          confirmBtn.disabled = false;
          confirmBtn.textContent = "Confirmar pagamento e liberar";
          setFlash("orders", "Não deu para confirmar: " + (data.error || "erro"), true);
          return;
        }
        setFlash("orders", "Pagamento confirmado. Licença liberada para " + o.device + ".", false);
        orderDetailKey = "";
        await loadNow();
      });
    }

    const revokeBtn = $("#odRevoke");
    if (revokeBtn) {
      revokeBtn.addEventListener("click", async () => {
        const okConfirm = window.confirm(
          "Cancelar a assinatura de " + o.device + "?\n\n" +
          "O app perde o acesso em até 30 segundos e a licença é apagada do servidor. " +
          "O pagamento não é estornado automaticamente."
        );
        if (!okConfirm) return;
        revokeBtn.disabled = true;
        revokeBtn.textContent = "Revogando…";
        const { ok, data } = await api("/api/admin/licenses/expire", "POST", { device: o.device });
        if (!ok) {
          revokeBtn.disabled = false;
          revokeBtn.textContent = "Cancelar assinatura / revogar licença";
          setFlash("orders", "Não deu para revogar: " + (data.error || "erro"), true);
          return;
        }
        setFlash("orders", "Licença de " + o.device + " revogada. O app será bloqueado em até 30 segundos.", false);
        orderDetailKey = "";
        await loadNow();
      });
    }

    const copyBtn = $("#odCopyDevice");
    if (copyBtn) {
      copyBtn.addEventListener("click", () => copyText(o.device, copyBtn, "Copiar código do aparelho"));
    }

    const deleteBtn = $("#odDelete");
    if (deleteBtn) {
      deleteBtn.addEventListener("click", async () => {
        if (!window.confirm("Excluir o pedido " + o.id + "?\n\nA licença já emitida continua valendo; para bloqueá-la use “Cancelar assinatura” antes.")) return;
        deleteBtn.disabled = true;
        const { ok, data } = await api("/api/admin/orders/" + encodeURIComponent(o.id), "DELETE");
        if (!ok) {
          deleteBtn.disabled = false;
          setFlash("orders", "Não deu para excluir: " + (data.error || "erro"), true);
          return;
        }
        selectedOrderId = null;
        orderDetailKey = "";
        setFlash("orders", "Pedido excluído.", false);
        await loadNow();
        renderOrderDetail();
      });
    }
  }

  // ------------------------------------------------------------ licenses

  function buildLicsView() {
    if (licsBuilt || !licsView) return;
    licsBuilt = true;
    licsView.innerHTML =
      '<div class="order-detail">' +
        '<div class="flash" id="licFlash" hidden></div>' +
        '<div id="licDetail"></div>' +
        '<div class="od-card">' +
          "<h3>Licença manual</h3>" +
          "<p>Gera uma licença direto pelo código do aparelho, sem passar pelo checkout. Use em casos combinados pelo chat ou testes.</p>" +
          '<div class="od-form">' +
            '<input id="manDevice" type="text" placeholder="VN-XXXX-XXXX-XXXX-XXXX" maxlength="24" autocomplete="off" spellcheck="false">' +
            '<input id="manDays" type="number" min="1" max="3650" value="7" aria-label="Dias" placeholder="Dias">' +
            '<button class="od-btn" id="manBtn" type="button">Gerar licença</button>' +
          "</div>" +
          '<div class="od-msg" id="manMsg"></div>' +
        "</div>" +
      "</div>";

    const manBtn = $("#manBtn");
    if (manBtn) {
      manBtn.addEventListener("click", async () => {
        const device = ($("#manDevice").value || "").trim().toUpperCase();
        const days = Math.max(1, Math.min(3650, Number($("#manDays").value || 1) || 1));
        const msg = $("#manMsg");
        const say = (text, bad) => {
          if (!msg) return;
          msg.className = "od-msg" + (bad ? " bad" : "");
          msg.textContent = text;
        };
        if (!DEVICE_RE.test(device)) {
          say("Código inválido. Use o formato VN-XXXX-XXXX-XXXX-XXXX.", true);
          return;
        }
        manBtn.disabled = true;
        manBtn.textContent = "Gerando…";
        const { ok, data } = await api("/api/admin/licenses", "POST", { device, days, plan: "manual" });
        manBtn.disabled = false;
        manBtn.textContent = "Gerar licença";
        if (!ok) {
          say("Falha: " + (data.error || "erro"), true);
          return;
        }
        say("Licença de " + days + " dia(s) liberada para " + device + ".", false);
        selectedLicenseDevice = device;
        licDetailKey = "";
        await loadNow();
      });
    }
  }

  function renderLicList() {
    if (!licList) return;
    if (!licenses.length) {
      licList.innerHTML = '<div class="empty">' + (lastError === "unauthorized"
        ? "Sessão expirada. Saia e entre de novo com a chave."
        : "Nenhuma licença ainda. Elas aparecem aqui quando um pedido é pago ou você gera uma licença manual.") + "</div>";
      return;
    }
    const list = licenses.slice().sort((a, b) => {
      const aa = isLicenseActive(a) ? 1 : 0;
      const bb = isLicenseActive(b) ? 1 : 0;
      if (aa !== bb) return bb - aa;
      return Number(b.exp || 0) - Number(a.exp || 0);
    });
    licList.innerHTML = "";
    list.forEach((l) => {
      const active = isLicenseActive(l);
      const days = daysLeft(l.exp);
      const div = document.createElement("div");
      div.className = "lic" + (l.device === selectedLicenseDevice ? " active" : "");
      div.innerHTML =
        '<div class="ov' + (active ? " paid" : " expired") + '">' + (active ? (days > 0 ? days : "0") : "×") + "</div>" +
        '<div class="lic-body">' +
          '<div class="lic-top"><span class="mono">' + esc(l.device) + "</span><time>" + (active ? days + "d" : "expirada") + "</time></div>" +
          '<div class="lic-sub">' + esc(l.plan || "manual") + " · até " + fmt(Number(l.exp) * 1000) + "</div>" +
        "</div>";
      div.addEventListener("click", () => {
        selectedLicenseDevice = l.device;
        licDetailKey = "";
        const devInput = $("#manDevice");
        if (devInput && !devInput.value) devInput.value = l.device;
        renderLicList();
        renderLicDetail();
      });
      licList.appendChild(div);
    });
  }

  function renderLicDetail() {
    const box = $("#licDetail");
    if (!box) return;
    const l = selectedLicenseDevice ? licenses.find((x) => x.device === selectedLicenseDevice) : null;
    if (!l) {
      licDetailKey = "";
      box.innerHTML = '<div class="od-card"><div class="placeholder" style="margin:8px auto">Selecione uma licença na lista ao lado para ver os detalhes e cancelar a assinatura.</div></div>';
      return;
    }
    const active = isLicenseActive(l);
    const key = JSON.stringify([l.device, l.plan, l.issuedAt, l.exp]);
    if (key === licDetailKey) return;
    licDetailKey = key;

    const days = daysLeft(l.exp);
    box.innerHTML =
      '<div class="od-card">' +
        "<h3>" + esc(l.device) + "</h3>" +
        "<p>Licença " + esc(l.plan || "manual") + " · emitida em " + fmt(l.issuedAt) + "</p>" +
        '<div class="od-grid">' +
          '<div class="od-item"><small>Código do aparelho</small><strong class="mono">' + esc(l.device) + "</strong></div>" +
          '<div class="od-item"><small>Status</small><strong>' + (active
            ? '<span class="pill-status paid">Ativa</span>'
            : '<span class="pill-status expired">Expirada</span>') + "</strong></div>" +
          '<div class="od-item"><small>Plano</small><strong>' + esc(l.plan || "manual") + "</strong></div>" +
          '<div class="od-item"><small>Válida até</small><strong>' + fmt(Number(l.exp) * 1000) + "</strong></div>" +
          '<div class="od-item"><small>Dias restantes</small><strong>' + (active ? Math.max(0, days) + " dia(s)" : "0") + "</strong></div>" +
        "</div>" +
        '<div class="od-actions">' +
          (active ? '<button class="od-btn danger" id="licRevoke" type="button">Cancelar assinatura / revogar</button>' : "") +
          '<button class="od-btn ghost" id="licCopy" type="button">Copiar código do aparelho</button>' +
        "</div>" +
        '<div class="od-note">' + (active
          ? "Ao revogar, o app do cliente perde o acesso em até 30 segundos e volta para a tela de ativação. O pagamento não é estornado."
          : "Esta licença já expirou pelo prazo. Se o cliente renovou, uma licença nova aparece na lista.") + "</div>" +
      "</div>";

    const revokeBtn = $("#licRevoke");
    if (revokeBtn) {
      revokeBtn.addEventListener("click", async () => {
        const okConfirm = window.confirm(
          "Cancelar a assinatura de " + l.device + "?\n\n" +
          "O app perde o acesso em até 30 segundos e a licença é apagada do servidor. " +
          "O pagamento não é estornado automaticamente."
        );
        if (!okConfirm) return;
        revokeBtn.disabled = true;
        revokeBtn.textContent = "Revogando…";
        const { ok, data } = await api("/api/admin/licenses/expire", "POST", { device: l.device });
        if (!ok) {
          revokeBtn.disabled = false;
          revokeBtn.textContent = "Cancelar assinatura / revogar";
          setFlash("lics", "Não deu para revogar: " + (data.error || "erro"), true);
          return;
        }
        setFlash("lics", "Licença de " + l.device + " revogada. O app será bloqueado em até 30 segundos.", false);
        selectedLicenseDevice = null;
        licDetailKey = "";
        await loadNow();
        renderLicDetail();
      });
    }

    const copyBtn = $("#licCopy");
    if (copyBtn) {
      copyBtn.addEventListener("click", () => copyText(l.device, copyBtn, "Copiar código do aparelho"));
    }
  }

  // ------------------------------------------------------------ boot

  if (tabChats && tabOrders && tabLicenses && orderList && licList && ordersView && licsView) {
    tabChats.addEventListener("click", () => setTab("chats"));
    tabOrders.addEventListener("click", () => setTab("orders"));
    tabLicenses.addEventListener("click", () => setTab("licenses"));

    if (chipsEl) {
      chipsEl.addEventListener("click", (e) => {
        const chip = e.target.closest(".chip");
        if (!chip) return;
        filter = chip.dataset.filter || "all";
        renderOrderList();
      });
    }
    if (searchEl) {
      searchEl.addEventListener("input", () => {
        searchText = searchEl.value || "";
        renderOrderList();
      });
    }

    convsPane.hidden = false;
    ordersPane.hidden = true;
    licensesPane.hidden = true;
    ordersView.hidden = true;
    licsView.hidden = true;

    setInterval(() => {
      if (appEl && !appEl.hidden && token()) loadNow();
    }, 10000);

    const boot = setInterval(() => {
      if (appEl && !appEl.hidden && token()) {
        clearInterval(boot);
        loadNow();
      }
    }, 800);
  }
})();
