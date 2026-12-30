'use strict';
/* Shared by the host and student pages.

   There is no server behind this app. Phones and host find each other through free public
   MQTT message services, then talk directly over WebRTC. If a mobile network blocks the
   direct path, the same services carry the messages instead.

   Those services are public, so everything on them is encrypted between one phone and the
   host. The join code is a fingerprint of the host's key, which is how a phone knows that
   it reached the real host. */

const BROKERS = window.HU_BROKERS || [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
];
const ICE = window.HU_ICE || [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];

const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
const uid = () => hex(crypto.getRandomValues(new Uint8Array(16)));
const b64 = (buf) => { let s = ''; for (const x of new Uint8Array(buf)) s += String.fromCharCode(x); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const bytes = (s) => new TextEncoder().encode(s);
const sha = (data) => crypto.subtle.digest('SHA-256', data);

/** Tiny DOM builder. Text always goes in as text, never as HTML. */
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value' || k === 'checked' || k === 'disabled') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid);
  return el;
}

const clock = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const hrs = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return hrs ? `${hrs}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
};

/** Round timer: the ring empties as time passes. */
function dial() {
  const text = h('span', { class: 'time' });
  const el = h('div', { class: 'dial', role: 'timer', 'aria-label': 'Time left' }, text);
  return { el, set(left, total) {
    const t = clock(left);
    if (text.textContent !== t) text.textContent = t;
    el.style.setProperty('--left', Math.max(0, Math.min(1, left / total)).toFixed(4));
    el.classList.toggle('low', left < 60000);
    el.classList.toggle('long', t.length > 5);
  } };
}

/* ---------- keys and codes ---------- */
const CURVE = { name: 'ECDH', namedCurve: 'P-256' };
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // no I, L, O or U, which are easy to misread
const makeKeys = () => crypto.subtle.generateKey(CURVE, true, ['deriveBits']);
const publicOf = async (pair) => b64(await crypto.subtle.exportKey('raw', pair.publicKey));
async function codeOf(pub) {
  const d = new Uint8Array(await sha(unb64(pub)));
  let bits = 0n;
  for (let i = 0; i < 7; i++) bits = (bits << 8n) | BigInt(d[i]);
  let out = '';
  for (let i = 0; i < 10; i++) { out = ALPHABET[Number(bits & 31n)] + out; bits >>= 5n; }
  return out;
}
const readCode = (s) => {
  const c = String(s).toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/[^0-9A-Z]/g, '');
  return c.length === 10 && [...c].every((x) => ALPHABET.includes(x)) ? c : null;
};
const showCode = (c) => `${c.slice(0, 5)}-${c.slice(5)}`;
const pidOf = async (pub) => hex(await sha(unb64(pub))).slice(0, 32);

/** Encrypts between one phone and the host. */
class Seal {
  static async make(priv, theirPub, code, pid, isHost) {
    const pub = await crypto.subtle.importKey('raw', unb64(theirPub), CURVE, false, []);
    const secret = await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, priv, 256);
    const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
    const s = new Seal();
    s.key = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: bytes(code), info: bytes(pid) }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    s.mine = bytes(isHost ? 'host' : 'phone');
    s.theirs = bytes(isHost ? 'phone' : 'host');
    return s;
  }
  async lock(m) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    return { iv: b64(iv), d: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: this.mine }, this.key, bytes(JSON.stringify(m)))) };
  }
  async open(m) {
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(m.iv), additionalData: this.theirs }, this.key, unb64(m.d))));
  }
}

/** One topic to listen on, several services at once. A message that arrives twice is used once. */
class Bus {
  constructor({ listen, onmessage, onstatus }) {
    this.seen = new Set();
    this.since = Date.now(); // when contact was last lost
    this.clients = BROKERS.map((url) => {
      const c = mqtt.connect(url, { clean: true, keepalive: 30, reconnectPeriod: 2500, connectTimeout: 9000, queueQoSZero: false, clientId: `hu${uid().slice(0, 18)}` });
      c.on('connect', () => c.subscribe(listen, { qos: 0 }, (err) => { c.usable = !err; onstatus(); }));
      c.on('close', () => { if (c.usable) { c.usable = false; if (!this.count) this.since = Date.now(); onstatus(); } });
      c.on('error', () => {});
      c.on('message', (_, raw) => {
        let m;
        try { m = JSON.parse(raw.toString()); } catch { return; }
        if (!m || typeof m !== 'object' || typeof m.id !== 'string' || this.seen.has(m.id)) return;
        this.seen.add(m.id);
        if (this.seen.size > 4000) this.seen.delete(this.seen.values().next().value);
        onmessage(m);
      });
      return c;
    });
    this.wake = () => { if (!document.hidden) for (const c of this.clients) if (!c.connected && !c.disconnecting) c.reconnect(); };
    document.addEventListener('visibilitychange', this.wake);
    addEventListener('online', this.wake);
  }
  get count() { return this.clients.filter((c) => c.usable).length; }
  send(topic, m) {
    const text = JSON.stringify({ ...m, id: uid() });
    for (const c of this.clients) if (c.usable) c.publish(topic, text, { qos: 0 });
  }
  close() {
    document.removeEventListener('visibilitychange', this.wake);
    removeEventListener('online', this.wake);
    for (const c of this.clients) c.end(true);
  }
}
const room = async (code) => `hands-up/${hex(await sha(bytes(`room ${code}`))).slice(0, 32)}`;

/* ---------- direct connection ---------- */
const DEAD_MS = 10000;     // both sides talk every 3s, so this much silence means the path is gone
const CONNECT_MS = 15000;

class Link {
  /** signal(data) and relay(data) go through the message services. The host makes the offers. */
  constructor({ offers, signal, relay, onmessage, onpath }) {
    Object.assign(this, { offers, signal, relay, onmessage, onpath: onpath || (() => {}), fails: 0, attempt: 0 });
    this.watch = setInterval(() => { if (this.direct && Date.now() - this.rx > DEAD_MS) this.drop(); }, 2000);
    if (offers) this.connect();
  }
  get direct() { return !!this.dc && this.dc.readyState === 'open'; }

  send(m) {
    if (this.direct) {
      try { this.dc.send(JSON.stringify(m)); return; } catch { /* use the message services instead */ }
    }
    this.relay(m);
  }

  setup() {
    this.reset();
    if (typeof RTCPeerConnection === 'undefined') return null;
    let pc;
    try { pc = new RTCPeerConnection({ iceServers: ICE }); } catch { return null; }
    this.pc = pc;
    pc.onconnectionstatechange = () => { if (this.pc === pc && pc.connectionState === 'failed') this.drop(); };
    this.connectTimer = setTimeout(() => { if (this.pc === pc && !this.direct) this.drop(); }, CONNECT_MS);
    return pc;
  }
  use(dc) {
    this.dc = dc;
    const opened = () => { this.rx = Date.now(); this.fails = 0; clearTimeout(this.connectTimer); this.onpath(true); };
    dc.onopen = opened;
    dc.onmessage = (e) => { this.rx = Date.now(); this.onmessage(JSON.parse(e.data)); };
    dc.onclose = () => { if (this.dc === dc) this.drop(); };
    if (dc.readyState === 'open') opened();
  }
  /** Sends the description once, with its network candidates inside, to keep messages few. */
  async describe(pc, desc) {
    await pc.setLocalDescription(desc);
    if (pc.iceGatheringState !== 'complete') {
      await new Promise((ok) => {
        const t = setTimeout(ok, 2000);
        pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); ok(); } });
      });
    }
    if (this.pc === pc) this.signal({ n: this.attempt, desc: { type: pc.localDescription.type, sdp: pc.localDescription.sdp } });
  }
  async connect() {
    clearTimeout(this.retryTimer);
    this.attempt++;
    const pc = this.setup();
    if (!pc) return;
    this.use(pc.createDataChannel('quiz'));
    try { await this.describe(pc, await pc.createOffer()); } catch { if (this.pc === pc) this.drop(); }
  }
  async onsignal(d) {
    try {
      if (d.desc?.type === 'offer' && !this.offers) {
        this.attempt = d.n;
        const pc = this.setup();
        if (!pc) return;
        pc.ondatachannel = (e) => { if (this.pc === pc) this.use(e.channel); };
        await pc.setRemoteDescription(d.desc);
        await this.describe(pc, await pc.createAnswer());
      } else if (d.desc?.type === 'answer' && this.offers && d.n === this.attempt && this.pc) {
        await this.pc.setRemoteDescription(d.desc);
      }
    } catch { /* the connect timer cleans up, and the message services carry on meanwhile */ }
  }
  reset() {
    clearTimeout(this.connectTimer);
    const { pc, dc } = this;
    this.pc = this.dc = null;
    if (dc) dc.onclose = dc.onmessage = dc.onopen = null;
    if (pc) { pc.onconnectionstatechange = pc.ondatachannel = null; pc.close(); }
  }
  drop() {
    this.reset();
    this.onpath(false);
    if (this.offers && ++this.fails <= 3) {
      clearTimeout(this.retryTimer);
      this.retryTimer = setTimeout(() => this.connect(), 4000 * 2 ** this.fails);
    }
  }
  close() {
    clearInterval(this.watch); clearTimeout(this.retryTimer);
    this.reset();
  }
}
