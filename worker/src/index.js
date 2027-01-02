// VERION — Worker: chat ao vivo + loja/licenças (Cloudflare Workers + Durable Objects)

const MAX_TEXT = 2000;
const MAX_MESSAGES = 600;

const PLANS = {
  "24h": { id: "24h", name: "Licença 24 horas", days: 1, priceCents: 1990, desc: "Para desbloquear no mesmo dia." },
  "7d": { id: "7d", name: "Licença 7 dias", days: 7, priceCents: 3990, desc: "Uma semana de uso." },
  "30d": { id: "30d", name: "Licença 30 dias", days: 30, priceCents: 6990, desc: "Melhor custo para assistências." },
};

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
      "cache-control": "no-store",
      ...extra,
    },
  });
}

function clean(text) {
  return String(text == null ? "" : text).replace(/\r/g, "").trim().slice(0, MAX_TEXT);
}

function validDevice(v) {
  return /^VN-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$/.test(String(v || ""));
}

const DEFAULT_ORIGINS = [
  "https://verion-assistencia-oficial.pages.dev",
  "https://moonxy7.github.io",
];

function allowedOrigins(env) {
  const raw = String((env && env.ALLOWED_ORIGINS) || "").trim();
  return raw ? raw.split(",").map((x) => x.trim()).filter(Boolean) : DEFAULT_ORIGINS;
}

function safeEqual(a, b) {
  const ea = new TextEncoder().encode(String(a == null ? "" : a));
  const eb = new TextEncoder().encode(String(b == null ? "" : b));
  if (ea.length !== eb.length) return false;
  let diff = 0;
  for (let i = 0; i < ea.length; i++) diff |= ea[i] ^ eb[i];
  return diff === 0;
}

// Só libera quando o pagamento aprovado no Mercado Pago é realmente o Pix
// daquele pedido, pelo valor exato e com a mesma referência externa.
function mpPaymentMatches(order, payment) {
  if (!order || !payment) return false;
  if (payment.status !== "approved") return false;
  if (String(payment.external_reference || "") !== String(order.id)) return false;
  const paidCents = Math.round(Number(payment.transaction_amount || 0) * 100);
  if (paidCents !== Number(order.amountCents || 0)) return false;
  if (payment.payment_method_id && payment.payment_method_id !== "pix") return false;
  return true;
}

function b64url(bytes) {
  let bin = "";
  const arr = new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function rawToDer(sig) {
  // WebCrypto ECDSA devolve r||s (64 bytes); Java espera DER.
  const arr = new Uint8Array(sig);
  let r = Array.from(arr.slice(0, 32));
  let s = Array.from(arr.slice(32));
  const trim = (x) => {
    while (x.length > 1 && x[0] === 0) x.shift();
    if (x[0] & 0x80) x.unshift(0);
    return x;
  };
  r = trim(r);
  s = trim(s);
  const body = [0x02, r.length, ...r, 0x02, s.length, ...s];
  return new Uint8Array([0x30, body.length, ...body]);
}

async function signLicense(env, payloadObj) {
  const payload = b64url(new TextEncoder().encode(JSON.stringify(payloadObj)));
  const jwk = JSON.parse(env.LICENSE_PRIVATE_KEY);
  const key = await crypto.subtle.importKey(
    "jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]
  );
  const sig = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new TextEncoder().encode(payload)
  );
  return payload + "." + b64url(rawToDer(sig));
}

