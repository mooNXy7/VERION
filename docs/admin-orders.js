/* VERION — painel: pedidos Pix e licenças */
(function () {
  "use strict";

  const API = "https://verion-chat.monteirodelima077.workers.dev";
  const KEY = "verion_admin_token";
  const $ = (s) => document.querySelector(s);

  const tabChats = $("#tabChats");
  const tabOrders = $("#tabOrders");
  const orderList = $("#orderList");
  const ordersView = $("#ordersView");
  const convsEl = $("#convs");
  const chatHead = $("#chatHead");
  const threadEl = $("#thread");
  const replyForm = $("#replyForm");
  const badge = $("#ordersBadge");
  const appEl = $("#app");

  let orders = [];
  let selectedId = null;
  let tab = "chats";
  let loading = false;
  let lastError = "";

  const esc = (s) => { const d = document.createElement("div"); d.textContent = s == null ? "" : String(s); return d.innerHTML; };
  const brl = (cents) => "R$ " + (Number(cents || 0) / 100).toFixed(2).replace(".", ",");
  const fmt = (ts) => {
    if (!ts) return "—";
    const d = new Date(ts);
    return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) + " " +
      d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  };

  function token() { return localStorage.getItem(KEY) || ""; }

  async function api(path, method, body) {
    const t = token();
    if (!t) return { ok: false, status: 401, data: {} };
    const res = await fetch(API + path, {
      method: method || "GET",
      headers: { authorization: "Bearer " + t, "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = {};
    try { data = await res.json(); } catch (_) {}
    return { ok: res.ok, status: res.status, data };
  }

  function setTab(next) {
    tab = next;
    const isOrders = tab === "orders";
    tabChats.classList.toggle("active", !isOrders);
    tabOrders.classList.toggle("active", isOrders);
    convsEl.hidden = isOrders;
    orderList.hidden = !isOrders;
    chatHead.hidden = isOrders;
    threadEl.hidden = isOrders;
    replyForm.hidden = isOrders;
    ordersView.hidden = !isOrders;
    if (isOrders) loadOrders(true);
  }

  async function loadOrders(force) {
    if (!appEl || appEl.hidden || loading) return;
    if (!token()) return;
    loading = true;
    try {
      const { ok, data } = await api("/api/admin/orders");
      if (ok) {
        orders = Array.isArray(data.orders) ? data.orders : [];
        lastError = "";
        const pending = orders.filter((o) => o.status !== "paid").length;
        badge.hidden = pending === 0;
        badge.textContent = pending > 9 ? "9+" : String(pending);
        if (tab === "orders") {
          renderOrderList();
          if (selectedId && orders.some((o) => o.id === selectedId)) renderOrderDetail(selectedId);
          else if (selectedId) { selectedId = null; renderOrdersEmpty(); }
        }
      } else if (data && data.error === "unauthorized") {
        lastError = "unauthorized";
      }
    } catch (_) {
      lastError = "offline";
    } finally {
      loading = false;
    }
  }

  function renderOrderList() {
    if (!orderList) return;
    if (!orders.length) {
      orderList.innerHTML = '<div class="empty">' + (lastError === "unauthorized"
        ? "Sessão expirada. Saia e entre de novo com a chave."
        : "Nenhum pedido ainda. Quando alguém gerar um Pix no site, aparece aqui.") + "</div>";
      return;
    }
    const list = orders.slice().sort((a, b) => {
      const pa = a.status === "paid" ? 1 : 0;
      const pb = b.status === "paid" ? 1 : 0;
      if (pa !== pb) return pa - pb;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
    orderList.innerHTML = "";
    list.forEach((o) => {
      const div = document.createElement("div");
      div.className = "order" + (o.id === selectedId ? " active" : "");
      const paid = o.status === "paid";
      div.innerHTML =
        '<div class="ov' + (paid ? " paid" : "") + '">' + (paid ? "✓" : "P") + "</div>" +
        '<div class="order-body">' +
          '<div class="order-top"><span>' + esc(o.name || "Sem nome") + '</span><time>' + fmt(o.createdAt) + "</time></div>" +
          '<div class="order-sub">' + brl(o.amountCents) + " · " + esc(o.planName || o.plan) + " · " + esc(o.device) + "</div>" +
        "</div>";
      div.addEventListener("click", () => { selectedId = o.id; renderOrderList(); renderOrderDetail(o.id); });
      orderList.appendChild(div);
    });
  }

  function renderOrdersEmpty() {
    if (!ordersView) return;
    ordersView.innerHTML = '<div class="placeholder">Selecione um pedido na lista ao lado para ver os detalhes, confirmar o Pix ou gerar uma licença manual.</div>';
  }

  function renderOrderDetail(id) {
    const o = orders.find((x) => x.id === id);
    if (!o || !ordersView) { renderOrdersEmpty(); return; }
    const paid = o.status === "paid";
    const statusHtml = paid
      ? '<span class="pill-status paid">Pago</span>'
      : '<span class="pill-status pending">Aguardando Pix</span>';
    const exp = o.expiresAt ? fmt(o.expiresAt * 1000) : "—";
    ordersView.innerHTML =
      '<div class="order-detail">' +
        '<div class="od-card">' +
          '<h3>' + esc(o.planName || o.plan) + " — " + brl(o.amountCents) + "</h3>" +
          "<p>Pedido " + esc(o.id) + " · criado em " + fmt(o.createdAt) + "</p>" +
          '<div class="od-grid">' +
            '<div class="od-item"><small>Cliente</small><strong>' + esc(o.name || "não informado") + "</strong></div>" +
            '<div class="od-item"><small>Status</small><strong>' + statusHtml + "</strong></div>" +
            '<div class="od-item"><small>Código do aparelho</small><strong class="mono">' + esc(o.device) + "</strong></div>" +
            '<div class="od-item"><small>Modo do Pix</small><strong>' + (o.pixMode === "mp" ? "Mercado Pago" : "Pix direto") + "</strong></div>" +
            '<div class="od-item"><small>Pagamento</small><strong>' + (o.paidAt ? fmt(o.paidAt) : "—") + "</strong></div>" +
            '<div class="od-item"><small>Licença válida até</small><strong>' + exp + "</strong></div>" +
          "</div>" +
          '<div class="od-actions">' +
            (paid
              ? '<button class="od-btn ghost" id="odCopyDevice" type="button">Copiar código do aparelho</button>'
              : '<button class="od-btn" id="odConfirm" type="button">Confirmar pagamento e liberar</button>') +
            '<button class="od-btn ghost" id="odDelete" type="button" style="color:#ff9aa9">Excluir pedido</button>' +
          "</div>" +
          '<div class="od-note">' + (paid
            ? "Licença liberada. O app ativa sozinho ao tocar em “Já paguei — verificar agora”."
            : "Confirme somente depois de ver o Pix caindo na conta. A liberação é imediata para o aparelho " + esc(o.device) + ".") + "</div>" +
          '<div class="od-msg" id="odMsg"></div>' +
        "</div>" +
        '<div class="od-card">' +
          "<h3>Licença manual</h3>" +
          "<p>Para casos combinados pelo chat: gera a licença direto pelo código do aparelho.</p>" +
          '<div class="od-form">' +
            '<input id="manDevice" type="text" placeholder="VN-XXXX-XXXX-XXXX-XXXX" value="' + esc(o.device) + '" maxlength="24" autocomplete="off" spellcheck="false">' +
            '<input id="manDays" type="number" min="1" max="3650" value="' + esc(String(o.days || 1)) + '" aria-label="Dias">' +
            '<button class="od-btn" id="manBtn" type="button">Gerar</button>' +
          "</div>" +
          '<div class="od-msg" id="manMsg"></div>' +
        "</div>" +
      "</div>";

    const confirmBtn = $("#odConfirm");
    if (confirmBtn) {
      confirmBtn.addEventListener("click", async () => {
        confirmBtn.disabled = true;
        confirmBtn.textContent = "Confirmando…";
        const msg = $("#odMsg");
        try {
          const { ok, data } = await api("/api/admin/orders/" + encodeURIComponent(o.id) + "/confirm", "POST", {});
          if (!ok) throw new Error(data.error || "erro");
          if (msg) msg.textContent = "Pagamento confirmado. Licença liberada para " + o.device + ".";
          selectedId = o.id;
          await loadOrders(true);
        } catch (err) {
          if (msg) { msg.style.color = "#ff8fa3"; msg.textContent = "Não deu para confirmar: " + err.message; }
          confirmBtn.disabled = false;
          confirmBtn.textContent = "Confirmar pagamento e liberar";
        }
      });
    }
    const copyDevice = $("#odCopyDevice");
    if (copyDevice) {
      copyDevice.addEventListener("click", async () => {
        try { await navigator.clipboard.writeText(o.device); copyDevice.textContent = "Copiado"; setTimeout(() => { copyDevice.textContent = "Copiar código do aparelho"; }, 1500); } catch (_) {}
      });
    }
    const deleteBtn = $("#odDelete");
    if (deleteBtn) {
      deleteBtn.addEventListener("click", async () => {
        if (!window.confirm("Excluir o pedido " + o.id + "? A licença já emitida continua valendo.")) return;
        deleteBtn.disabled = true;
        try {
          const { ok, data } = await api("/api/admin/orders/" + encodeURIComponent(o.id), "DELETE");
          if (!ok) throw new Error(data.error || "erro");
          selectedId = null;
          await loadOrders(true);
          renderOrdersEmpty();
        } catch (err) {
          const msg = $("#odMsg");
          if (msg) { msg.style.color = "#ff8fa3"; msg.textContent = "Não deu para excluir: " + err.message; }
          deleteBtn.disabled = false;
        }
      });
    }
    const manBtn = $("#manBtn");
    if (manBtn) {
      manBtn.addEventListener("click", async () => {
        const device = ($("#manDevice").value || "").trim().toUpperCase();
        const days = Number($("#manDays").value || 1);
        const msg = $("#manMsg");
        if (!/^VN-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$/.test(device)) {
          if (msg) { msg.style.color = "#ff8fa3"; msg.textContent = "Código inválido."; }
          return;
        }
        manBtn.disabled = true;
        try {
          const { ok, data } = await api("/api/admin/licenses", "POST", { device, days, plan: "manual" });
          if (!ok) throw new Error(data.error || "erro");
          if (msg) { msg.style.color = "#9fe8cd"; msg.textContent = "Licença de " + days + " dia(s) liberada para " + device + "."; }
          await loadOrders(true);
        } catch (err) {
          if (msg) { msg.style.color = "#ff8fa3"; msg.textContent = "Falha: " + err.message; }
        } finally {
          manBtn.disabled = false;
        }
      });
    }
  }

  if (tabChats && tabOrders && orderList && ordersView) {
    tabChats.addEventListener("click", () => setTab("chats"));
    tabOrders.addEventListener("click", () => setTab("orders"));
    // estado inicial: garante os containers no lugar
    orderList.hidden = true;
    ordersView.hidden = true;
    setInterval(() => { if (appEl && !appEl.hidden && token()) loadOrders(false); }, 12000);
    // ao abrir, já carrega assim que o painel aparecer
    const boot = setInterval(() => {
      if (appEl && !appEl.hidden && token()) {
        clearInterval(boot);
        loadOrders(true);
      }
    }, 800);
  }
})();
