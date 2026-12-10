/* Harmony family alerts: Telegram (main) and ntfy (optional second channel).
   The wearer's own bot token is kept in this browser (H.Store) and sent only to Telegram.
   Nothing here decides WHEN to alert; the engine does that. This only composes and sends. */
window.Harmony = window.Harmony || {};
(function (H) {
  'use strict';
  const TG = 'https://api.telegram.org/bot';
  const esc = v => String(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fail = (code, msg) => Object.assign(new Error(msg || code), { code });

  const tokenOk = t => /^\d{5,}:[\w-]{30,}$/.test(String(t || '').trim());
  const chatList = s => Array.from(new Set(String(s || '').split(/[\s,;]+/).map(x => x.trim()).filter(x => /^-?\d{3,}$/.test(x) || /^@[A-Za-z]\w{3,}$/.test(x))));
  function ntfyTarget(v) {
    v = String(v || '').trim(); if (!v) return null;
    const m = v.match(/^https:\/\/ntfy\.sh\/([\w-]{1,64})\/?$/i); // the public server; the desktop app only posts there
    if (m) return { server: 'https://ntfy.sh/', topic: m[1] };
    return /^[\w-]{1,64}$/.test(v) ? { server: 'https://ntfy.sh/', topic: v } : null;
  }
  const telegramReady = c => tokenOk(c.token) && chatList(c.chats).length > 0;
  const configured = c => !!c && (telegramReady(c) || !!ntfyTarget(c.ntfy));

  const mapUrl = fix => fix && isFinite(fix.lat) && isFinite(fix.lng) && (fix.lat || fix.lng) ? 'https://www.google.com/maps/search/?api=1&query=' + (+fix.lat).toFixed(6) + ',' + (+fix.lng).toFixed(6) : null;
  function ago(ms) { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? s + ' s' : s < 3600 ? Math.round(s / 60) + ' min' : Math.round(s / 3600) + ' h'; }
  const when = d => new Date(d).toLocaleString('en-IN', { hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short' });
  const WHAT = { sos: 'pressed SOS', user: 'asked for help', fall: 'may have fallen and is not answering', stress: 'has very high readings and is not answering', noreply: 'is not answering check-ins' };

  // Build one message for every channel. kind: emergency | clear | test | ack
  function compose(o) {
    const who = (o.wearer || '').trim() || 'The Harmony wearer', now = o.now || Date.now();
    const map = mapUrl(o.fix), fixAge = o.fix && o.fix.at ? ago(now - o.fix.at) : null;
    let title, lines = [];
    if (o.kind === 'emergency') {
      title = '🚨 Harmony: ' + who + ' ' + (WHAT[o.origin] || 'may need help');
      const why = (o.reasons || []).filter(Boolean).slice(0, 3);
      if (why.length) lines.push('Why: ' + why.join(' · '));
      if (o.hr) lines.push('Heart rate: ' + Math.round(o.hr) + ' bpm');
      lines.push(map ? { text: 'Location: ', link: 'Open in Google Maps', url: map, after: fixAge ? (o.fix.phone ? ' (phone location, ' : ' (GPS fix ') + fixAge + ' old)' : '' } : 'Location: no GPS fix yet');
      lines.push('Time: ' + when(now));
      lines.push('Please call them now. If you cannot reach them, call 112.');
    } else if (o.kind === 'clear') {
      title = '✅ Harmony: all clear';
      lines.push(who + ' cancelled the alert and says they are okay.');
      lines.push('Time: ' + when(now));
    } else if (o.kind === 'ack') {
      title = '👍 ' + (o.by || 'Someone') + ' is on it';
      lines.push((o.by || 'A family member') + ' has seen the alert about ' + who + '.');
    } else {
      title = '🧪 Harmony test alert';
      lines.push('Real alerts from ' + who + "'s band will arrive here with a map link. Nothing is wrong.");
      if (map) lines.push({ text: 'Current location: ', link: 'Open in Google Maps', url: map, after: '' });
    }
    const html = '<b>' + esc(title) + '</b>\n' + lines.map(l => typeof l === 'string' ? esc(l) : esc(l.text) + '<a href="' + esc(l.url) + '">' + esc(l.link) + '</a>' + esc(l.after)).join('\n');
    const plain = lines.map(l => typeof l === 'string' ? l : l.text + l.url + l.after).join('\n');
    return { kind: o.kind, title, html, plain, map, ackId: o.kind === 'emergency' ? o.ackId || null : null };
  }

  /* ---- transport: the desktop app posts from its main process (no CORS); a browser uses fetch ---- */
  function encode(params) {
    const u = new URLSearchParams();
    for (const k in params) if (params[k] != null) u.append(k, String(params[k]));
    return u.toString();
  }
  async function defaultPost(url, params, type) {
    const body = type === 'json' ? JSON.stringify(params) : encode(params);
    const ctype = type === 'json' ? 'text/plain;charset=UTF-8' : 'application/x-www-form-urlencoded;charset=UTF-8';
    const app = window.harmonyApp && window.harmonyApp.net;
    let status, text;
    if (app) { try { ({ status, text } = await app.post(url, body, ctype)); } catch (e) { throw fail('offline', e && e.message); } }
    else {
      // simple request (form or text body, no custom headers), so the browser sends no preflight
      const AC = window.AbortController, ctl = AC ? new AC() : null, t = ctl ? setTimeout(() => ctl.abort(), 12000) : 0;
      try { const r = await window.fetch(url, { method: 'POST', body, headers: { 'Content-Type': ctype }, signal: ctl && ctl.signal }); status = r.status; text = await r.text(); }
      catch (e) { throw fail('offline', e && e.message); }
      finally { clearTimeout(t); }
    }
    let json = null; try { json = JSON.parse(text); } catch (e) { /* not JSON */ }
    return { status, json, text };
  }

  function tgError(status, json, chat) {
    const d = (json && json.description) || '';
    if (status === 401 || status === 404) return 'the bot token is wrong';
    if (/chat not found/i.test(d)) return 'chat ' + chat + ' not found: that person must open your bot and tap Start first';
    if (/blocked by the user/i.test(d)) return 'chat ' + chat + ' blocked the bot';
    if (status === 429) return 'Telegram asked to slow down';
    return d || 'Telegram error ' + status;
  }
  async function tg(token, method, params, post) {
    const r = await post(TG + String(token).trim() + '/' + method, params, 'form');
    if (!r.json || !r.json.ok) throw fail('telegram', tgError(r.status, r.json, params && params.chat_id));
    return r.json.result;
  }

  // Send to every configured chat and topic. Resolves with one result per destination; never throws.
  async function send(cfg, msg, opts) {
    const post = (opts && opts.post) || defaultPost, clock = (opts && opts.clock) || (() => Date.now());
    const jobs = [];
    const timed = async (channel, to, fn) => { const t0 = clock(); try { await fn(); return { channel, to, ok: true, ms: clock() - t0 }; } catch (e) { return { channel, to, ok: false, ms: clock() - t0, error: e.code === 'offline' ? 'no connection' : e.message }; } };
    if (telegramReady(cfg)) for (const chat of chatList(cfg.chats)) {
      const markup = msg.ackId ? JSON.stringify({ inline_keyboard: [[{ text: "I've got it", callback_data: 'ack:' + msg.ackId }]] }) : null;
      jobs.push(timed('telegram', chat, () => tg(cfg.token, 'sendMessage', { chat_id: chat, text: msg.html, parse_mode: 'HTML', link_preview_options: JSON.stringify({ is_disabled: true }), reply_markup: markup }, post)));
    }
    const n = ntfyTarget(cfg.ntfy);
    if (n) jobs.push(timed('ntfy', n.topic, async () => {
      const body = { topic: n.topic, title: msg.title.replace(/^\S+\s/, ''), message: msg.plain, priority: msg.kind === 'emergency' ? 5 : 3, tags: [msg.kind === 'emergency' ? 'rotating_light' : msg.kind === 'test' ? 'test_tube' : 'white_check_mark'] };
      if (msg.map) { body.click = msg.map; body.actions = [{ action: 'view', label: 'Open map', url: msg.map }]; }
      const r = await post(n.server, body, 'json');
      if (r.status < 200 || r.status >= 300) throw fail('ntfy', 'ntfy error ' + r.status);
    }));
    return Promise.all(jobs);
  }

  function summary(results) {
    if (!results.length) return { ok: false, text: 'No family contacts set up' };
    const good = results.filter(r => r.ok), slow = Math.max(0, ...good.map(r => r.ms));
    const names = { telegram: 'Telegram', ntfy: 'ntfy' };
    const parts = ['telegram', 'ntfy'].map(ch => { const all = results.filter(r => r.channel === ch); if (!all.length) return ''; const ok = all.filter(r => r.ok).length; return names[ch] + ' ' + ok + '/' + all.length; }).filter(Boolean);
    const errs = Array.from(new Set(results.filter(r => !r.ok).map(r => r.error)));
    return { ok: good.length > 0, all: good.length === results.length, sent: good.length, text: parts.join(', ') + (good.length ? ' in ' + (slow / 1000).toFixed(1) + ' s' : '') + (errs.length ? '. Problem: ' + errs.join('; ') : '') };
  }

  // Chats that have messaged the bot recently ("Start"), so the user can pick IDs without hunting.
  async function findChats(token, opts) {
    const post = (opts && opts.post) || defaultPost;
    if (!tokenOk(token)) throw fail('token', 'That does not look like a bot token (it looks like 123456789:ABC…)');
    const ups = await tg(token, 'getUpdates', { timeout: 0, limit: 100 }, post);
    const seen = new Map();
    for (const u of ups || []) {
      const m = u.message || u.edited_message || u.my_chat_member || (u.callback_query && u.callback_query.message);
      const c = m && m.chat; if (!c) continue;
      const name = c.title || [c.first_name, c.last_name].filter(Boolean).join(' ') || c.username || String(c.id);
      seen.set(String(c.id), { id: String(c.id), name, type: c.type });
    }
    return Array.from(seen.values());
  }

  // Look once for an "I've got it" tap on this alert. Returns the first name of whoever tapped, or null.
  async function checkAck(token, ackId, state, opts) {
    const post = (opts && opts.post) || defaultPost;
    const ups = await tg(token, 'getUpdates', { offset: state.offset || undefined, timeout: 0, allowed_updates: JSON.stringify(['callback_query', 'message']) }, post);
    let by = null;
    for (const u of ups || []) {
      state.offset = u.update_id + 1;
      const q = u.callback_query; if (!q) continue;
      const mine = q.data === 'ack:' + ackId;
      try { await tg(token, 'answerCallbackQuery', { callback_query_id: q.id, text: mine ? 'Thank you. Harmony shows that you are on it.' : 'This alert is already closed.' }, post); } catch (e) { /* the tap still counts */ }
      if (mine && !by) by = (q.from && (q.from.first_name || q.from.username)) || 'A family member';
    }
    return by;
  }

  H.Alerts = { tokenOk, chatList, ntfyTarget, configured, telegramReady, mapUrl, compose, send, summary, findChats, checkAck };
})(window.Harmony);