function crc16(str) {
  let crc = 0xffff;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

function tlv(id, value) {
  return id + String(value.length).padStart(2, "0") + value;
}

function pixBrCode(key, merchantName, merchantCity, amountCents, txid) {
  const gui = tlv("00", "br.gov.bcb.pix") + tlv("01", key);
  const safeTxid = String(txid).replace(/[^A-Za-z0-9]/g, "").slice(0, 25) || "***";
  const payload =
    tlv("00", "01") +
    tlv("26", gui) +
    tlv("52", "0000") +
    tlv("53", "986") +
    tlv("54", (amountCents / 100).toFixed(2)) +
    tlv("58", "BR") +
    tlv("59", (merchantName || "VERION").toUpperCase().slice(0, 25)) +
    tlv("60", (merchantCity || "SAO PAULO").toUpperCase().slice(0, 15)) +
    tlv("62", tlv("05", safeTxid)) +
    "6304";
  return payload + crc16(payload);
}

function newId(prefix) {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  let hex = "";
  for (const b of bytes) hex += b.toString(16).padStart(2, "0");
  return prefix + hex;
}

async function mpCreatePix(env, order) {
  if (!env.MP_ACCESS_TOKEN) return null;
  const body = {
    transaction_amount: order.amountCents / 100,
    description: "VERION — " + order.planName,
    payment_method_id: "pix",
    external_reference: order.id,
    payer: { email: env.MP_PAYER_EMAIL || "pix@verion.com.br" },
  };
  const r = await fetch("https://api.mercadopago.com/v1/payments", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "authorization": "Bearer " + env.MP_ACCESS_TOKEN,
      "x-idempotency-key": order.id,
    },
    body: JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) return { error: data.message || "mp_error", status: r.status };
  const td = data.point_of_interaction && data.point_of_interaction.transaction_data;
  return {
    paymentId: String(data.id),
    qrCode: td && td.qr_code,
    qrBase64: td && td.qr_code_base64,
    ticketUrl: td && td.ticket_url,
  };
}

