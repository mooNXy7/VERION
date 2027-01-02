/* VERION — chat em tempo real do site
   Abre uma conversa, conecta no Worker (WebSocket) e mantém o histórico no aparelho. */

(function () {
  "use strict";

  const cfg = window.VERION_CONFIG || {};
  const WS_URL = cfg.chatWs || "wss://verion-chat.monteirodelima077.workers.dev/api/ws";
  const I18N = window.VERION_I18N;
  const t = (key) => (I18N ? I18N.t(key) : key);

  const fab = document.getElementById("chatFab");
  const panel = document.getElementById("chatPanel");
  const closeBtn = document.getElementById("chatClose");
  const statusEl = document.getElementById("chatStatus");
  const messagesEl = document.getElementById("chatMessages");
  const form = document.getElementById("chatForm");
  const input = document.getElementById("chatInput");
  const badge = document.getElementById("chatBadge");
  if (!fab || !panel || !form || !input) return;

  const KEY_ID = "verion_chat_id";
  const KEY_NAME = "verion_chat_name";
  const KEY_SEEN = "verion_chat_seen";

  let convId = localStorage.getItem(KEY_ID);
  if (!convId || !/^[a-zA-Z0-9_-]{8,64}$/.test(convId)) {
    if (window.crypto && crypto.getRandomValues) {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      convId = "v" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    } else {
      convId = "v" + Math.random().toString(36).slice(2) + Date.now().toString(36);
    }
    localStorage.setItem(KEY_ID, convId);
  }
  let visitorName = localStorage.getItem(KEY_NAME) || "";
  let ws = null;
  let connected = false;
  let reconnectTimer = null;
  let reconnectDelay = 1500;
  let unread = 0;
  let started = false;
  let manualClose = false;
  let statusState = "connecting";

  function statusLabel(state) {
    if (state === "online") return t("chat.statusOnline");
    if (state === "offline") return t("chat.statusOffline");
    return t("chat.statusConnecting");
  }

  function setStatus(state) {
    statusState = state;
    statusEl.innerHTML = "";
    const dot = document.createElement("i");
    statusEl.appendChild(dot);
    statusEl.appendChild(document.createTextNode(statusLabel(state)));
    statusEl.classList.toggle("online", state === "online");
  }

  function scrollBottom() {
    requestAnimationFrame(() => { messagesEl.scrollTop = messagesEl.scrollHeight; });
  }

  function timeLabel(ts) {
    const d = new Date(ts || Date.now());
    const locale = I18N && I18N.lang === "en" ? "en-US" : I18N && I18N.lang === "es" ? "es-ES" : "pt-BR";
    return d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  }

  function addBubble(from, text, ts) {
    const el = document.createElement("div");
    el.className = "chat-msg " + (from === "admin" ? "admin" : "visitor");
    el.appendChild(document.createTextNode(text));
    const time = document.createElement("time");
    time.textContent = timeLabel(ts);
    el.appendChild(time);
    messagesEl.appendChild(el);
    scrollBottom();
    return el;
  }

  function welcomeText() {
    if (!messagesEl.querySelector(".chat-welcome")) {
      const w = document.createElement("div");
      w.className = "chat-welcome";
      w.setAttribute("data-chat-i18n", "chat.welcome");
      w.textContent = t("chat.welcome");
      messagesEl.appendChild(w);
    }
  }

  function showNameForm() {
    welcomeText();
    if (messagesEl.querySelector(".chat-name-form")) {
      const existing = messagesEl.querySelector(".chat-name-form input");
      if (existing) existing.focus();
      return;
    }
    const box = document.createElement("form");
    box.className = "chat-welcome chat-name-form";
    const q = document.createElement("div");
    q.textContent = t("chat.nameTitle");
    const row = document.createElement("div");
    row.style.cssText = "display:flex;gap:6px;margin-top:8px";
    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.placeholder = t("chat.namePh");
    nameInput.maxLength = 40;
    nameInput.setAttribute("aria-label", t("chat.namePh"));
    nameInput.style.cssText = "flex:1;min-width:0;padding:9px 10px;border-radius:10px;border:1px solid rgba(108,164,255,.3);background:rgba(12,26,53,.9);color:#eaf2ff;font:inherit;font-size:13px";
    const ok = document.createElement("button");
    ok.type = "submit";
    ok.textContent = t("chat.enter");
    ok.style.cssText = "padding:9px 12px;border-radius:10px;border:0;background:#2f7cff;color:#fff;font:inherit;font-size:13px;font-weight:600;cursor:pointer";
    row.appendChild(nameInput);
    row.appendChild(ok);
    box.appendChild(q);
    box.appendChild(row);
    messagesEl.appendChild(box);
    box.setAttribute("data-chat-i18n", "form");
    scrollBottom();
    box.addEventListener("submit", (e) => {
      e.preventDefault();
      const name = nameInput.value.trim().slice(0, 40) || "Visitante";
      visitorName = name;
      localStorage.setItem(KEY_NAME, name);
      box.remove();
      startChat();
    });
    nameInput.focus();
  }

  function connect() {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
    setStatus("connecting");
    try {
      ws = new WebSocket(WS_URL);
    } catch (_) {
      scheduleReconnect();
      return;
    }
    ws.onopen = () => {
      reconnectDelay = 1500;
      ws.send(JSON.stringify({ t: "hi", role: "visitor", id: convId, name: visitorName }));
    };
    ws.onmessage = (ev) => {
      let data;
      try { data = JSON.parse(ev.data); } catch (_) { return; }
      if (data.t === "history") {
        connected = true;
        setStatus("online");
        messagesEl.innerHTML = "";
        welcomeText();
        const seen = Number(localStorage.getItem(KEY_SEEN) || 0);
        (data.messages || []).forEach((m) => addBubble(m.from, m.text, m.ts));
        // mensagens do atendimento ainda não lidas viram badge
        const unreadMsgs = (data.messages || []).filter((m) => m.from === "admin" && m.ts > seen);
        if (!isOpen() && unreadMsgs.length) setUnread(unreadMsgs.length);
        if (data.messages && data.messages.length) markSeen();
      } else if (data.t === "msg") {
        addBubble(data.from, data.text, data.ts);
        if (data.from === "admin" && !isOpen()) setUnread(unread + 1);
        if (isOpen()) markSeen();
      } else if (data.t === "error") {
        setStatus("offline");
      }
    };
    ws.onclose = () => {
      connected = false;
      setStatus("offline");
      if (!manualClose) scheduleReconnect();
    };
    ws.onerror = () => {
      try { ws.close(); } catch (_) {}
    };
  }

  function scheduleReconnect() {
    if (reconnectTimer) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (visitorName) {
        connect();
        reconnectDelay = Math.min(10000, reconnectDelay + 1500);
      }
    }, reconnectDelay);
  }

  function isOpen() { return !panel.hidden; }

  function setUnread(n) {
    unread = n;
    if (n > 0) {
      badge.hidden = false;
      badge.textContent = n > 9 ? "9+" : String(n);
    } else {
      badge.hidden = true;
    }
  }

  function markSeen() {
    localStorage.setItem(KEY_SEEN, String(Date.now()));
    setUnread(0);
  }

  function startChat() {
    if (!visitorName) { showNameForm(); return; }
    started = true;
    welcomeText();
    connect();
  }

  function openChat() {
    panel.hidden = false;
    fab.setAttribute("aria-expanded", "true");
    markSeen();
    if (!visitorName) {
      showNameForm();
    } else {
      startChat();
      setTimeout(() => input.focus(), 80);
    }
    scrollBottom();
  }

  function closeChat() {
    panel.hidden = true;
    fab.setAttribute("aria-expanded", "false");
    markSeen();
  }

  if (I18N) {
    I18N.onChange(() => {
      setStatus(statusState);
      const welcome = messagesEl.querySelector('[data-chat-i18n="chat.welcome"]');
      if (welcome) welcome.textContent = t("chat.welcome");
      const formBox = messagesEl.querySelector(".chat-name-form");
      if (formBox) {
        const q = formBox.querySelector("div");
        const inp = formBox.querySelector("input");
        const okBtn = formBox.querySelector("button");
        if (q) q.textContent = t("chat.nameTitle");
        if (inp) {
          inp.placeholder = t("chat.namePh");
          inp.setAttribute("aria-label", t("chat.namePh"));
        }
        if (okBtn) okBtn.textContent = t("chat.enter");
      }
    });
  }

  fab.addEventListener("click", () => { isOpen() ? closeChat() : openChat(); });
  closeBtn.addEventListener("click", closeChat);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && isOpen()) closeChat(); });
  document.querySelectorAll("[data-chat-open]").forEach((btn) => {
    btn.addEventListener("click", (e) => { e.preventDefault(); openChat(); });
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || !visitorName) return;
    input.value = "";
    addBubble("visitor", text, Date.now());
    if (ws && ws.readyState === WebSocket.OPEN && connected) {
      ws.send(JSON.stringify({ t: "msg", text }));
    } else {
      connect();
      const trySend = setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN && connected) {
          clearInterval(trySend);
          ws.send(JSON.stringify({ t: "msg", text }));
        }
      }, 400);
      setTimeout(() => clearInterval(trySend), 15000);
    }
    markSeen();
  });

  // ao voltar para a aba, reconecta se estiver caído
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && visitorName && !connected) {
      reconnectDelay = 1500;
      connect();
    }
  });
})();
