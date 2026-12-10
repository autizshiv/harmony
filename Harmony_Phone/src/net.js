// Family alerts and ElevenLabs calls go out through the phone's own HTTP stack (CapacitorHttp), like the
// Mac app's main process does, so browser CORS rules never block them. Same hosts as the Mac app only.
const ALERT_HOSTS = new Set(['api.telegram.org', 'ntfy.sh']);
const EL_PATH = /^\/v[12]\/(text-to-speech\/[A-Za-z0-9]{6,40}(\?output_format=[a-z0-9_]{3,20})?|voices|speech-to-text)$/;

export function b64ToBytes(b64) {
  const bin = atob(String(b64 || '')), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const header = (h, name) => { for (const k in h || {}) if (k.toLowerCase() === name) return String(h[k]); return ''; };

export function makeNet(http, fetchFn) {
  async function post(url, body, contentType) {
    let u; try { u = new URL(String(url)); } catch (e) { return { status: 0, text: 'bad url' }; }
    if (u.protocol !== 'https:' || !ALERT_HOSTS.has(u.hostname)) return { status: 0, text: 'host not allowed' };
    try {
      const r = await http.request({ url: u.toString(), method: 'POST', data: String(body || '').slice(0, 20000),
        headers: { 'Content-Type': String(contentType || 'text/plain') }, responseType: 'text', connectTimeout: 12000, readTimeout: 12000 });
      return { status: r.status, text: typeof r.data === 'string' ? r.data : JSON.stringify(r.data) };
    } catch (e) { throw Object.assign(new Error('offline'), { code: 'offline' }); }
  }

  async function eleven(req) {
    const p = String((req && req.path) || ''), method = req && req.method === 'POST' ? 'POST' : 'GET';
    if (!EL_PATH.test(p)) return { status: 0, text: 'path not allowed' };
    const key = String((req && req.key) || '').slice(0, 200), url = 'https://api.elevenlabs.io' + p;
    try {
      if (req.wav) {
        // a recorded clip: multipart upload from the page (ElevenLabs accepts browser calls)
        const fd = new FormData();
        for (const [k, v] of Object.entries(req.fields || {})) fd.append(String(k), String(v));
        fd.append('file', new Blob([req.wav], { type: 'audio/wav' }), 'speech.wav');
        const r = await fetchFn(url, { method, headers: { 'xi-api-key': key }, body: fd });
        return { status: r.status, text: (await r.text()).slice(0, 200000) };
      }
      const headers = { 'xi-api-key': key };
      if (req.json) headers['Content-Type'] = 'application/json';
      const r = await http.request({ url, method, headers, data: req.json ? req.json : undefined,
        responseType: /text-to-speech/.test(p) ? 'arraybuffer' : 'text', connectTimeout: 15000, readTimeout: 25000 });
      const ct = header(r.headers, 'content-type');
      // audio arrives as base64; error answers arrive as text or already-parsed JSON
      if (/text-to-speech/.test(p) && r.status >= 200 && r.status < 300 && !/json|text/.test(ct) && typeof r.data === 'string') {
        return { status: r.status, bytes: b64ToBytes(r.data) };
      }
      return { status: r.status, text: (typeof r.data === 'string' ? r.data : JSON.stringify(r.data)).slice(0, 200000) };
    } catch (e) {
      return { status: 0, text: /timeout/i.test(String(e && e.message)) ? 'timeout' : 'offline' };
    }
  }
  return { post, eleven };
}