async function mpGetPayment(env, paymentId) {
  if (!env.MP_ACCESS_TOKEN) return null;
  const r = await fetch("https://api.mercadopago.com/v1/payments/" + encodeURIComponent(paymentId), {
    headers: { authorization: "Bearer " + env.MP_ACCESS_TOKEN },
  });
  if (!r.ok) return null;
  return r.json();
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const path = url.pathname;
    const origin = req.headers.get("origin") || "";
    const origins = allowedOrigins(env);
    const isAdminPath = path.startsWith("/api/admin/");
    const originAllowed = !origin || origins.includes(origin);

    if (isAdminPath && !originAllowed) {
      return json({ error: "forbidden_origin" }, 403);
    }

    if (req.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-origin": isAdminPath ? (origin || "*") : "*",
          "access-control-allow-methods": "GET,POST,DELETE,OPTIONS",
          "access-control-allow-headers": "content-type, authorization",
          "access-control-max-age": "86400",
          "vary": "Origin",
        },
      });
    }

    if (path === "/api/ws") {
      const id = env.CHAT.idFromName("global");
      return env.CHAT.get(id).fetch(req);
    }

    if (path === "/api/plans" && req.method === "GET") {
      return json({ plans: Object.values(PLANS), pixReady: Boolean(env.MP_ACCESS_TOKEN || env.PIX_KEY) });
    }

    if (path === "/api/orders" && req.method === "POST") {
      let body;
      try { body = await req.json(); } catch (_) { return json({ error: "bad_json" }, 400); }
      const plan = PLANS[body.plan];
      if (!plan) return json({ error: "invalid_plan" }, 400);
      if (!validDevice(body.device)) return json({ error: "invalid_device" }, 400);

      const stub = env.STORE.get(env.STORE.idFromName("global"));
      const gateRes = await stub.fetch("https://store/", {
        method: "POST",
        body: JSON.stringify({
          action: "order_gate",
          device: String(body.device).toUpperCase(),
          ip: req.headers.get("cf-connecting-ip") || "0.0.0.0",
        }),
      });
      const gate = await gateRes.json().catch(() => ({}));
      if (!gateRes.ok) return json({ error: gate.error || "limit" }, gateRes.status || 429);

      const order = {
        id: newId("o"),
        plan: plan.id,
        planName: plan.name,
        days: plan.days,
        amountCents: plan.priceCents,
        device: String(body.device).toUpperCase(),
        name: clean(body.name).slice(0, 60),
        status: "pending",
        createdAt: Date.now(),
        pixMode: null,
        pixCode: null,
        qrBase64: null,
        ticketUrl: null,
        mpPaymentId: null,
      };

      const pix = await mpCreatePix(env, order);
      if (pix && !pix.error) {
        order.pixMode = "mp";
        order.pixCode = pix.qrCode;
        order.qrBase64 = pix.qrBase64 || null;
        order.ticketUrl = pix.ticketUrl || null;
        order.mpPaymentId = pix.paymentId;
      } else if (env.PIX_KEY) {
        order.pixMode = "manual";
        order.pixCode = pixBrCode(
          env.PIX_KEY,
          env.PIX_MERCHANT_NAME || "VERION",
          env.PIX_MERCHANT_CITY || "SAO PAULO",
          order.amountCents,
          order.id
        );
      } else {
        return json({ error: "payment_unavailable" }, 503);
      }

      const r = await stub.fetch("https://store/", {
        method: "POST",
        body: JSON.stringify({ action: "create_order", order }),
      });
      const data = await r.json();
      if (!r.ok) return json({ error: data.error || "order_failed" }, 500);
      return json({
        order: {
          id: order.id,
          status: order.status,
          plan: order.plan,
          planName: order.planName,
          amountCents: order.amountCents,
          pixMode: order.pixMode,
          pixCode: order.pixCode,
          qrBase64: order.qrBase64,
          ticketUrl: order.ticketUrl,
          device: order.device,
        },
      });
    }

    if (path.startsWith("/api/orders/") && req.method === "GET") {
      const id = path.slice("/api/orders/".length);
      const stub = env.STORE.get(env.STORE.idFromName("global"));
      const r = await stub.fetch("https://store/", {
        method: "POST",
        body: JSON.stringify({ action: "get_order", id }),
      });
      const data = await r.json();
      if (!r.ok) return json({ error: data.error || "not_found" }, r.status || 404);
      let order = data.order;

      // Fallback sem webhook: consulta o Mercado Pago direto enquanto o pedido está pendente.
      if (order && order.status !== "paid" && order.mpPaymentId && env.MP_ACCESS_TOKEN) {
        const payment = await mpGetPayment(env, order.mpPaymentId);
        if (mpPaymentMatches(order, payment)) {
          await stub.fetch("https://store/", {
            method: "POST",
            body: JSON.stringify({ action: "confirm_order", id: order.id, mpPaymentId: String(order.mpPaymentId) }),
          });
          const r2 = await stub.fetch("https://store/", {
            method: "POST",
            body: JSON.stringify({ action: "get_order", id: order.id }),
          });
          const d2 = await r2.json().catch(() => ({}));
          if (r2.ok && d2.order) order = d2.order;
        }
      }

      let licenseToken = null;
      if (order && order.status === "paid") {
        const lr = await stub.fetch("https://store/", {
          method: "POST",
          body: JSON.stringify({ action: "get_license", device: order.device }),
        });
        const ld = await lr.json().catch(() => ({}));
        if (lr.ok && ld.license && ld.license.exp > Math.floor(Date.now() / 1000)) {
          licenseToken = await signLicense(env, {
            d: ld.license.device,
            e: ld.license.exp,
            p: ld.license.plan,
            k: env.ASSET_KEY,
            i: Math.floor(ld.license.issuedAt / 1000),
          });
        }
      }
      return json({ order, license: licenseToken });
    }

    if (path === "/api/license" && req.method === "GET") {
      const device = url.searchParams.get("device") || "";
      if (!validDevice(device)) return json({ error: "invalid_device" }, 400);
      const stub = env.STORE.get(env.STORE.idFromName("global"));

      // Se o cliente pagou mas fechou o checkout antes da confirmação, o app
      // reconcilia aqui pelo Mercado Pago antes de responder.
      if (env.MP_ACCESS_TOKEN) {
        const pr = await stub.fetch("https://store/", {
          method: "POST",
          body: JSON.stringify({ action: "pending_orders_device", device }),
        });
        const pd = await pr.json().catch(() => ({}));
        for (const o of (pd.orders || [])) {
          if (!o.mpPaymentId) continue;
          const payment = await mpGetPayment(env, o.mpPaymentId);
          if (mpPaymentMatches(o, payment)) {
            await stub.fetch("https://store/", {
              method: "POST",
              body: JSON.stringify({ action: "confirm_order", id: o.id, mpPaymentId: String(o.mpPaymentId) }),
            });
          }
        }
      }

      const r = await stub.fetch("https://store/", {
        method: "POST",
        body: JSON.stringify({ action: "get_license", device }),
      });
      const data = await r.json();
      if (!r.ok || !data.license) return json({ error: "no_license", status: "pending" }, 404);
      const now = Math.floor(Date.now() / 1000);
      if (data.license.exp <= now) return json({ error: "expired" }, 404);
      const token = await signLicense(env, {
        d: data.license.device,
        e: data.license.exp,
        p: data.license.plan,
        k: env.ASSET_KEY,
        i: Math.floor(data.license.issuedAt / 1000),
      });
      return json({ license: token, exp: data.license.exp, plan: data.license.plan });
    }

    if (path === "/api/webhooks/mercadopago" && req.method === "POST") {
      let body;
      try { body = await req.json(); } catch (_) { return json({ ok: true }); }
      const paymentId = body.data && body.data.id;
      if (!paymentId) return json({ ok: true });
      const payment = await mpGetPayment(env, paymentId);
      if (!payment || payment.status !== "approved") return json({ ok: true });
      const orderId = String(payment.external_reference || "");
      if (!orderId) return json({ ok: true });
      const stub = env.STORE.get(env.STORE.idFromName("global"));
      const or = await stub.fetch("https://store/", {
        method: "POST",
        body: JSON.stringify({ action: "get_order", id: orderId }),
      });
      const od = await or.json().catch(() => ({}));
      if (!or.ok || !mpPaymentMatches(od.order, payment)) return json({ ok: true });
      const r = await stub.fetch("https://store/", {
        method: "POST",
        body: JSON.stringify({ action: "confirm_order", id: orderId, mpPaymentId: String(paymentId) }),
      });
      const data = await r.json().catch(() => ({}));
      return json({ ok: r.ok, confirmed: Boolean(data.paid) });
    }

    // ---- rotas administrativas (Bearer ADMIN_TOKEN) ----
    if (path.startsWith("/api/admin/")) {
      const adminOrigin = origin || "*";
      const aj = (data, status = 200) => json(data, status, {
        "access-control-allow-origin": adminOrigin,
        "vary": "Origin",
      });
      const auth = req.headers.get("authorization") || "";
      if (!env.ADMIN_TOKEN || !safeEqual(auth, "Bearer " + env.ADMIN_TOKEN)) {
        return aj({ error: "unauthorized" }, 401);
      }
      const stub = env.STORE.get(env.STORE.idFromName("global"));
      const sub = path.slice("/api/admin/".length);

      if (sub === "orders" && req.method === "GET") {
        const r = await stub.fetch("https://store/", {
          method: "POST",
          body: JSON.stringify({ action: "list_orders" }),
        });
        const data = await r.json();
        return aj(data);
      }
      if (sub.startsWith("orders/") && sub.endsWith("/confirm") && req.method === "POST") {
        const id = sub.slice("orders/".length, -"/confirm".length);
        const r = await stub.fetch("https://store/", {
          method: "POST",
          body: JSON.stringify({ action: "confirm_order", id, manual: true }),
        });
        const data = await r.json();
        return aj(data, r.ok ? 200 : 400);
      }
      if (sub.startsWith("orders/") && req.method === "DELETE") {
        const id = sub.slice("orders/".length);
        const r = await stub.fetch("https://store/", {
          method: "POST",
          body: JSON.stringify({ action: "delete_order", id }),
        });
        const data = await r.json();
        return aj(data, r.ok ? 200 : 400);
      }
      if (sub === "licenses" && req.method === "GET") {
        const r = await stub.fetch("https://store/", {
          method: "POST",
          body: JSON.stringify({ action: "list_licenses" }),
        });
        const data = await r.json();
        return aj(data);
      }
      if (sub === "licenses/expire" && req.method === "POST") {
        let body;
        try { body = await req.json(); } catch (_) { return aj({ error: "bad_json" }, 400); }
        if (!validDevice(body.device)) return aj({ error: "invalid_device" }, 400);
        const r = await stub.fetch("https://store/", {
          method: "POST",
          body: JSON.stringify({ action: "expire_license", device: String(body.device).toUpperCase() }),
        });
        const data = await r.json();
        return aj(data, r.ok ? 200 : 400);
      }
      if (sub === "licenses" && req.method === "POST") {
        let body;
        try { body = await req.json(); } catch (_) { return aj({ error: "bad_json" }, 400); }
        if (!validDevice(body.device)) return aj({ error: "invalid_device" }, 400);
        const days = Math.max(1, Math.min(3650, Number(body.days) || 1));
        const r = await stub.fetch("https://store/", {
          method: "POST",
          body: JSON.stringify({
            action: "create_license",
            device: String(body.device).toUpperCase(),
            plan: String(body.plan || "manual"),
            days,
          }),
        });
        const data = await r.json();
        return aj(data, r.ok ? 200 : 400);
      }
      if (sub === "license" && req.method === "GET") {
        const device = url.searchParams.get("device") || "";
        if (!validDevice(device)) return aj({ error: "invalid_device" }, 400);
        const r = await stub.fetch("https://store/", {
          method: "POST",
          body: JSON.stringify({ action: "get_license", device }),
        });
        const data = await r.json();
        if (!r.ok || !data.license) return aj({ license: null }, 404);
        const token = await signLicense(env, {
          d: data.license.device,
          e: data.license.exp,
          p: data.license.plan,
          k: env.ASSET_KEY,
          i: Math.floor(data.license.issuedAt / 1000),
        });
        return aj({ license: token, exp: data.license.exp, plan: data.license.plan });
      }
      return aj({ error: "not_found" }, 404);
    }

    if (path === "/" || path === "/health") {
      return json({
        ok: true,
        service: "verion-api",
        pix: Boolean(env.MP_ACCESS_TOKEN || env.PIX_KEY),
        mp: Boolean(env.MP_ACCESS_TOKEN),
      });
    }
    return json({ error: "not_found" }, 404);
  },
};

