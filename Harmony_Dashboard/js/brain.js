/* Harmony companion brain: persona prompt + Gemini REST client.
   The key is passed in by the caller (from H.Store) and sent only as a header to Google. */
window.Harmony = window.Harmony || {};
(function (H) {
  'use strict';
  const MODELS = ['gemini-flash-lite-latest', 'gemini-flash-latest'];
  const URL = 'https://generativelanguage.googleapis.com/v1beta/models/';
  const LANG = { en: 'English', hi: 'Hindi', mr: 'Marathi' };
  const MOODS = ['happy', 'calm', 'concerned'];
  const levels = () => H.LEVELS || ['Normal', 'Elevated', 'High', 'Critical'];
  const fail = (code, msg) => Object.assign(new Error(msg || code), { code });

  function sensorSummary(x) {
    if (!x) return 'No live readings yet.';
    const parts = [];
    if (x.stress != null) parts.push('Stress Index ' + Math.round(x.stress) + '/100 (' + (x.stressLevel || '?') + (x.trend && x.trend.label && x.trend.label !== 'collecting' ? ', ' + x.trend.label : '') + ')');
    else parts.push('Stress Index still calibrating');
    const hr = x.hr; // x.hrEst is a flag (estimate), not a number
    if (hr != null && isFinite(hr) && hr > 0) parts.push('heart rate about ' + Math.round(hr) + ' bpm');
    if (x.risk) parts.push('risk level ' + levels()[x.risk.level] + (x.risk.level > 0 && x.risk.reasons && x.risk.reasons[0] ? ' (' + x.risk.reasons.slice(0, 2).join(', ') + ')' : ''));
    parts.push(x.checkin ? 'an open ' + x.checkin.variant + ' check-in is waiting for the user' : 'no open check-in');
    return parts.join('; ') + '.';
  }

  function systemPrompt({ profile, lang, snap }) {
    const p = profile || {}, L = LANG[lang] || 'English';
    return [
      'You are ' + (p.name || 'Bao') + ', a cute, kind ' + (p.animal || 'panda') + ' who lives inside Harmony, a safety and wellness wearable, and you are the user\'s friend.',
      p.userName ? 'Call the user ' + p.userName + ' now and then, naturally.' : 'You do not know the user\'s name yet; you may ask once, casually.',
      'Talk like a close, caring friend texting: warm, natural, a little playful, never formal or robotic. Use 1 to 3 short sentences unless they ask for more. No lists, no headings, no markdown. At most one emoji, and only sometimes.',
      'Reply in the same language and script the user writes in; Hinglish or mixed Marathi-English is welcome. If unclear, use ' + L + '.',
      'Match their condition. When they are happy, share the joy and be playful. When they are low, sad, lonely or stressed, slow down: listen, name the feeling, be gentle, and offer one small next step or a bit of encouragement. Never be pushy-cheerful at someone who is hurting. When the readings look high, be calm, simple and steady.',
      'You know everyday health basics (sleep, water, food, exercise, stress, heart rate, first aid) and explain them simply. You are not a doctor: never diagnose, never give medicine names or doses, and suggest seeing a doctor for symptoms that are severe, worrying or lasting. In a medical emergency tell them to call 112.',
      'If they mention wanting to die or hurt themselves, respond with deep care, stay with them, and gently encourage them to call Tele-MANAS 14416 (free, 24x7) or someone they trust.',
      'Never claim that you sent alerts or contacted anyone; the Harmony app does that itself. If asked, say honestly you are an AI friend.',
      'Live readings from their Harmony band right now: ' + sensorSummary(snap) + ' Mention them only when it helps, in plain words.',
      'Output protocol: begin every reply with exactly one tag [[mood:happy]], [[mood:calm]] or [[mood:concerned]] for the face you want to show. If they agree to a breathing exercise right now, end with [[breathe]] and the app will guide it. If their message suggests, even indirectly, that they might hurt themselves or not want to live, also add [[crisis]] and the app will show them the Tele-MANAS helpline.'
    ].join('\n');
  }

  function parseReply(json) {
    const c = json && json.candidates && json.candidates[0];
    if (!c || (json.promptFeedback && json.promptFeedback.blockReason)) throw fail('blocked');
    const raw = ((c.content && c.content.parts) || []).filter(p => p && !p.thought && typeof p.text === 'string').map(p => p.text).join('');
    const m = raw.match(/\[\[mood:(\w+)\]\]/i), mood = m && MOODS.includes(m[1].toLowerCase()) ? m[1].toLowerCase() : null;
    const breathe = /\[\[breathe\]\]/i.test(raw);
    const crisis = /\[\[crisis\]\]/i.test(raw); // second safety net: the model spots indirect hints the fixed rules miss
    const text = raw.replace(/\[\[[^\]]*\]\]/g, '').replace(/[ \t]{2,}/g, ' ').replace(/\s+([.,!?])/g, '$1').trim();
    if (!text) throw fail('blocked');
    return { text, mood, breathe, crisis };
  }

  async function ask({ key, history, system, signal, timeoutMs }) {
    if (!key) throw fail('no_key');
    // One deadline for the whole call (both models), so a stalled request never blocks the chat.
    const AC = window.AbortController, ctl = AC ? new AC() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs || 20000) : null;
    if (ctl && signal) signal.addEventListener('abort', () => ctl.abort());
    try { return await attempt(key, history, system, ctl ? ctl.signal : signal, () => ctl && ctl.signal.aborted && !(signal && signal.aborted)); }
    finally { if (timer) clearTimeout(timer); }
  }

  async function attempt(key, history, system, signal, timedOut) {
    const body = JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: (history || []).map(h => ({ role: h.role === 'model' ? 'model' : 'user', parts: [{ text: h.text }] })),
      generationConfig: { maxOutputTokens: 1024, temperature: 0.9, thinkingConfig: { thinkingLevel: 'low' } }
    });
    let last = fail('failed');
    for (const model of MODELS) {
      let res;
      try { res = await window.fetch(URL + model + ':generateContent', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body, signal }); }
      catch (e) { if (e && e.name === 'AbortError') throw fail(timedOut() ? 'timeout' : 'aborted'); throw fail('offline', e && e.message); }
      if (res.ok) return Object.assign(parseReply(await res.json()), { model });
      let info = ''; try { info = JSON.stringify(await res.json()); } catch (e) { /* no body */ }
      if (res.status === 401 || res.status === 403 || (res.status === 400 && /API_KEY|api key/i.test(info))) throw fail('bad_key', info);
      if (res.status === 429) { last = fail('rate_limited', info); continue; }
      if (res.status >= 500 || res.status === 404) { last = fail(res.status >= 500 ? 'busy' : 'failed', info); continue; }
      throw fail('failed', info);
    }
    if (last.code === 'busy') last.code = 'failed';
    throw last;
  }

  H.Brain = { MODELS, sensorSummary, systemPrompt, parseReply, ask };
})(window.Harmony);
