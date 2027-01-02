(function () {
  "use strict";
  const WS_URL = "wss://verion-chat.monteirodelima077.workers.dev/api/ws";
  const KEY = "verion_admin_token";
  const $ = (s) => document.querySelector(s);

  let token = localStorage.getItem(KEY) || "";
  let ws = null;
  let authed = false;
  let convs = new Map();       // id -> summary
  let threads = new Map();     // id -> messages[]
  let unread = new Map();      // id -> count
  let selected = null;
  let soundOn = true;

  const gate = $("#gate"), app = $("#app"), gateErr = $("#gateErr"), gateForm = $("#gateForm");
  const connEl = $("#conn"), convsEl = $("#convs"), threadEl = $("#thread");
  const chatName = $("#chatName"), chatMeta = $("#chatMeta");
  const replyForm = $("#replyForm"), replyInput = $("#replyInput"), replyBtn = $("#replyBtn");
  const soundBtn = $("#soundBtn"), logout = $("#logout");
  const notifBanner = $("#notifBanner"), notifBtn = $("#notifBtn");

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;",
    }[c]));
  }
  function fmtTime(ts) {
    const d = new Date(ts || Date.now());
    const today = new Date();
    const sameDay = d.toDateString() === today.toDateString();
    return sameDay ? d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
                   : d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) + " " +
                     d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  }
  function setConn(online, text) {
    connEl.classList.toggle("online", online);
    connEl.querySelector("span").textContent = text;
  }
  function beep() {
    if (!soundOn) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      const ac = new AC();
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = "sine"; o.frequency.value = 740;
      g.gain.setValueAtTime(0.0001, ac.currentTime);
      g.gain.exponentialRampToValueAtTime(0.12, ac.currentTime + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.28);
      o.connect(g); g.connect(ac.destination);
      o.start(); o.stop(ac.currentTime + 0.3);
    } catch (_) {}
  }
  function notify(conv, text) {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    try {
      const n = new Notification("VERION · " + conv.name, { body: text, icon: "assets/favicon.svg", tag: conv.id });
      n.onclick = () => { window.focus(); selectConv(conv.id); n.close(); };
    } catch (_) {}
  }
  function nearBottom() {
    return threadEl.scrollHeight - threadEl.scrollTop - threadEl.clientHeight < 80;
  }
  function scrollBottom() { threadEl.scrollTop = threadEl.scrollHeight; }

  function renderConvs() {
    const list = Array.from(convs.values()).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    if (!list.length) {
      convsEl.innerHTML = '<div class="empty">Nenhuma conversa ainda. Quando alguém abrir o chat do site, aparece aqui.</div>';
      return;
    }
    convsEl.innerHTML = "";
    list.forEach((c) => {
      const div = document.createElement("div");
      div.className = "conv" + (c.id === selected ? " active" : "");
      const n = unread.get(c.id) || 0;
      const initial = (c.name || "V").trim().charAt(0).toUpperCase() || "V";
      const last = c.last ? (c.last.from === "admin" ? "Você: " : "") + c.last.text : "Chat aberto";
      div.innerHTML =
        '<div class="av">' + esc(initial) + '</div>' +
        '<div class="conv-body">' +
          '<div class="conv-top"><span>' + esc(c.name || "Visitante") + '</span><time>' + fmtTime(c.last ? c.last.ts : c.updatedAt) + '</time></div>' +
          '<div class="conv-last">' + esc(last) + '</div>' +
        '</div>' +
        (n ? '<div class="conv-badge">' + (n > 9 ? "9+" : n) + '</div>' : "");
      div.addEventListener("click", () => selectConv(c.id));
      convsEl.appendChild(div);
    });
  }

  function appendMsg(m) {
    threadEl.appendChild(buildMsg(m));
  }
  function buildMsg(m) {
    const el = document.createElement("div");
    el.className = "msg " + (m.from === "admin" ? "admin" : "visitor");
    el.innerHTML = esc(m.text) + "<time>" + fmtTime(m.ts) + "</time>";
    return el;
  }

  function selectConv(id) {
    selected = id;
    const c = convs.get(id);
    unread.set(id, 0);
    threads.delete(id);
    renderConvs();
    chatName.textContent = c ? (c.name || "Visitante") : "Conversa";
    chatMeta.textContent = "Conversa iniciada em " + fmtTime(c ? c.createdAt : Date.now());
    replyInput.disabled = false;
    replyBtn.disabled = false;
    threadEl.innerHTML = '<div class="placeholder">Carregando conversa…</div>';
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: "open", id }));
    replyInput.focus();
  }

  function renderThread(id, name, messages) {
    if (id !== selected) return;
    threads.set(id, messages.slice());
    chatName.textContent = name || "Visitante";
    threadEl.innerHTML = "";
    if (!messages.length) {
      threadEl.innerHTML = '<div class="placeholder">Nenhuma mensagem ainda. Se o visitante abriu o chat agora, aguarde — a primeira mensagem aparece aqui.</div>';
      return;
    }
    messages.forEach((m) => appendMsg(m));
    scrollBottom();
  }

  function connect() {
    if (!token) { showGate(); return; }
    setConn(false, "Conectando…");
    ws = new WebSocket(WS_URL);
    ws.onopen = () => {
      ws.send(JSON.stringify({ t: "hi", role: "admin", token }));
    };
    ws.onmessage = (ev) => {
      let d;
      try { d = JSON.parse(ev.data); } catch (_) { return; }
      if (d.t === "error") {
        if (d.error === "unauthorized") { failAuth(); }
        return;
      }
      if (!authed) {
        authed = true;
        gate.hidden = true;
        app.hidden = false;
        setConn(true, "Online");
        updateNotifBanner();
      }
      if (d.t === "convs") {
        convs = new Map((d.convs || []).map((c) => [c.id, c]));
        renderConvs();
        if (selected && convs.has(selected)) {
          const c = convs.get(selected);
          chatName.textContent = c.name || "Visitante";
        }
      } else if (d.t === "conv") {
        const prev = convs.get(d.conv.id);
        convs.set(d.conv.id, d.conv);
        if (!prev && selected !== d.conv.id) beep();
        renderConvs();
      } else if (d.t === "thread") {
        renderThread(d.id, d.name, d.messages || []);
        renderConvs();
      } else if (d.t === "msg") {
        const c = convs.get(d.id) || { id: d.id, name: d.name || "Visitante", updatedAt: d.ts };
        c.last = { from: d.from, text: d.text, ts: d.ts };
        c.updatedAt = d.ts;
        c.name = d.name || c.name;
        convs.set(d.id, c);
        if (d.id === selected) {
          const t = threads.get(d.id);
          if (t) {
            t.push({ from: d.from, text: d.text, ts: d.ts });
            const stick = nearBottom();
            appendMsg({ from: d.from, text: d.text, ts: d.ts });
            if (stick) scrollBottom();
          } else {
            ws.send(JSON.stringify({ t: "open", id: d.id }));
          }
          if (d.from === "visitor") { beep(); notify(c, d.text); }
          else unread.set(d.id, 0);
        } else {
          if (d.from === "visitor") {
            unread.set(d.id, (unread.get(d.id) || 0) + 1);
            beep(); notify(c, d.text);
            if (document.title.indexOf("•") !== 0) document.title = "• " + document.title;
          }
        }
        renderConvs();
      }
    };
    ws.onclose = () => {
      setConn(false, "Offline — reconectando…");
      if (token) setTimeout(() => { if (!ws || ws.readyState === WebSocket.CLOSED) connect(); }, 2500);
    };
    ws.onerror = () => { try { ws.close(); } catch (_) {} };
  }

  function failAuth() {
    authed = false;
    localStorage.removeItem(KEY);
    token = "";
    app.hidden = true;
    gate.hidden = false;
    gateErr.textContent = "Chave inválida. Confira e tente de novo.";
    try { ws.close(); } catch (_) {}
  }

  function showGate() {
    authed = false;
    app.hidden = true;
    gate.hidden = false;
    $("#token").focus();
  }

  gateForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const v = $("#token").value.trim();
    if (!v) return;
    gateErr.textContent = "";
    token = v;
    localStorage.setItem(KEY, token);
    connect();
  });

  replyForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = replyInput.value.trim();
    if (!text || !selected || !ws || ws.readyState !== WebSocket.OPEN) return;
    replyInput.value = "";
    ws.send(JSON.stringify({ t: "msg", id: selected, text }));
    const m = { from: "admin", text, ts: Date.now() };
    const t = threads.get(selected);
    if (t) { t.push(m); appendMsg(m); scrollBottom(); }
    const c = convs.get(selected);
    if (c) {
      c.last = { from: "admin", text, ts: m.ts };
      c.updatedAt = m.ts;
      renderConvs();
    }
  });

  soundBtn.addEventListener("click", () => {
    soundOn = !soundOn;
    soundBtn.textContent = soundOn ? "🔔" : "🔕";
    soundBtn.style.opacity = soundOn ? "1" : ".55";
  });

  logout.addEventListener("click", () => {
    localStorage.removeItem(KEY);
    token = "";
    selected = null;
    convs.clear(); threads.clear(); unread.clear();
    if (ws) { try { ws.close(); } catch (_) {} ws = null; }
    showGate();
  });

  function updateNotifBanner() {
    if (!("Notification" in window)) { notifBanner.classList.remove("show"); return; }
    if (Notification.permission === "default") notifBanner.classList.add("show");
    else notifBanner.classList.remove("show");
  }
  notifBtn.addEventListener("click", () => {
    if (!("Notification" in window)) return;
    Notification.requestPermission().then(() => updateNotifBanner());
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      document.title = document.title.replace(/^•\s*/, "");
    }
  });
  replyInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) { /* submit padrão do form */ }
  });

  if (token) connect(); else showGate();
})();