/* ===================================================================== */
/* ============================ CHAT =================================== */
/* ===================================================================== */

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

  sockets() { return this.state.getWebSockets(); }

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
        if (!this.env.ADMIN_TOKEN || !safeEqual(data.token, this.env.ADMIN_TOKEN)) {
          this.send(ws, { t: "error", error: "unauthorized" });
          try { ws.close(4003, "unauthorized"); } catch (_) {}
          return;
        }
        ws.serializeAttachment({ role: "admin" });
        this.send(ws, { t: "convs", convs: this.allSummaries() });
        return;
      }
      const id = String(data.id || "").slice(0, 64);
      if (!/^[a-zA-Z0-9_-]{8,64}$/.test(id)) {
        this.send(ws, { t: "error", error: "bad_id" });
        return;
      }
      const name = clean(data.name).slice(0, 60) || "Visitante";
      let conv = this.convs.get(id);
      if (!conv) {
        if (this.convs.size >= 1500) {
          this.send(ws, { t: "error", error: "chat_full" });
          return;
        }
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
        let win = Number(att.msgWin) || 0;
        let cnt = Number(att.msgCount) || 0;
        if (!win || ts - win > 10000) { win = ts; cnt = 0; }
        if (cnt >= 25) return; // flood control: 25 mensagens por 10s
        ws.serializeAttachment({ ...att, msgWin: win, msgCount: cnt + 1 });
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
  }

  async webSocketClose(ws) { try { ws.close(); } catch (_) {} }
  async webSocketError(ws) { try { ws.close(); } catch (_) {} }
}

