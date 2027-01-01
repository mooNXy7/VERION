// VERION — chat em tempo real (Cloudflare Worker + Durable Object)
// Visitantes abrem o chat do site; o painel /admin.html recebe tudo ao vivo.

const MAX_TEXT = 2000;
const MAX_MESSAGES = 600;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*" },
  });
}

function clean(text) {
  return String(text == null ? "" : text).replace(/\r/g, "").trim().slice(0, MAX_TEXT);
}

function convSummary(conv) {
  const last = conv.messages.length ? conv.messages[conv.messages.length - 1] : null;
  return {
    id: conv.id,
    name: conv.name || "Visitante",
    createdAt: conv.createdAt,
    updatedAt: conv.updatedAt,
    count: conv.messages.length,
    last: last ? { from: last.from, text: last.text, ts: last.ts } : null,
  };
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === "/api/ws") {
      const id = env.CHAT.idFromName("global");
      return env.CHAT.get(id).fetch(req);
    }
    if (url.pathname === "/" || url.pathname === "/health") {
      return json({ ok: true, service: "verion-chat" });
    }
    return json({ error: "not_found" }, 404);
  },
};

export class ChatRoom {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.loaded = false;
    this.convs = new Map();
  }

  async ensureLoaded() {
    if (this.loaded) return;
    this.loaded = true;
    const map = await this.state.storage.list({ prefix: "conv:" });
    for (const [, conv] of map) this.convs.set(conv.id, conv);
  }

  async fetch(req) {
    if (req.headers.get("Upgrade") !== "websocket") return json({ error: "upgrade_required" }, 426);
    await this.ensureLoaded();
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.state.acceptWebSocket(server);
    server.serializeAttachment({ role: "pending" });
    return new Response(null, { status: 101, webSocket: client });
  }

  sockets() {
    return this.state.getWebSockets();
  }

  send(ws, obj) {
    try { ws.send(JSON.stringify(obj)); } catch (_) {}
  }

  broadcastAdmins(obj, except = null) {
    for (const ws of this.sockets()) {
      const att = ws.deserializeAttachment();
      if (!att || att.role !== "admin" || ws === except) continue;
      this.send(ws, obj);
    }
  }

  broadcastConv(conv, obj, except = null) {
    for (const ws of this.sockets()) {
      const att = ws.deserializeAttachment();
      if (!att || att.role !== "visitor" || att.id !== conv.id || ws === except) continue;
      this.send(ws, obj);
    }
  }

  async saveConv(conv) {
    if (conv.messages.length > MAX_MESSAGES) conv.messages = conv.messages.slice(-MAX_MESSAGES);
    await this.state.storage.put("conv:" + conv.id, conv);
  }

  allSummaries() {
    return Array.from(this.convs.values())
      .map(convSummary)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async webSocketMessage(ws, raw) {
    await this.ensureLoaded();
    let data;
    try { data = JSON.parse(typeof raw === "string" ? raw : new TextDecoder().decode(raw)); }
    catch (_) { return; }

    const att = ws.deserializeAttachment() || { role: "pending" };

    if (data.t === "hi") {
      if (data.role === "admin") {
        if (!this.env.ADMIN_TOKEN || data.token !== this.env.ADMIN_TOKEN) {
          this.send(ws, { t: "error", error: "unauthorized" });
          try { ws.close(4003, "unauthorized"); } catch (_) {}
          return;
        }
        ws.serializeAttachment({ role: "admin" });
        this.send(ws, { t: "convs", convs: this.allSummaries() });
        return;
      }
      // visitante
      const id = String(data.id || "").slice(0, 64);
      if (!/^[a-zA-Z0-9_-]{8,64}$/.test(id)) {
        this.send(ws, { t: "error", error: "bad_id" });
        return;
      }
      const name = clean(data.name).slice(0, 60) || "Visitante";
      let conv = this.convs.get(id);
      if (!conv) {
        conv = { id, name, createdAt: Date.now(), updatedAt: Date.now(), messages: [] };
        this.convs.set(id, conv);
        await this.saveConv(conv);
      } else if (data.name && clean(data.name).slice(0, 60)) {
        conv.name = clean(data.name).slice(0, 60);
        await this.saveConv(conv);
      }
      ws.serializeAttachment({ role: "visitor", id });
      this.send(ws, { t: "history", id, messages: conv.messages });
      this.broadcastAdmins({ t: "conv", conv: convSummary(conv) });
      return;
    }

    if (data.t === "list" && att.role === "admin") {
      this.send(ws, { t: "convs", convs: this.allSummaries() });
      return;
    }

    if (data.t === "open" && att.role === "admin") {
      const conv = this.convs.get(String(data.id || ""));
      if (!conv) { this.send(ws, { t: "error", error: "conv_not_found" }); return; }
      this.send(ws, { t: "thread", id: conv.id, name: conv.name, messages: conv.messages });
      return;
    }

    if (data.t === "msg") {
      const text = clean(data.text);
      if (!text) return;
      const ts = Date.now();
      if (att.role === "visitor") {
        const conv = this.convs.get(att.id);
        if (!conv) return;
        const msg = { from: "visitor", text, ts };
        conv.messages.push(msg);
        conv.updatedAt = ts;
        await this.saveConv(conv);
        this.broadcastConv(conv, { t: "msg", id: conv.id, ...msg }, ws);
        this.broadcastAdmins({ t: "msg", id: conv.id, name: conv.name, ...msg });
      } else if (att.role === "admin") {
        const id = String(data.id || "");
        const conv = this.convs.get(id);
        if (!conv) { this.send(ws, { t: "error", error: "conv_not_found" }); return; }
        const msg = { from: "admin", text, ts };
        conv.messages.push(msg);
        conv.updatedAt = ts;
        await this.saveConv(conv);
        this.broadcastConv(conv, { t: "msg", id: conv.id, ...msg });
        this.broadcastAdmins({ t: "msg", id: conv.id, name: conv.name, ...msg }, ws);
      }
      return;
    }

    if (data.t === "seen" && att.role === "admin") {
      this.broadcastAdmins({ t: "seen", id: String(data.id || "") }, ws);
    }
  }

  async webSocketClose(ws) {
    try { ws.close(); } catch (_) {}
  }

  async webSocketError(ws) {
    try { ws.close(); } catch (_) {}
  }
}
