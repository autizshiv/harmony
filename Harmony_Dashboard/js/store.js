/* Harmony companion settings and chat memory, kept in this browser only.
   Falls back to memory for the session when localStorage is blocked (e.g. some previews). */
window.Harmony = window.Harmony || {};
(function (H) {
  'use strict';
  const K = { profile: 'harmony.companion.profile', history: 'harmony.companion.history', key: 'harmony.gemini.key', eleven: 'harmony.eleven.key', alerts: 'harmony.alerts', sessions: 'harmony.breath.sessions', nudges: 'harmony.nudges' };
  const DEFAULTS = Object.freeze({ animal: 'panda', fur: 'classic', accessory: 'none', name: 'Bao', userName: '', voice: 'Leda', elevenVoice: '', voiceOn: true, handsFree: false });
  const DEFAULT_NAMES = Object.freeze({ panda: 'Bao', cat: 'Miso', bunny: 'Mochi', bear: 'Teddy' });
  const MAX = 20;

  let ls = null;
  try { ls = window.localStorage; const t = '__harmony_probe'; ls.setItem(t, '1'); ls.removeItem(t); } catch (e) { ls = null; }
  const mem = {};
  const get = k => { if (ls) { try { return ls.getItem(k); } catch (e) { /* fall through */ } } return k in mem ? mem[k] : null; };
  const set = (k, v) => { mem[k] = v; if (ls) { try { ls.setItem(k, v); } catch (e) { /* keep in memory */ } } };
  const del = k => { delete mem[k]; if (ls) { try { ls.removeItem(k); } catch (e) { /* ignore */ } } };
  const json = (k, fb) => { try { const v = JSON.parse(get(k)); return v == null ? fb : v; } catch (e) { return fb; } };

  function profile() { const p = json(K.profile, {}); return Object.assign({}, DEFAULTS, p && typeof p === 'object' ? p : {}); }
  function saveProfile(p) { const n = Object.assign(profile(), p || {}); set(K.profile, JSON.stringify(n)); return n; }
  function history() { const h = json(K.history, []); return Array.isArray(h) ? h.filter(x => x && (x.role === 'user' || x.role === 'model') && typeof x.text === 'string').slice(-MAX) : []; }
  function pushHistory(role, text) { const h = history(); h.push({ role, text: String(text) }); set(K.history, JSON.stringify(h.slice(-MAX))); }
  function clearHistory() { del(K.history); }
  function key() { return get(K.key) || ''; }
  function setKey(k) { const v = String(k || '').trim(); if (v) set(K.key, v); else del(K.key); }
  // ElevenLabs (optional natural voice): its own key, kept on this computer and sent only to ElevenLabs.
  // Its keys start with "sk_" (Gemini keys start with "AIza" or "AQ.").
  const looksEleven = k => /^sk_[A-Za-z0-9]{20,}$/.test(String(k || '').trim());
  function elevenKey() { return get(K.eleven) || ''; }
  function setElevenKey(k) { const v = String(k || '').trim(); if (v) set(K.eleven, v); else del(K.eleven); }
  // An ElevenLabs key pasted into the Gemini box earlier: move it where it belongs. True if it moved.
  function fixSwappedKey() { const k = key(); if (!looksEleven(k)) return false; if (!elevenKey()) setElevenKey(k); del(K.key); return true; }

  // Family alerts: the bot token stays in this browser and is sent only to Telegram.
  const ALERT_DEFAULTS = Object.freeze({ token: '', chats: '', ntfy: '', wearer: '', sound: true });
  function alerts() { const a = json(K.alerts, {}); return Object.assign({}, ALERT_DEFAULTS, a && typeof a === 'object' ? a : {}); }
  function saveAlerts(a) { const n = Object.assign(alerts(), a || {}); set(K.alerts, JSON.stringify(n)); return n; }
  // Small logs for the paper: breathing sessions and companion check-ins (last 50 each).
  const list = k => { const v = json(k, []); return Array.isArray(v) ? v : []; };
  const pushList = (k, x) => { const v = list(k); v.push(x); set(k, JSON.stringify(v.slice(-50))); return v.slice(-50); };
  const sessions = () => list(K.sessions), pushSession = x => pushList(K.sessions, x);
  const nudges = () => list(K.nudges), pushNudge = x => pushList(K.nudges, x);
  function updateNudge(at, patch) { const v = list(K.nudges); const n = v.find(x => x.at === at); if (n) { Object.assign(n, patch); set(K.nudges, JSON.stringify(v)); } }

  H.Store = { DEFAULTS, DEFAULT_NAMES, profile, saveProfile, history, pushHistory, clearHistory, key, setKey, elevenKey, setElevenKey, looksEleven, fixSwappedKey, alerts, saveAlerts, sessions, pushSession, nudges, pushNudge, updateNudge, persistent: !!ls };
})(window.Harmony);