/* ===================================================================== */
/* ======================= LOJA / LICENÇAS ============================= */
/* ===================================================================== */

export class StoreRoom {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }

  async list(prefix) {
    const map = await this.state.storage.list({ prefix });
    return Array.from(map.values());
  }

  async fetch(req) {
    let body;
    try { body = await req.json(); } catch (_) { return json({ error: "bad_request" }, 400); }
    const action = body.action;

    if (action === "order_gate") {
      const now = Date.now();
      const hour = Math.floor(now / 3600000);
      const ipKey = "rl:" + String(body.ip || "x").slice(0, 64) + ":" + hour;
      const count = Number(await this.state.storage.get(ipKey)) || 0;
      if (count >= 30) return json({ error: "rate_limited" }, 429);
      const orders = await this.list("order:");
      const pending = orders.filter(
        (o) => o.device === body.device && o.status !== "paid" && now - o.createdAt < 30 * 60 * 1000
      );
      if (pending.length >= 3) return json({ error: "too_many_pending" }, 409);
      await this.state.storage.put(ipKey, count + 1);
      const lastClean = Number(await this.state.storage.get("rl_clean")) || 0;
      if (now - lastClean > 6 * 3600 * 1000) {
        const keys = await this.state.storage.list({ prefix: "rl:" });
        for (const [k] of keys) {
          if (!k.endsWith(":" + hour)) await this.state.storage.delete(k);
        }
        await this.state.storage.put("rl_clean", now);
      }
      return json({ ok: true });
    }

    if (action === "create_order") {
      const order = body.order;
      if (!order || !order.id) return json({ error: "bad_order" }, 400);
      await this.state.storage.put("order:" + order.id, order);
      return json({ ok: true, order });
    }

    if (action === "list_licenses") {
      const licenses = await this.list("license:");
      licenses.sort((a, b) => b.exp - a.exp);
      return json({ licenses });
    }

    if (action === "get_order") {
      const order = await this.state.storage.get("order:" + body.id);
      if (!order) return json({ error: "not_found" }, 404);
      const pub = { ...order };
      delete pub.name;
      return json({ order: pub });
    }

    if (action === "list_orders") {
      const orders = await this.list("order:");
      orders.sort((a, b) => b.createdAt - a.createdAt);
      return json({ orders });
    }

    if (action === "confirm_order") {
      const order = await this.state.storage.get("order:" + body.id);
      if (!order) return json({ error: "not_found" }, 404);
      if (order.status === "paid") return json({ ok: true, paid: true, order });
      const now = Date.now();
      const license = {
        device: order.device,
        plan: order.plan,
        orderId: order.id,
        issuedAt: now,
        exp: Math.floor(now / 1000) + order.days * 86400,
      };
      order.status = "paid";
      order.paidAt = now;
      order.expiresAt = license.exp;
      delete order.revokedAt;
      delete order.revokedBy;
      if (body.mpPaymentId) order.mpPaymentId = body.mpPaymentId;
      if (body.manual) order.confirmedBy = "admin";
      await this.state.storage.put("order:" + order.id, order);
      await this.state.storage.put("license:" + order.device, license);
      return json({ ok: true, paid: true, order, license });
    }

    if (action === "pending_orders_device") {
      const orders = await this.list("order:");
      const pending = orders.filter((o) => o.device === body.device && o.status !== "paid");
      return json({ orders: pending });
    }

    if (action === "delete_order") {
      const id = String(body.id || "");
      const order = await this.state.storage.get("order:" + id);
      if (!order) return json({ error: "not_found" }, 404);
      await this.state.storage.delete("order:" + id);
      return json({ ok: true, deleted: id });
    }

    if (action === "get_license") {
      const license = await this.state.storage.get("license:" + body.device);
      if (!license) return json({ error: "not_found" }, 404);
      return json({ license });
    }

    if (action === "expire_license") {
      const key = "license:" + body.device;
      const existing = await this.state.storage.get(key);
      if (!existing) return json({ error: "not_found" }, 404);
      await this.state.storage.delete(key);
      const now = Date.now();
      const orders = await this.list("order:");
      for (const o of orders) {
        const match = existing.orderId ? o.id === existing.orderId : o.device === body.device;
        if (match && o.status === "paid" && !o.revokedAt) {
          o.revokedAt = now;
          o.revokedBy = "admin";
          await this.state.storage.put("order:" + o.id, o);
        }
      }
      return json({ ok: true, expired: body.device, orderId: existing.orderId || null });
    }

    if (action === "create_license") {
      const now = Date.now();
      const license = {
        device: body.device,
        plan: body.plan || "manual",
        orderId: "manual-" + now,
        issuedAt: now,
        exp: Math.floor(now / 1000) + (Number(body.days) || 1) * 86400,
      };
      await this.state.storage.put("license:" + body.device, license);
      return json({ ok: true, license });
    }

    return json({ error: "unknown_action" }, 400);
  }
}
