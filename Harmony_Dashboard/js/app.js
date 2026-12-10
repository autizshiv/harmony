/* Harmony dashboard UI: wires a data source to the engine and draws everything. */
(function (H) {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LV = H.LEVELS;
  const engine = new H.Engine();
  const Store = H.Store, Brain = H.Brain, Voice = H.Voice, Safety = H.Safety, Avatar = H.Avatar, Alerts = H.Alerts, Explain = H.Explain, Coach = H.Coach;
  let bannerNote = '';
  let source = null, paused = false, lastAt = 0, lastSnap = null, logVerShown = -1, live = false;

  /* ---------- motion: every effect answers a change in the data or a press, and stops for reduced motion ---------- */
  const RM = window.matchMedia('(prefers-reduced-motion: reduce)');
  const calm = () => RM.matches || document.hidden;
  const EASE = 'cubic-bezier(.2,.8,.2,1)';
  // Count a number from its previous value to the new one.
  function setNum(el, v, fmt) {
    fmt = fmt || (x => String(Math.round(x)));
    if (el._raf) { cancelAnimationFrame(el._raf); el._raf = 0; }
    if (v == null || !isFinite(v)) { el._v = null; el.textContent = '--'; return; }
    const from = el._v; el._v = v;
    if (from == null || calm() || from === v) { el.textContent = fmt(v); return; }
    const t0 = performance.now(), dur = 650;
    const step = now => {
      const t = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - t, 3);
      el.textContent = fmt(from + (v - from) * e);
      el._raf = t < 1 ? requestAnimationFrame(step) : 0;
    };
    el._raf = requestAnimationFrame(step);
  }
  // Swap a word with a short blur and rise, so a change of state reads as a change.
  function swapText(el, text, dist) {
    if (el._target === text || (el._target == null && el.textContent === text)) return;
    el._target = text;
    if (calm() || !el.animate) { el.textContent = text; return; }
    if (el._swapping) return; // the running swap picks up the newest text
    el._swapping = true;
    const d = dist || '.16em';
    const out = el.animate([{ opacity: 1, transform: 'none', filter: 'blur(0)' }, { opacity: 0, transform: 'translateY(-' + d + ')', filter: 'blur(8px)' }], { duration: 170, easing: 'ease-in', fill: 'forwards' });
    let inn = null;
    out.finished.then(() => {
      el.textContent = el._target;
      inn = el.animate([{ opacity: 0, transform: 'translateY(' + d + ')', filter: 'blur(8px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }], { duration: 480, easing: EASE, fill: 'forwards' });
      return inn.finished;
    }).catch(() => { el.textContent = el._target; }).finally(() => {
      out.cancel(); if (inn) inn.cancel(); el._swapping = false;
      if (el.textContent !== el._target) { const t = el._target; el._target = null; swapText(el, t, dist); }
    });
  }
  // A small ring from the connection dot each time a reading arrives.
  function blip() {
    const d = $('connDot');
    if (calm() || !d.animate) return;
    try { d.animate([{ transform: 'scale(1)', opacity: 0.55 }, { transform: 'scale(3)', opacity: 0 }], { duration: 900, easing: EASE, pseudoElement: '::after' }); } catch (e) {}
  }
  // One-line notice under the bar for connects, disconnects and fallbacks.
  let toastTimer = 0;
  function toast(text, tone) {
    const t = $('toast');
    t.innerHTML = '<i class="' + (tone || '') + '"></i><span>' + esc(text) + '</span>';
    t.hidden = false; t.classList.remove('in'); void t.offsetWidth; t.classList.add('in');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.classList.remove('in'); setTimeout(() => { if (!t.classList.contains('in')) t.hidden = true; }, 400); }, 4600);
  }

  /* ---------- text for the check-in assistant (English, Hindi, Marathi) ---------- */
  const T = {
    en: { gentle: 'Your readings look a bit elevated. How are you feeling right now?', gated: "Something looks unusual, but I'm not sure. Are you okay?", bump: 'I noticed a bump. Are you okay?',
      fall: "It looks like you may have fallen. Are you okay? I'll alert your contacts in {t} seconds if I don't hear from you.", alert: "Your readings are high. Are you okay? I'll alert your contacts in {t} seconds if I don't hear from you.",
      emergency: "Emergency mode is on. Your contacts are being sent your location (simulated). Tap \"I'm safe\" if this was a mistake.", ok: "Thanks for letting me know. I'll keep an eye on things quietly.",
      help: "I'm getting help now. Your contacts are being sent your location (simulated). Stay where you are if you can.", settled: 'Your readings have settled. I am still here if you want to talk.',
      b0: "Let's breathe together.", bi: 'Breathe in… 4', bh: 'Hold… 4', bo: 'Slowly breathe out… 6', bd: 'Well done. How do you feel now?', hello: "Hi, I'm Harmony. I'll check in if your readings change. You can talk to me any time.",
      glad: 'Glad to hear it.', other: 'Thanks for sharing. Would a short breathing exercise help?',
      hi2: "Hi{user}! I'm {name}. I'm here whenever you want to talk, and I'll check on you if your readings change.",
      hold: 'I\'m right here. Tap "I\'m okay" or "I need help" so I know you\'re safe.',
      care: "I'm really glad you told me. You matter, and you don't have to carry this alone. I'm right here with you.",
      f1: "I'm listening. Tell me a bit more?", f2: "That sounds like a lot. I'm right here with you." },
    hi: { gentle: 'आपकी रीडिंग थोड़ी बढ़ी हुई लग रही है। अभी आप कैसा महसूस कर रहे हैं?', gated: 'कुछ असामान्य लग रहा है, पर मैं पक्का नहीं हूँ। क्या आप ठीक हैं?', bump: 'मुझे एक झटका महसूस हुआ। क्या आप ठीक हैं?',
      fall: 'लगता है आप गिर गए होंगे। क्या आप ठीक हैं? {t} सेकंड में जवाब न मिलने पर मैं आपके संपर्कों को सूचित करूँगा।', alert: 'आपकी रीडिंग बहुत ज़्यादा है। क्या आप ठीक हैं? {t} सेकंड में जवाब न मिलने पर मैं आपके संपर्कों को सूचित करूँगा।',
      emergency: 'आपातकालीन मोड चालू है। आपके संपर्कों को आपकी लोकेशन भेजी जा रही है (सिम्युलेटेड)। गलती से हुआ हो तो "I\'m safe" दबाएँ।', ok: 'बताने के लिए धन्यवाद। मैं चुपचाप नज़र रखूँगा।',
      help: 'मैं मदद बुला रहा हूँ। आपके संपर्कों को आपकी लोकेशन भेजी जा रही है (सिम्युलेटेड)।', settled: 'आपकी रीडिंग अब सामान्य है। बात करनी हो तो मैं यहीं हूँ।',
      b0: 'चलिए साथ में साँस लेते हैं।', bi: 'साँस अंदर लें… 4', bh: 'रोकें… 4', bo: 'धीरे-धीरे छोड़ें… 6', bd: 'बहुत अच्छा। अब कैसा लग रहा है?', hello: 'नमस्ते, मैं Harmony हूँ। रीडिंग बदलने पर मैं आपका हाल पूछूँगा।',
      glad: 'यह सुनकर अच्छा लगा।', other: 'बताने के लिए धन्यवाद। क्या साँस का एक छोटा अभ्यास मदद करेगा?',
      hi2: 'नमस्ते{user}! मैं {name} हूँ। जब भी बात करनी हो, मैं यहीं हूँ, और रीडिंग बदलने पर मैं आपका हाल पूछूँगा।',
      hold: 'मैं यहीं हूँ। "I\'m okay" या "I need help" दबाएँ ताकि मुझे पता चले कि आप सुरक्षित हैं।',
      care: 'मुझे बताने के लिए शुक्रिया। आप बहुत मायने रखते हैं, और आपको यह अकेले नहीं सहना है। मैं यहीं आपके साथ हूँ।',
      f1: 'मैं सुन रहा हूँ। थोड़ा और बताइए?', f2: 'यह काफ़ी भारी लग रहा है। मैं यहीं आपके साथ हूँ।' },
    mr: { gentle: 'तुमचे रीडिंग थोडे वाढलेले दिसत आहे. आत्ता तुम्हाला कसे वाटत आहे?', gated: 'काहीतरी वेगळे दिसत आहे, पण मला खात्री नाही. तुम्ही ठीक आहात का?', bump: 'मला एक धक्का जाणवला. तुम्ही ठीक आहात का?',
      fall: 'तुम्ही पडला असाल असे दिसते. तुम्ही ठीक आहात का? {t} सेकंदात उत्तर न मिळाल्यास मी तुमच्या संपर्कांना कळवेन.', alert: 'तुमचे रीडिंग खूप जास्त आहे. तुम्ही ठीक आहात का? {t} सेकंदात उत्तर न मिळाल्यास मी तुमच्या संपर्कांना कळवेन.',
      emergency: 'आपत्कालीन मोड सुरू आहे. तुमच्या संपर्कांना तुमचे लोकेशन पाठवले जात आहे (सिम्युलेटेड). चुकून झाले असल्यास "I\'m safe" दाबा.', ok: 'कळवल्याबद्दल धन्यवाद. मी शांतपणे लक्ष ठेवेन.',
      help: 'मी मदत बोलावत आहे. तुमच्या संपर्कांना तुमचे लोकेशन पाठवले जात आहे (सिम्युलेटेड).', settled: 'तुमचे रीडिंग आता सामान्य आहे. बोलायचे असल्यास मी इथेच आहे.',
      b0: 'चला, एकत्र श्वास घेऊया.', bi: 'श्वास आत घ्या… 4', bh: 'थांबा… 4', bo: 'हळूहळू सोडा… 6', bd: 'छान. आता कसे वाटते?', hello: 'नमस्कार, मी Harmony. रीडिंग बदलल्यास मी तुमची विचारपूस करेन.',
      glad: 'हे ऐकून बरे वाटले.', other: 'सांगितल्याबद्दल धन्यवाद. श्वासाचा छोटा व्यायाम मदत करेल का?',
      hi2: 'नमस्कार{user}! मी {name}. बोलायचं असेल तेव्हा मी इथेच आहे, आणि रीडिंग बदलल्यास मी तुमची विचारपूस करेन.',
      hold: 'मी इथेच आहे. तुम्ही सुरक्षित आहात हे कळण्यासाठी "I\'m okay" किंवा "I need help" दाबा.',
      care: 'मला सांगितलंत, बरं केलंत. तुम्ही खूप महत्त्वाचे आहात, आणि हे एकट्याने सहन करायची गरज नाही. मी इथेच तुमच्यासोबत आहे.',
      f1: 'मी ऐकतोय. अजून थोडं सांगाल का?', f2: 'हे खूप जड वाटतंय. मी इथेच तुमच्यासोबत आहे.' }
  };
  // Real alerts (family alerts set up) vs. the old simulated wording
  for (const l of ['en', 'hi', 'mr']) { T[l].emergencySim = T[l].emergency; T[l].helpSim = T[l].help; }
  Object.assign(T.en, { emergency: "Emergency mode is on. I'm sending your location to your family now. Tap \"I'm safe\" if this was a mistake.",
    help: "I'm getting help now. I'm sending your location to your family. Stay where you are if you can.",
    final: "No answer yet. I'll send your location to your family in {f} seconds. Tap \"I'm okay\" to stop it.",
    ackd: '{who} has seen your alert and will get in touch.' });
  Object.assign(T.hi, { emergency: 'आपातकालीन मोड चालू है। मैं अभी आपकी लोकेशन आपके परिवार को भेज रहा हूँ। गलती से हुआ हो तो "I\'m safe" दबाएँ।',
    help: 'मैं मदद बुला रहा हूँ। आपकी लोकेशन आपके परिवार को भेजी जा रही है। हो सके तो वहीं रहें।',
    final: 'अभी तक जवाब नहीं मिला। {f} सेकंड में मैं आपकी लोकेशन आपके परिवार को भेज दूँगा। रोकने के लिए "I\'m okay" दबाएँ।',
    ackd: '{who} ने आपका अलर्ट देख लिया है और वे आपसे संपर्क करेंगे।' });
  Object.assign(T.mr, { emergency: 'आपत्कालीन मोड सुरू आहे. मी आत्ता तुमचे लोकेशन तुमच्या कुटुंबाला पाठवत आहे. चुकून झाले असल्यास "I\'m safe" दाबा.',
    help: 'मी मदत बोलावत आहे. तुमचे लोकेशन तुमच्या कुटुंबाला पाठवले जात आहे. शक्य असल्यास तिथेच थांबा.',
    final: 'अजून उत्तर मिळाले नाही. {f} सेकंदात मी तुमचे लोकेशन तुमच्या कुटुंबाला पाठवेन. थांबवण्यासाठी "I\'m okay" दाबा.',
    ackd: '{who} यांनी तुमचा अलर्ट पाहिला आहे आणि ते तुमच्याशी संपर्क साधतील.' });
  const tr = (k, v) => (T[$('lang').value] || T.en)[k].replace('{t}', H.config.alertTimeout + H.config.finalCountdown).replace('{f}', H.config.finalCountdown)
    .replace('{name}', (v && v.name) || '').replace('{user}', (v && v.user) || '').replace('{who}', (v && v.who) || '');
  const familyReady = () => Alerts.configured(Store.alerts());
  function say(who, text, opts) {
    const d = document.createElement('div'); d.className = 'msg ' + who;
    if (opts && opts.helpline) {
      d.className = 'msg bot helpline';
      const b = document.createElement('strong'); b.textContent = 'Tele-MANAS 14416';
      const t = document.createElement('span'); t.textContent = 'Free, 24×7. Talk to a trained counsellor in your language.';
      const row = document.createElement('div'); row.className = 'row';
      const call = document.createElement('a'); call.className = 'pill solid'; call.href = 'tel:14416'; call.textContent = 'Call 14416';
      const al = document.createElement('button'); al.type = 'button'; al.className = 'pill light'; al.textContent = 'Alert my contacts'; al.onclick = () => answer('help');
      row.append(call, al); d.append(b, t, row);
    } else d.textContent = text;
    const log = $('chatLog'); log.appendChild(d); while (log.children.length > 80) log.firstChild.remove();
    log.scrollTop = log.scrollHeight;
    return d;
  }
  // bot line that is also spoken when voice is on
  function botSay(text, listenAfter) { say('bot', text); return speakOut(text, listenAfter); }
  function promptFor(n) {
    if (n.variant === 'emergency') return tr(familyReady() ? 'emergency' : 'emergencySim');
    if (n.variant === 'final') return tr('final');
    if (n.variant === 'alert') return n.source === 'fall' ? tr('fall') : tr('alert');
    if (n.source === 'fall') return tr('bump');
    const c = engine.checkin;
    if (c && c.gated) return tr('gated');
    // a stress check-in says which readings moved (worked out once, when it opened)
    if (c && c.source === 'stress' && c.why) return c.why[$('lang').value] || c.why.en;
    return tr('gentle');
  }
  let breathing = false;
  const breathe = () => openCoach(true); // chat, the AI's [[breathe]] tag and the quick button all open the coach
  function answer(kind) {
    if (kind === 'breathe') { say('me', 'Guide my breathing'); breathe(); return; }
    lastActivity = Date.now(); epoch++;
    if (kind === 'help') { say('me', 'I need help'); engine.respond('help'); botSay(tr(familyReady() ? 'help' : 'helpSim')); }
    else if (kind === 'cancel') { say('me', "I'm safe, cancel"); engine.respond('cancel'); botSay(tr('ok')); }
    else { say('me', "I'm okay"); if (engine.checkin || engine.risk.level > 0) { engine.respond('ok'); botSay(tr('ok')); } else botSay(tr('glad')); }
    renderBanner(); renderLog(); updateFace();
  }

  /* ---------- sources ---------- */
  function setConn(state, text) {
    $('connDot').className = 'dot ' + (state || '');
    if ($('connText').textContent !== text) swapText($('connText'), text, '.5em');
    live = state === 'live';
  }
  const liveLabel = () => !source ? 'Live' : source.kind === 'sim' ? 'Simulator running' : source.kind === 'usb' ? 'Live on ' + ((window.harmonyApp && window.harmonyApp.linkName) || 'USB') : 'Live on Wi‑Fi';
  function onStatus(st) {
    if (st.info) { engine.addLog('system', 'Device says: ' + st.info); renderLog(); return; }
    setConn(st.state, st.text);
  }
  function onSample(s, line) {
    if (paused) return;
    lastAt = Date.now();
    if (($('connText')._target || $('connText').textContent) !== liveLabel() || !live) setConn('live', liveLabel());
    blip();
    const snap = engine.process(s, line);
    lastSnap = snap;
    for (const n of engine.notes.splice(0)) {
      if (n.type === 'open') {
        if (engine.checkin && engine.checkin.source === 'stress' && n.variant === 'gentle') engine.checkin.why = { en: Explain.text('gentle', snap, 'en'), hi: Explain.text('gentle', snap, 'hi'), mr: Explain.text('gentle', snap, 'mr') };
        if (n.variant !== 'gentle') stopCoach(); // safety first: an alert closes the breathing coach
        closeNudge('superseded');
        epoch++; botSay(promptFor(n), true);
      }
      if (n.type === 'closed') botSay(tr('settled'));
      if (n.type === 'emergency') alertFamily(n);
      if (n.type === 'cancelled') familyAllClear();
    }
    render(snap); updateFace(); alarmTick(); maybeNudge(snap);
  }
  function showMsg(text) { const m = $('srcMsg'); m.hidden = !text; m.textContent = text || ''; }
  let segKind = 'sim';
  function moveThumb() {
    const b = document.querySelector('.seg.on'), th = $('segThumb');
    if (!b || !th) return;
    th.style.width = b.offsetWidth + 'px';
    th.style.transform = 'translateX(' + (b.offsetLeft - 2) + 'px)';
  }
  function markSeg(kind) {
    segKind = kind;
    for (const [id, k] of [['srcSim', 'sim'], ['srcUsb', 'usb'], ['srcWifi', 'wifi']]) $(id).classList.toggle('on', k === kind);
    $('simBar').hidden = kind !== 'sim';
    moveThumb();
  }
  new ResizeObserver(moveThumb).observe(document.querySelector('.source'));
  async function use(newSrc) {
    showMsg('');
    try {
      await newSrc.start(onSample, onStatus);
    } catch (e) {
      const blocked = /policy|sandbox|not allowed|SecurityError/i.test(e.message + e.name);
      if (e.name === 'NotFoundError') showMsg('No port chosen. The simulator keeps running.');
      else showMsg((blocked ? 'This preview blocks USB access. ' : '') + (e.message || String(e)) + (newSrc.kind === 'usb' ? ' Open index.html from the Harmony_Dashboard folder in Chrome or Edge to connect the board.' : ''));
      return false;
    }
    if (source) await source.stop();
    source = newSrc; paused = false; $('pauseBtn').textContent = 'Pause';
    engine.reset(); logVerShown = -1; lastSnap = null; lastAt = 0;
    for (const k in stripRange) delete stripRange[k];
    for (const id of ['hrVal', 'stVal', 'accVal', 'gsrVal', 'fsrVal', 'riskConf']) $(id)._v = null;
    engine.addLog('system', 'Data source: ' + newSrc.name);
    markSeg(newSrc.kind); $('wifiForm').hidden = newSrc.kind !== 'wifi';
    return true;
  }

  /* ---------- the Mac app: the board is found, opened and reopened for you ---------- */
  const APP = H.AppSerialSource.supported();
  // What the app calls its link to the board: the Mac app talks about USB, the phone app about the band (Bluetooth).
  const W = Object.assign({
    seg: 'USB', connected: 'Harmony connected on USB', lost: 'Board disconnected. Reconnecting…',
    away: 'Showing the simulator until Harmony is plugged back in',
    none: 'No board found. Plug Harmony in with a data USB cable; it connects by itself.',
    noneBoot: 'No board found. Showing the simulator; plug Harmony in and it switches by itself.',
    released: 'Board released. Choose USB to use it again.', looking: 'Looking for Harmony', how: null
  }, (APP && window.harmonyApp.words) || {});
  let wantBoard = APP;          // follow the board whenever it is plugged in
  let board = { state: 'off' }; // latest word from the app about the USB port
  let booting = APP, lostTimer = 0, askedUsb = false;
  const simWhileAway = () => use(new H.SimulatorSource());
  function onBoard(st) {
    board = st;
    if (st.state === 'open') {
      clearTimeout(lostTimer); lostTimer = 0; showMsg('');
      if (source && source.kind === 'usb') { setConn('live', 'Connected, waiting for data'); toast('Harmony reconnected', 'good'); return; } // same session, baseline kept
      booting = false;
      use(new H.AppSerialSource(st)).then(ok => { if (ok) toast(W.connected, 'good'); });
      return;
    }
    if (st.state === 'lost' && source && source.kind === 'usb') {
      setConn('wait', 'Reconnecting');
      toast(W.lost, 'warn');
      clearTimeout(lostTimer);
      lostTimer = setTimeout(() => {
        lostTimer = 0;
        if (board.state === 'open' || !wantBoard) return;
        simWhileAway().then(ok => { if (ok) toast(W.away, ''); });
      }, 6000);
      return;
    }
    if (st.state === 'busy') showMsg('Harmony is plugged in, but another app is using its port. Close the Arduino Serial Monitor and it connects by itself.');
    else if (st.state === 'none' || st.state === 'off') showMsg(st.hint || '');
    else if (st.state === 'error' && st.hint) showMsg(st.hint);
    if (askedUsb && st.state === 'none' && !st.hint) toast(W.none, 'warn');
    if (st.state !== 'connecting') askedUsb = false;
    if (booting && /none|busy|error/.test(st.state)) {
      booting = false;
      simWhileAway().then(() => { if (st.state === 'none') toast(W.noneBoot, ''); });
    }
  }
  if (APP) {
    document.documentElement.classList.add('app', window.harmonyApp.phone ? 'mobile' : window.harmonyApp.platform === 'darwin' ? 'mac' : 'pc');
    $('srcUsb').textContent = W.seg;
    window.harmonyApp.serial.onStatus(onBoard);
    window.harmonyApp.serial.want(true);
    setConn('wait', W.looking);
    setTimeout(() => { if (booting) { booting = false; simWhileAway(); } }, 2500);
    $('connectHow').innerHTML = W.how || '<ol><li>Flash <code>14_BLE_Stream</code> once from the Arduino IDE, then close its Serial Monitor.</li>' +
      '<li>Plug the XIAO ESP32-C3 into this computer with a data USB cable.</li></ol>' +
      '<p>Harmony finds the board within two seconds, reconnects after a reset or unplug, and shows the simulator while no board is attached. Choosing <b>Simulator</b> at the top releases the port so the Arduino IDE can use it; choose <b>USB</b> to take it back.</p>';
  }

  $('srcSim').onclick = () => {
    if (APP && wantBoard) { wantBoard = false; clearTimeout(lostTimer); window.harmonyApp.serial.want(false); if (source && source.kind === 'usb') toast(W.released, ''); }
    if (!source || source.kind !== 'sim') use(new H.SimulatorSource());
  };
  $('srcUsb').onclick = () => {
    if (APP) {
      if (source && source.kind === 'usb') return;
      const wasWanted = wantBoard; wantBoard = true;
      if (wasWanted && board.state === 'none') toast(board.hint || W.none, 'warn');
      else { askedUsb = true; window.harmonyApp.serial.want(true); }
      return;
    }
    if (!H.SerialSource.supported()) { showMsg('This browser has no Web Serial (USB). Open index.html from the Harmony_Dashboard folder in Chrome or Edge on a laptop.'); return; }
    use(new H.SerialSource());
  };
  $('srcWifi').onclick = () => { $('wifiForm').hidden = false; showMsg('Wi-Fi needs a later firmware step that sends these lines over a WebSocket. Until then, use ' + ((window.harmonyApp && window.harmonyApp.linkName) || 'USB') + ' or the simulator.'); };
  $('wifiForm').onsubmit = e => {
    e.preventDefault();
    use(new H.WifiSource($('wifiUrl').value.trim())).then(ok => { if (ok && APP) { wantBoard = false; window.harmonyApp.serial.want(false); } });
  };
  $('pauseBtn').onclick = () => {
    paused = !paused; $('pauseBtn').textContent = paused ? 'Resume' : 'Pause';
    if (source && source.kind === 'sim') paused ? source.stop() : source.start(onSample, onStatus);
    if (paused) setConn('', 'Paused');
  };

  /* ---------- simulator controls ---------- */
  document.querySelectorAll('[data-scn]').forEach(b => b.onclick = () => {
    if (!source || source.kind !== 'sim') return;
    source.setScenario(b.dataset.scn);
    if (b.dataset.scn !== 'sos') document.querySelectorAll('[data-scn]').forEach(x => x.classList.toggle('on', x === b));
    engine.addLog('system', 'Simulator: ' + b.textContent.trim()); renderLog();
  });
  // when a scenario ends by itself, light up "Calm" again
  setInterval(() => { if (source && source.kind === 'sim') document.querySelectorAll('[data-scn]').forEach(x => { if (x.dataset.scn !== 'sos') x.classList.toggle('on', x.dataset.scn === source.scn.id || (source.scn.id === 'rest' && x.dataset.scn === 'rest')); }); }, 1000);
  $('hwToggles').addEventListener('change', e => {
    const k = e.target.id.replace('hw-', '');
    if (source && source.kind === 'sim') { source.hw[k] = e.target.checked; engine.addLog('system', 'Simulator: ' + e.target.parentElement.textContent.trim() + (e.target.checked ? ' on' : ' off')); renderLog(); }
  });

  /* ---------- banner (check-in) ---------- */
  $('bOk').onclick = () => answer(engine.checkin && engine.checkin.variant === 'emergency' ? 'cancel' : 'ok');
  $('bHelp').onclick = () => answer('help');
  function renderBanner() {
    const c = engine.checkin, b = $('banner');
    if (!c) { b.hidden = true; b._variant = null; return; }
    const fresh = b.hidden || b._variant !== c.variant;
    b.hidden = false; b.className = 'banner ' + c.variant; b._variant = c.variant;
    if (fresh && !calm()) b.animate([{ opacity: 0, transform: 'translateY(-10px)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: EASE });
    $('bTitle').textContent = c.variant === 'emergency' ? 'Emergency workflow started' : c.variant === 'final' ? 'Telling your family soon' : c.variant === 'alert' ? (c.source === 'fall' ? 'Possible fall' : 'High risk') : (c.gated ? 'Quick check before any alert' : 'Gentle check-in');
    $('bNote').textContent = c.variant === 'emergency' ? bannerNote : '';
    $('bText').textContent = promptFor({ variant: c.variant, source: c.source });
    const left = c.deadline ? Math.max(0, c.deadline - engine.sec) : null, bc = $('bCount'), txt = left == null ? '' : left + ' s';
    if (bc.textContent !== txt) {
      bc.textContent = txt;
      // the countdown ticks visibly when it matters: every second of an alert, the last ten of a check-in
      if (left != null && !calm() && (c.variant !== 'gentle' || left <= 10)) bc.animate([{ transform: 'scale(1.18)', opacity: 0.6 }, { transform: 'none', opacity: 1 }], { duration: 380, easing: EASE });
    }
    $('bOk').textContent = c.variant === 'emergency' ? "I'm safe, cancel" : "I'm okay";
    $('bHelp').hidden = c.variant === 'emergency';
    $('bHelp').textContent = c.variant === 'final' ? 'Send now' : 'I need help';
  }

  /* ---------- rendering ---------- */
  const qWord = { good: 'Signal good', fair: 'Moving, lower accuracy', poor: 'Signal poor', missing: 'Sensor not found' };
  function tag(el, text, cls) { el.textContent = text; el.className = 'tag ' + (cls || ''); }
  function render(x) {
    const s = x.s, r = x.risk, q = x.q;
    // risk card
    const card = $('riskCard'); card.style.setProperty('--lv', 'var(--l' + r.level + ')');
    card.dataset.level = r.level;
    swapText($('riskLevel'), ['Normal', 'Elevated', 'High risk', 'Critical'][r.level]);
    $('confFill').style.width = Math.round(r.conf * 100) + '%';
    $('gateMark').style.left = Math.round(H.config.gate * 100) + '%';
    setNum($('riskConf'), r.conf * 100, v => Math.round(v) + '%');
    const why = r.reasons.concat(r.gated ? ['not sure enough yet, so asking first'] : [], r.held ? ['holding this level briefly'] : [])
      .map((t, i) => i && /^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t);
    $('riskWhy').innerHTML = why.length ? '<li>' + esc(why.join(', ')) + '</li>' : '';
    swapText($('riskAction'), r.action, '.4em');
    // heart rate
    const hrEl = $('hrVal'); setNum(hrEl, x.hr); hrEl.parentElement.classList.toggle('est', x.hrEst);
    if (x.hr == null) tag($('hrTag'), q.hr === 'missing' ? 'Sensor not found' : 'Place a finger on the sensor', q.hr === 'missing' ? 'bad' : 'warn');
    else if (x.hrEst) tag($('hrTag'), 'Estimate: last good value, signal poor', 'est');
    else tag($('hrTag'), qWord[q.hr], q.hr === 'good' ? 'good' : 'warn');
    $('hrSub').textContent = x.calib.hr < x.calib.need ? 'Learning your baseline, ' + x.calib.hr + ' of ' + x.calib.need + ' s' : 'Your baseline ' + Math.round(x.base.hr) + ' bpm · IR ' + s.ir.toLocaleString();
    // stress
    setNum($('stVal'), x.stress);
    $('stLevel').textContent = x.stressLevel ? x.stressLevel.toLowerCase() : '';
    const tl = x.trend.label;
    tag($('stTrend'), x.stress == null ? 'Needs heart rate or GSR' : tl === 'collecting' ? 'Trend: collecting' : 'Trend: ' + tl + (tl !== 'steady' ? ', ' + (x.trend.slope > 0 ? '+' : '') + x.trend.slope.toFixed(0) + ' per min' : ''), tl === 'rising' ? 'warn' : '');
    const used = [x.hr != null && x.calib.hr >= x.calib.need && 'heart rate', x.gsr != null && x.calib.gsr >= x.calib.need && 'GSR', q.fsr === 'good' && 'grip'].filter(Boolean);
    $('stSub').textContent = used.length ? 'From ' + used.join(', ') + ((x.hrEst || x.gsrEst) ? ' (partly estimated)' : '') + ' · 0 to 100' : 'Waiting for a baseline';
    drawSpark();
    // motion
    setNum($('accVal'), s.ok.mpu ? s.acc_g : null, v => v.toFixed(2));
    const im = x.impact;
    if (!s.ok.mpu) tag($('motionTag'), 'Motion sensor not found, falls not detected', 'bad');
    else if (im && im.state === 'fall') tag($('motionTag'), 'Possible fall: no movement after ' + im.g.toFixed(1) + ' g', 'bad');
    else if (im && im.state === 'watch') tag($('motionTag'), 'Impact ' + im.g.toFixed(1) + ' g, checking movement', 'warn');
    else if (im) tag($('motionTag'), 'Moving after impact', 'warn');
    else tag($('motionTag'), x.act > 0.4 ? 'Active' : x.act > 0.15 ? 'Light movement' : 'Still', 'good');
    $('motionSub').textContent = s.ok.mpu ? 'Peak this second ' + s.acc_peak_g.toFixed(2) + ' g · rotation ' + Math.round(s.gyro_dps) + '°/s · impact over ' + H.config.impactG + ' g' : 'Check the MPU6050 wiring (I2C 0x68)';
    // pressure
    setNum($('fsrVal'), s.fsr); $('fsrBar').style.width = Math.min(100, s.fsr / 40.95) + '%';
    if (q.fsr === 'poor') tag($('fsrTag'), 'Floating reading: FSR not soldered?', 'est');
    else if (s.sos) tag($('fsrTag'), 'SOS pattern: 3 presses', 'bad');
    else if (s.fsr > 700) tag($('fsrTag'), 'Pressed', 'warn');
    else if (s.fsr > 400) tag($('fsrTag'), 'Gripping', 'warn');
    else tag($('fsrTag'), 'Released', 'good');
    $('fsrSub').textContent = 'Peak this second ' + s.fsr_peak + ' · 3 firm presses within 3 s = SOS';
    // GSR
    setNum($('gsrVal'), q.gsr === 'missing' ? null : s.gsr); $('gsrVal').parentElement.classList.toggle('est', q.gsr !== 'good');
    if (q.gsr === 'missing') tag($('gsrTag'), 'No signal: GSR not connected', 'bad');
    else if (q.gsr === 'poor') tag($('gsrTag'), x.gsrEst ? 'Noisy: using estimate ' + x.gsr : 'Noisy: loose or unsoldered wire?', 'est');
    else tag($('gsrTag'), 'Signal good', 'good');
    $('gsrSub').textContent = x.calib.gsr < x.calib.need ? 'Learning your baseline, ' + x.calib.gsr + ' of ' + x.calib.need + ' s' : 'Baseline ' + Math.round(x.base.gsr) + (x.gsr != null ? ' · ' + (x.gsr >= x.base.gsr ? '+' : '') + Math.round((x.gsr - x.base.gsr) / x.base.gsr * 100) + '% now' : '');
    // GPS
    const simTag = source && source.kind === 'sim' ? ' (simulated)' : '';
    $('gpsState').textContent = s.gps_fix ? 'Fix · ' + s.sats + ' satellites' : s.sats > 0 ? 'Searching · ' + s.sats + ' satellites' : 'No satellites yet';
    $('gpsCoords').textContent = s.gps_fix ? s.lat.toFixed(6) + ', ' + s.lng.toFixed(6) + simTag : 'GPS needs open sky; indoors it may never fix';
    const link = $('gpsLink'); link.hidden = !s.gps_fix; if (s.gps_fix) link.href = 'https://www.google.com/maps?q=' + s.lat + ',' + s.lng;
    drawTrack();
    // device
    const row = (name, txt, cls) => '<tr><td>' + esc(name) + '</td><td class="st-' + cls + '">' + esc(txt) + '</td></tr>';
    $('devList').innerHTML = [
      row('Heart rate · ' + (s.ppg_chip || 'MAX3010x'), !s.ok.ppg ? 'Not found' : s.finger ? (q.hr === 'poor' ? 'Unsteady' : 'Reading') : 'No finger', !s.ok.ppg ? 'bad' : s.finger && q.hr !== 'poor' ? 'good' : 'warn'),
      row('Motion · MPU6050', s.ok.mpu ? 'Reading' : 'Not found', s.ok.mpu ? 'good' : 'bad'),
      row('Display · OLED', s.ok.oled ? 'Working' : 'Not found', s.ok.oled ? 'good' : 'off'),
      row('Skin response · GSR (D1)', q.gsr === 'good' ? 'Reading' : q.gsr === 'poor' ? 'Noisy' : 'No signal', q.gsr === 'good' ? 'good' : q.gsr === 'poor' ? 'warn' : 'bad'),
      row('Pressure · FSR (D0)', q.fsr === 'good' ? 'Reading' : 'Floating', q.fsr === 'good' ? 'good' : 'warn'),
      row('Location · NEO-6M GPS', s.gps_fix ? 'Fix, ' + s.sats + ' sats' : s.sats ? 'Searching' : 'No satellites', s.gps_fix ? 'good' : 'warn')
    ].join('');
    $('rawJson').textContent = x.line || JSON.stringify(s);
    renderBanner(); renderLog(); kickStrip();
  }

  function renderLog() {
    const f = $('logFilter').value;
    if (engine.logVer === logVerShown && f === renderLog.f) return;
    logVerShown = engine.logVer; renderLog.f = f;
    const keep = l => f === 'all' || (f === 'alerts' ? ['alert', 'decision', 'user'].includes(l.kind) : ['event', 'system'].includes(l.kind));
    const kindName = { event: 'Event', system: 'System', user: 'Wearer', decision: 'Decision', alert: 'Alert' };
    $('logBody').innerHTML = engine.log.filter(keep).slice(0, 200).map(l => '<tr class="' + l.kind + '"><td>' + l.time.toLocaleTimeString() + '</td><td>' +
      (l.level != null ? '<span class="lvl lv' + l.level + '">' + LV[l.level] + '</span>' : '<span class="k">' + kindName[l.kind] + '</span>') + '</td><td>' +
      (l.conf != null ? Math.round(l.conf * 100) + '%' : '') + '</td><td>' + esc(l.text) + (l.action ? '<span class="k">' + esc(l.action) + '</span>' : '') + '</td></tr>').join('') ||
      '<tr><td colspan="4">Nothing yet</td></tr>';
  }
  $('logFilter').onchange = renderLog;

  /* ---------- charts ---------- */
  const css = n => getComputedStyle(document.documentElement).getPropertyValue(n);
  function linePaths(pts, xf, yf, key, estKey) {
    let solid = '', dash = '', prev = null;
    for (const p of pts) {
      const v = p[key];
      if (v == null) { prev = null; continue; }
      const X = xf(p.sec).toFixed(1), Y = yf(v).toFixed(1), est = estKey ? !!p[estKey] : false;
      if (prev) { const seg = 'M' + prev.X + ',' + prev.Y + 'L' + X + ',' + Y; if (est || prev.est) dash += seg; else solid += seg; }
      prev = { X, Y, est };
    }
    return { solid, dash };
  }
  let hoverX = null;
  /* The strip glides: between readings the newest segment grows into "Now" over one second,
     and each lane's scale eases toward its new range instead of jumping. */
  const stripRange = {};
  let stripT0 = 0, stripRAF = 0;
  function kickStrip() { stripT0 = performance.now(); if (!stripRAF) stripRAF = requestAnimationFrame(stripFrame); }
  function stripFrame() { stripRAF = 0; if (drawStrip()) stripRAF = requestAnimationFrame(stripFrame); }
  function drawStrip() {
    const svg = $('strip'), W = svg.clientWidth, Hh = svg.clientHeight;
    if (!W || !Hh) return false;
    const all = engine.hist.slice(-123), span = 120;
    const frac = calm() ? 1 : Math.min(1, (performance.now() - stripT0) / 1000);
    let pts = all, moving = frac < 1;
    if (frac < 1 && all.length >= 2) {
      const a = all[all.length - 2], b = all[all.length - 1];
      if (b.sec - a.sec <= 3) {
        const head = Object.assign({}, b, { sec: a.sec + (b.sec - a.sec) * frac, impact: false, sos: false });
        for (const k of ['hr', 'gsr', 'acc']) head[k] = a[k] != null && b[k] != null ? a[k] + (b[k] - a[k]) * frac : b[k];
        pts = all.slice(0, -1).concat(head);
      }
    }
    const now = pts.length ? pts[pts.length - 1].sec : engine.sec;
    const L = 0, R = W < 520 ? 64 : 96, T = 22, B = 24, gap = 34, lane = (Hh - T - B - gap * 2) / 3;
    const xf = sec => L + (W - L - R) * (1 - (now - sec) / span);
    let out = '<defs><clipPath id="stripClip"><rect x="' + L + '" y="0" width="' + (W - L - R + 1) + '" height="' + Hh + '"/></clipPath></defs>';
    const lanes = [
      { key: 'hr', est: 'hrEst', name: 'Heart rate', unit: 'bpm', color: 'var(--hr)', fmt: v => Math.round(v), lo: 50, hi: 130 },
      { key: 'gsr', est: 'gsrPoor', name: 'Skin response', unit: 'raw', color: 'var(--gsr)', fmt: v => Math.round(v), auto: true },
      { key: 'acc', name: 'Movement', unit: 'g', color: 'var(--acc)', fmt: v => v.toFixed(1), lo: 0, hi: 4, thr: H.config.impactG }
    ];
    const yfs = [];
    lanes.forEach((ln, i) => {
      const y0 = T + i * (lane + gap), vals = pts.map(p => p[ln.key]).filter(v => v != null);
      let lo = ln.lo, hi = ln.hi;
      if (ln.auto) { if (vals.length) { lo = Math.min(...vals); hi = Math.max(...vals); } else { lo = 0; hi = 4095; } const pad = Math.max(100, (hi - lo) * 0.15); lo -= pad; hi += pad; }
      else if (vals.length) { lo = Math.min(lo, Math.min(...vals) - 5 * (ln.key === 'hr')); hi = Math.max(hi, Math.max(...vals) * (ln.key === 'acc' ? 1.1 : 1) + 5 * (ln.key === 'hr')); }
      const rg = stripRange[ln.key] || (stripRange[ln.key] = { lo, hi });
      if (calm() || Math.abs(rg.lo - lo) + Math.abs(rg.hi - hi) < (hi - lo) * 0.002) { rg.lo = lo; rg.hi = hi; }
      else { rg.lo += (lo - rg.lo) * 0.14; rg.hi += (hi - rg.hi) * 0.14; moving = true; }
      lo = rg.lo; hi = rg.hi;
      const yf = v => y0 + lane - ((v - lo) / (hi - lo)) * lane; yfs.push(yf);
      out += '<text x="' + L + '" y="' + (y0 - 8) + '">' + ln.name + ', ' + ln.unit + '</text>';
      out += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + (y0 + lane) + '" y2="' + (y0 + lane) + '" stroke="var(--line)" stroke-width="1"/>';
      if (ln.thr) out += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + yf(ln.thr) + '" y2="' + yf(ln.thr) + '" stroke="var(--mute)" stroke-dasharray="2 4" stroke-width="1"/><text x="' + (W - R - 4) + '" y="' + (yf(ln.thr) - 6) + '" text-anchor="end">impact ' + ln.thr + ' g</text>';
      const pth = linePaths(pts, xf, yf, ln.key, ln.est);
      out += '<g clip-path="url(#stripClip)"><path d="' + pth.solid + '" fill="none" stroke="' + ln.color + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
      out += '<path d="' + pth.dash + '" fill="none" stroke="var(--mute)" stroke-width="1.5" stroke-dasharray="3 4"/></g>';
      const last = pts.length ? pts[pts.length - 1][ln.key] : null;
      if (last != null) out += '<circle cx="' + xf(now) + '" cy="' + yf(last) + '" r="4" fill="' + ln.color + '" stroke="var(--panel)" stroke-width="2"/>';
      out += '<circle cx="' + (W - R + 16) + '" cy="' + (y0 + lane / 2 - 6) + '" r="4" fill="' + ln.color + '"/>';
      out += '<text class="val" x="' + (W - R + 26) + '" y="' + (y0 + lane / 2 + 1) + '">' + (last == null ? '--' : ln.fmt(last)) + '</text>';
    });
    for (const p of pts) {
      if (!p.impact && !p.sos) continue;
      const X = xf(p.sec);
      if (X < L) continue;
      out += '<line x1="' + X + '" x2="' + X + '" y1="' + T + '" y2="' + (Hh - B) + '" stroke="var(--accent)" stroke-width="1.5"/>';
      out += '<text class="ev" x="' + (X + 5) + '" y="' + (T + lane + gap / 2 + 4) + '">' + (p.sos ? 'SOS' : 'Impact') + '</text>';
    }
    const ticks = W < 520 ? [[120, '2 min ago'], [0, 'Now']] : [[120, '2 min ago'], [60, '1 min ago'], [0, 'Now']];
    for (const [a, lab] of ticks) { const X = xf(now - a); out += '<text x="' + X + '" y="' + (Hh - 4) + '" text-anchor="' + (a === 120 ? 'start' : a === 0 ? 'end' : 'middle') + '">' + lab + '</text>'; }
    // hover: crosshair and a small readout
    const tip = $('stripTip');
    if (hoverX != null && pts.length && hoverX <= W - R) {
      const sec = now - span * (1 - (hoverX - L) / (W - L - R));
      let p = pts[0]; for (const q of pts) if (Math.abs(q.sec - sec) < Math.abs(p.sec - sec)) p = q;
      const X = xf(p.sec);
      out += '<line x1="' + X + '" x2="' + X + '" y1="' + (T - 4) + '" y2="' + (Hh - B) + '" stroke="var(--ink)" stroke-width="1" opacity=".35"/>';
      lanes.forEach((ln, i) => { if (p[ln.key] != null) out += '<circle cx="' + X + '" cy="' + yfs[i](p[ln.key]) + '" r="4" fill="' + ln.color + '" stroke="var(--panel)" stroke-width="2"/>'; });
      const ago = Math.round(now - p.sec);
      tip.innerHTML = '<b>' + (ago ? ago + ' s ago' : 'Now') + '</b><br>' + lanes.map(ln => '<i style="background:' + ln.color + '"></i>' + ln.name + ' ' + (p[ln.key] == null ? '--' : ln.fmt(p[ln.key])) + ' ' + ln.unit + ((ln.est && p[ln.est]) ? ' (estimate)' : '')).join('<br>');
      tip.hidden = false;
      const tw = tip.offsetWidth; tip.style.left = Math.max(0, Math.min(W - tw, X + 14 + tw > W - R ? X - tw - 14 : X + 14)) + 'px';
    } else tip.hidden = true;
    svg.innerHTML = out;
    return moving;
  }
  $('strip').addEventListener('pointermove', e => { hoverX = e.clientX - $('strip').getBoundingClientRect().left; drawStrip(); });
  $('strip').addEventListener('pointerleave', () => { hoverX = null; drawStrip(); });
  function drawSpark() {
    const svg = $('stSpark'), W = svg.clientWidth, Hh = svg.clientHeight; if (!W) return;
    const pts = engine.stressHist.slice(-300), now = engine.sec;
    const xf = s => W * (1 - (now - s) / 300), yf = v => Hh - 2 - (v / 100) * (Hh - 4);
    let out = [55, 80].map(v => '<line x1="0" x2="' + W + '" y1="' + yf(v) + '" y2="' + yf(v) + '" stroke="var(--line)" stroke-dasharray="2 3"/>').join('');
    if (pts.length > 1) {
      const d = pts.map((p, i) => (i ? 'L' : 'M') + xf(p.sec).toFixed(1) + ',' + yf(p.v).toFixed(1)).join('');
      out += '<path d="' + d + 'L' + xf(pts[pts.length - 1].sec).toFixed(1) + ',' + Hh + 'L' + xf(pts[0].sec).toFixed(1) + ',' + Hh + 'Z" fill="var(--ink)" opacity=".06"/>';
      out += '<path d="' + d + '" fill="none" stroke="var(--ink)" stroke-width="1.5" stroke-linejoin="round"/>';
    }
    svg.innerHTML = out;
  }
  function drawTrack() {
    const svg = $('gpsTrack'), W = svg.clientWidth, Hh = svg.clientHeight, tr = engine.track; if (!W) return;
    if (!tr.length) { svg.innerHTML = '<text x="' + W / 2 + '" y="' + (Hh / 2 + 4) + '" text-anchor="middle">waiting for a fix</text>'; return; }
    const lat0 = tr[tr.length - 1][0], k = Math.cos(lat0 * Math.PI / 180);
    const m = tr.map(([a, b]) => [(b - tr[tr.length - 1][1]) * 111320 * k, (a - lat0) * 111320]);
    const ext = Math.max(20, ...m.map(p => Math.max(Math.abs(p[0]), Math.abs(p[1])))) * 1.15;
    const sc = Math.min(W, Hh) / 2 / ext, X = p => W / 2 + p[0] * sc, Y = p => Hh / 2 - p[1] * sc;
    const bar = ext > 150 ? 100 : ext > 60 ? 50 : 10;
    svg.innerHTML = '<path d="' + m.map((p, i) => (i ? 'L' : 'M') + X(p).toFixed(1) + ',' + Y(p).toFixed(1)).join('') + '" fill="none" stroke="var(--acc)" stroke-width="2" stroke-linejoin="round" opacity=".6"/>' +
      '<circle cx="' + W / 2 + '" cy="' + Hh / 2 + '" r="6" fill="var(--acc)" stroke="var(--panel)" stroke-width="2"/>' +
      '<line x1="10" x2="' + (10 + bar * sc) + '" y1="' + (Hh - 10) + '" y2="' + (Hh - 10) + '" stroke="var(--mute)" stroke-width="2"/><text x="' + (14 + bar * sc) + '" y="' + (Hh - 6) + '">' + bar + ' m</text>';
  }
  const ro = new ResizeObserver(() => { drawStrip(); drawSpark(); drawTrack(); });
  ro.observe($('stripBox'));

  /* ---------- companion: face, brain, voice ---------- */

  // epoch changes on every safety event, so a model reply that arrives late stays quiet
  let epoch = 0, lastOffer = null, fbIdx = 0;
  let micSettingsShown = false; const MAC = !!(window.harmonyApp && window.harmonyApp.platform === 'darwin');
  let prof = Store.profile(), modelMood = null, modelMoodAt = 0, lastActivity = Date.now(), pending = false, listening = null;
  const hinted = {};
  const face = new Avatar($('buddyFace')), dlgFace = new Avatar($('dlgFace'));
  Voice.onSpeaking(on => face.setTalking(on));

  function speakOut(text, listenAfter) {
    if (!prof.voiceOn || !text) return Promise.resolve();
    return Voice.speak(text, voiceOpts())
      .then(() => { voiceHint(); if (listenAfter && prof.handsFree && prof.voiceOn && !listening && Voice.supportsListening()) startListening(); })
      .catch(() => {});
  }
  function voiceOpts() { return { key: Store.key(), voice: prof.voice, elevenKey: Store.elevenKey(), elevenVoice: prof.elevenVoice, lang: $('lang').value }; }
  // Say once (per problem) why the natural voice wasn't used, so a plainer voice doesn't look like a glitch.
  const VOICE_HINTS = {
    el_bad_key: 'ElevenLabs says your key is not valid, so I used another voice. Check it in Customise.',
    el_quota: 'Your ElevenLabs credits are used up, so I used another voice for now.',
    el_permission: 'Your ElevenLabs key isn\'t allowed to make speech. On elevenlabs.io › Developers › API keys, turn on Text to Speech for it (or make a key without restrictions).',
    el_voice: 'That ElevenLabs voice isn\'t available on your plan, so I used another voice. Pick a different one in Customise.',
    daily_limit: 'Gemini\'s free voice is used up for today, so I\'m using the computer\'s voice. An ElevenLabs key in Customise gives a natural voice again.',
    output: 'I couldn\'t play sound just now. Check the volume and the output in System Settings › Sound.'
  };
  function voiceHint() { const i = Voice.lastIssue(); if (i && VOICE_HINTS[i.code]) showHint(i.code); }
  function setStatus() {
    const m = face.mood;
    $('buddyStatus').textContent = listening ? 'Listening…' : pending ? 'Thinking…' : m === 'concerned' ? 'Checking on you' : m === 'sleepy' ? 'Napping. Say hi!' : m === 'calm' ? 'Right here with you' : 'Here with you';
  }
  function updateFace() {
    const c = engine.checkin, lvl = engine.risk.level;
    let m;
    if (listening) m = 'listening';
    else if ((c && (c.variant === 'alert' || c.variant === 'emergency')) || lvl >= 2) m = 'concerned';
    else if (c || breathing) m = 'calm';
    else if (modelMood && Date.now() - modelMoodAt < 60000) m = modelMood;
    else if (Date.now() - lastActivity > 300000) m = 'sleepy';
    else m = 'happy';
    face.setMood(m); setStatus();
  }
  const HINTS = Object.assign({}, VOICE_HINTS, {
    no_key: 'Add a free Gemini key in Customise so I can really chat with you.',
    bad_key: "That Gemini key didn't work. Check it in Customise.",
    rate_limited: "I'm a bit out of breath, too many messages. Give me a minute and I'll be back to normal.",
    offline: "I can't reach the internet, so I'm on simple replies for now.",
    failed: 'My AI brain had a hiccup, so that was a simple reply. Try again in a moment.',
    blocked: 'My AI brain had a hiccup, so that was a simple reply. Try again in a moment.',
    timeout: 'That took too long, so here is a simple reply. Try again in a moment.'
  });
  // Scripted replies when the AI is not available (no key, offline, limits).
  function fallback(text, selfHarm) {
    if (selfHarm) return botSay(tr('care'));
    const intent = Safety.fallbackIntent(text, lastOffer);
    if (intent === 'breathe') { lastOffer = null; return breathe(); }
    if (intent === 'glad') { lastOffer = null; return botSay(tr('glad')); }
    const k = ['other', 'f1', 'f2'][fbIdx++ % 3]; lastOffer = k === 'other' ? 'breathe' : null;
    return botSay(tr(k));
  }
  // A sandboxed preview (like the published Harmony page) blocks calls to Google: say so plainly.
  let previewBlocked = false;
  document.addEventListener('securitypolicyviolation', e => { if (/googleapis/.test(e.blockedURI || '')) previewBlocked = true; });
  HINTS.preview = 'This preview blocks outside connections, so I can only give simple replies here. To chat with the AI and hear my voice, open index.html from the Harmony download in Chrome or Edge.';
  // the CSP report can arrive just after the failed request, so wait a moment before choosing the hint
  function hint(code) { if (code === 'offline' && !previewBlocked) { setTimeout(() => showHint(previewBlocked ? 'preview' : 'offline'), 400); return; } showHint(code === 'offline' ? 'preview' : code); }
  function showHint(code) { const h = HINTS[code]; if (h && !hinted[code]) { hinted[code] = true; say('sys', h); } }

  async function sendToCompanion(text, selfHarm) {
    pending = true; $('sendBtn').setAttribute('aria-disabled', 'true'); setStatus();
    const typing = say('bot typing', ''); typing.setAttribute('aria-label', prof.name + ' is typing'); typing.innerHTML = '<i></i><i></i><i></i>';
    const lang = $('lang').value, e0 = epoch;
    try {
      const r = await Brain.ask({ key: Store.key(), history: Store.history().concat({ role: 'user', text }), system: Brain.systemPrompt({ profile: prof, lang, snap: lastSnap }) });
      typing.remove();
      Store.pushHistory('user', text); Store.pushHistory('model', r.text);
      lastOffer = null;
      if (epoch !== e0) { say('bot', r.text); return; } // a safety prompt happened meanwhile: show quietly
      if (r.mood) { modelMood = r.mood; modelMoodAt = Date.now(); }
      pending = false; updateFace();
      say('bot', r.text);
      if (r.crisis && !selfHarm) { say('bot', '', { helpline: true }); engine.addLog('decision', 'Companion: the AI noticed a possible crisis the fixed rules missed, so the helpline was shown'); renderLog(); }
      speakOut(r.text, !r.breathe).then(() => { if (r.breathe && epoch === e0) breathe(); });
    } catch (e) {
      typing.remove(); pending = false; updateFace();
      if (epoch !== e0) return;
      fallback(text, selfHarm);
      hint(e.code);
    } finally { pending = false; $('sendBtn').removeAttribute('aria-disabled'); setStatus(); }
  }

  // Every message goes through the safety rules first; only ordinary chat reaches the AI.
  function handleText(v) {
    lastActivity = Date.now();
    const c = Safety.classify(v, engine.checkin);
    if (c.kind === 'chat' && pending && !c.selfHarm) return false;
    say('me', v);
    if (nudge) { const i = Safety.fallbackIntent(v, 'breathe'); closeNudge(c.kind !== 'chat' ? 'superseded' : i === 'breathe' ? 'breathe' : i === 'glad' ? 'declined' : 'replied'); }
    if (c.selfHarm) say('bot', '', { helpline: true }); // always, whatever else happens
    if (c.kind === 'help') { epoch++; engine.respond('help'); botSay(tr(familyReady() ? 'help' : 'helpSim')); }
    else if (c.kind === 'ok') { epoch++; engine.respond(engine.checkin && engine.checkin.variant === 'emergency' ? 'cancel' : 'ok'); botSay(tr('ok')); }
    else if (c.kind === 'breathe') breathe();
    else if (c.kind === 'hold') { epoch++; botSay(tr('hold'), true); }
    else if (pending) botSay(tr('care'));
    else sendToCompanion(v, c.selfHarm);
    renderBanner(); renderLog(); updateFace();
    return true;
  }

  document.querySelectorAll('[data-q]').forEach(b => b.onclick = () => { Voice.unlock(); answer(b.dataset.q); });
  $('chatForm').onsubmit = e => {
    e.preventDefault(); Voice.unlock();
    const v = $('chatInput').value.trim(); if (!v) return;
    if (handleText(v)) $('chatInput').value = '';
  };
  $('lang').onchange = () => say('sys', 'Language: ' + $('lang').selectedOptions[0].textContent);

  /* voice input */
  function startListening(byTap) {
    if (listening) return;
    Voice.stop();
    listening = Voice.listen({
      lang: $('lang').value,
      onPartial: t => { $('chatInput').value = t; },
      onFinal: t => { $('chatInput').value = handleText(t) ? '' : t; },
      onState: (st, why) => {
        if (st === 'listening') { $('micBtn').classList.add('on'); $('micBtn').setAttribute('aria-pressed', 'true'); updateFace(); return; }
        listening = null; $('micBtn').classList.remove('on'); $('micBtn').setAttribute('aria-pressed', 'false'); updateFace();
        if (st === 'idle' || (st === 'unheard' && !byTap)) return; // hands-free: stay quiet when nobody spoke
        if (st === 'denied' && APP) {
          const PHONE = !!window.harmonyApp.phone;
          say('sys', PHONE ? 'Harmony isn\'t allowed to use the microphone (or speech recognition) yet. In the phone\'s Settings › Apps › Harmony, allow Microphone' + (window.harmonyApp.platform === 'ios' ? ' and Speech Recognition' : '') + ', then tap the mic again.'
            : MAC ? 'Harmony isn\'t allowed to use the microphone yet. In System Settings › Privacy & Security › Microphone, turn Harmony on, then quit Harmony (⌘Q) and open it again.'
            : 'Harmony isn\'t allowed to use the microphone. In Settings › Privacy & security › Microphone, turn on microphone access for desktop apps, then tap the mic again.');
          if (!micSettingsShown && window.harmonyApp.mic && window.harmonyApp.mic.openSettings) { micSettingsShown = true; window.harmonyApp.mic.openSettings(); }
          return;
        }
        const msg = {
          denied: 'The browser blocked the microphone. In Chrome, click the icon at the left of the address bar and allow Microphone. In Safari, use Safari › Settings › Websites › Microphone. Then tap the mic again.',
          unheard: "I didn't catch anything. Tap the mic, wait for it to turn on, and speak a little closer.",
          nokey: APP && window.harmonyApp.phone ? 'This phone\'s speech service couldn\'t understand that language here. Add your Gemini key (or an ElevenLabs key) in Customise (tap ' + prof.name + '\'s face) and I\'ll use it instead, or switch to English. You can always type.'
            : APP ? 'Talking in the Harmony app uses your Gemini key (or an ElevenLabs key) to understand speech. Add your key in Customise (tap ' + prof.name + '\'s face), then tap the mic again. You can always type.'
            : 'This browser can\'t turn speech into text by itself. Add your free Gemini key in Customise (tap ' + prof.name + '\'s face) and I\'ll understand you with it, or open Harmony in Google Chrome.'
        }[st];
        if (msg) { say('sys', msg); if (st === 'nokey' && byTap) { openDialog(); setTimeout(() => $('optKey').focus(), 50); } return; }
        say('sys', {
          nomic: 'No microphone found. Check System Settings › Sound › Input, then tap the mic again.',
          busy: 'Another app is using the microphone. Close it (for example a video call), then tap the mic again.',
          offline: "I couldn't reach Google to understand your voice. Check the internet, or type.",
          bad_key: 'Google refused your Gemini key while listening. Check the key in Customise.',
          el_bad_key: 'ElevenLabs refused your key while listening. Check it in Customise.',
          el_quota: 'Your ElevenLabs credits are used up, so I couldn\'t write down what you said. Type, or add a Gemini key.',
          el_permission: 'Your ElevenLabs key isn\'t allowed to turn speech into text. Turn on Speech to Text for it on elevenlabs.io, or add a Gemini key.',
          timeout: 'Understanding your voice took too long. Tap the mic and try again.',
          rate_limited: 'Your Gemini key is over its free limit for a minute. Try the mic again shortly, or type.',
          unsupported: 'Talking isn\'t available here. Use the Harmony app or Google Chrome, or type.'
        }[why] || "Voice didn't work this time" + (why ? ' (' + why + ')' : '') + '. Tap the mic to try again, or type.');
      }
    });
    updateFace();
  }
  if (!Voice.supportsListening()) { $('micBtn').disabled = true; $('micBtn').title = 'Talking needs the Harmony app, Chrome, Edge or Safari'; }
  $('micBtn').onclick = () => { Voice.unlock(); lastActivity = Date.now(); if (listening) listening.stop(); else startListening(true); };
  $('voiceBtn').onclick = () => { prof = Store.saveProfile({ voiceOn: !prof.voiceOn }); if (!prof.voiceOn) Voice.stop(); applyProfile(); };

  /* customise */
  function chip(label, pressed, onclick, svg) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.setAttribute('aria-pressed', String(pressed));
    if (svg) b.insertAdjacentHTML('beforeend', svg);
    b.append(document.createTextNode(label)); b.onclick = onclick; return b;
  }
  const cap = w => w.charAt(0).toUpperCase() + w.slice(1);
  function buildDialog() {
    const A = $('optAnimal'), F = $('optFur'), X = $('optAcc'); A.textContent = ''; F.textContent = ''; X.textContent = '';
    for (const a of Avatar.ANIMALS) A.append(chip(cap(a), prof.animal === a, () => {
      const keepName = !prof.name || prof.name === Store.DEFAULT_NAMES[prof.animal];
      prof = Store.saveProfile({ animal: a, name: keepName ? Store.DEFAULT_NAMES[a] : prof.name }); applyProfile();
    }, Avatar.svg(Object.assign({}, prof, { animal: a, accessory: 'none' }), 'happy')));
    for (const f of Avatar.FURS) {
      const b = chip(f === 'classic' ? 'Natural' : cap(f), prof.fur === f, () => { prof = Store.saveProfile({ fur: f }); applyProfile(); });
      b.insertAdjacentHTML('afterbegin', '<span class="sw" style="background:' + Avatar.swatch(prof.animal, f) + '"></span>'); F.append(b);
    }
    for (const x of Avatar.ACCESSORIES) X.append(chip(x === 'none' ? 'None' : cap(x), prof.accessory === x, () => { prof = Store.saveProfile({ accessory: x }); applyProfile(); }));
    $('optName').value = prof.name; $('optUser').value = prof.userName;
    $('optVoice').textContent = '';
    for (const v of Voice.VOICES) { const o = document.createElement('option'); o.value = v; o.textContent = v; o.selected = v === prof.voice; $('optVoice').append(o); }
    $('optVoiceOn').checked = prof.voiceOn; $('optHands').checked = prof.handsFree; $('optHands').disabled = !Voice.supportsListening();
  }
  function applyProfile() {
    face.render(prof); dlgFace.render(prof); dlgFace.setMood('happy');
    $('buddyName').textContent = prof.name; $('chatInput').placeholder = 'Talk to ' + prof.name + '…';
    $('buddyFace').setAttribute('aria-label', 'Customise ' + prof.name);
    $('buddyFine').textContent = prof.name + ' is an AI friend, not a doctor. With a free Gemini key, Google may use chats to improve its models.';
    $('voiceBtn').textContent = prof.voiceOn ? 'Voice on' : 'Voice off'; $('voiceBtn').setAttribute('aria-pressed', String(prof.voiceOn));
    if ($('buddyDlg').open) buildDialog();
    updateFace();
  }
  function openDialog() {
    buildDialog(); $('optKey').value = Store.key(); $('optEleven').value = Store.elevenKey(); $('elevenMsg').textContent = ''; fillElevenVoices(elevenList); if (Store.elevenKey() && !elevenList) testEleven(); $('keyMsg').textContent = Store.persistent ? '' : 'This page cannot save settings, so they last until you close it.';
    const d = $('buddyDlg'); if (d.showModal) d.showModal(); else d.setAttribute('open', '');
  }
  $('buddyFace').onclick = openDialog; $('custBtn').onclick = openDialog;
  $('optName').onchange = e => { prof = Store.saveProfile({ name: e.target.value.trim().slice(0, 20) || Store.DEFAULT_NAMES[prof.animal] }); applyProfile(); };
  $('optUser').onchange = e => { prof = Store.saveProfile({ userName: e.target.value.trim().slice(0, 30) }); applyProfile(); };
  $('optVoice').onchange = e => { prof = Store.saveProfile({ voice: e.target.value }); };
  $('optVoiceOn').onchange = e => { prof = Store.saveProfile({ voiceOn: e.target.checked }); if (!prof.voiceOn) Voice.stop(); applyProfile(); };
  $('optHands').onchange = e => { prof = Store.saveProfile({ handsFree: e.target.checked }); };
  $('optSample').onclick = () => { Voice.unlock(); Voice.speak(tr('hi2', { name: prof.name, user: prof.userName ? ', ' + prof.userName : '' }), voiceOpts()).then(voiceHint); };
  // An ElevenLabs key in the Gemini box goes to its own box instead of replacing the Gemini key.
  let movedAt = 0;
  function saveGeminiKey(v) {
    if (Store.looksEleven(v)) {
      movedAt = Date.now();
      Store.setElevenKey(v); $('optEleven').value = Store.elevenKey(); $('optKey').value = Store.key();
      $('keyMsg').textContent = 'That is an ElevenLabs key, so I put it in the ElevenLabs box below. The AI brain needs your Gemini key from Google AI Studio.';
      return false;
    }
    Store.setKey(v); Object.keys(hinted).forEach(k => delete hinted[k]); return true;
  }
  $('optKey').onchange = e => { saveGeminiKey(e.target.value); };
  $('optTest').onclick = async () => {
    // (the box's change event may already have moved an ElevenLabs key out just before this click)
    if (!saveGeminiKey($('optKey').value) || (Date.now() - movedAt < 1500 && !$('optKey').value)) { testEleven(); return; }
    const m = $('keyMsg'); m.textContent = 'Testing…'; $('optTest').disabled = true;
    try {
      const r = await Brain.ask({ key: Store.key(), history: [{ role: 'user', text: 'Say a cheerful hello in under ten words.' }], system: Brain.systemPrompt({ profile: prof, lang: $('lang').value, snap: null }) });
      m.textContent = 'It works! ' + prof.name + ' says: ' + r.text;
    } catch (e) {
      m.textContent = { no_key: 'Paste a key first.', bad_key: 'Google says this key is not valid.', rate_limited: 'The key works but is over its free limit right now. Try again in a minute.', offline: "Can't reach Google. Check the internet." }[e.code] || 'Google had a problem (' + (e.code || 'error') + '). Try again in a moment.';
    } finally { $('optTest').disabled = false; }
  };
  function fillElevenVoices(list) {
    const sel = $('optElevenVoice'); sel.textContent = '';
    if (!list || !list.length) { $('elevenVoiceRow').hidden = true; return; }
    for (const v of list) { const o = document.createElement('option'); o.value = v.id; o.textContent = v.name + (v.category && v.category !== 'premade' ? ' (' + v.category + ')' : ''); o.selected = v.id === prof.elevenVoice; sel.append(o); }
    if (!list.some(v => v.id === prof.elevenVoice)) { prof = Store.saveProfile({ elevenVoice: list[0].id }); sel.value = list[0].id; }
    $('elevenVoiceRow').hidden = false;
  }
  let elevenList = null;
  async function testEleven() {
    Store.setElevenKey($('optEleven').value);
    const m = $('elevenMsg');
    if (!Store.elevenKey()) { m.textContent = 'Paste an ElevenLabs key first.'; fillElevenVoices(null); return; }
    m.textContent = 'Testing…'; $('optElevenTest').disabled = true;
    try {
      const r = await Voice.elevenVoices(Store.elevenKey());
      if (!r.ok) { m.textContent = ({ el_bad_key: 'ElevenLabs says this key is not valid.', el_quota: 'The key works but its credits are used up.', el_permission: 'This key is missing a permission. On elevenlabs.io › Developers › API keys, edit the key and turn on Text to Speech, Voices (read) and Speech to Text, or make a key without restrictions.', timeout: "ElevenLabs didn't answer in time. Try again.", offline: "Can't reach ElevenLabs. Check the internet." })[r.code] || 'ElevenLabs had a problem (' + r.code + ').'; return; }
      elevenList = r.voices; fillElevenVoices(r.voices);
      m.textContent = 'It works! Pick a voice and press Play sample. ' + prof.name + ' will speak with it.';
      Object.keys(hinted).filter(k => /^el_/.test(k)).forEach(k => delete hinted[k]);
    } finally { $('optElevenTest').disabled = false; }
  }
  $('optEleven').onchange = e => { Store.setElevenKey(e.target.value); if (!Store.elevenKey()) { fillElevenVoices(null); $('elevenMsg').textContent = 'ElevenLabs is off. Gemini or the computer voice speaks instead.'; } };
  $('optElevenTest').onclick = testEleven;
  $('optElevenVoice').onchange = e => { prof = Store.saveProfile({ elevenVoice: e.target.value }); };
  $('optForget').onclick = () => { Store.clearHistory(); $('chatLog').textContent = ''; say('sys', 'Chat forgotten'); greet(); };

  function greet() { botSay(tr('hi2', { name: prof.name, user: prof.userName ? ', ' + prof.userName : '' })); }
  function startCompanion() {
    applyProfile();
    if (Store.fixSwappedKey()) say('sys', 'Your ElevenLabs key was in the Gemini box, so I moved it to its own box for my voice. To chat with the AI, add your Gemini key from Google AI Studio in Customise.');
    const h = Store.history();
    if (h.length) say('sys', 'Earlier');
    for (const x of h) say(x.role === 'user' ? 'me' : 'bot', x.text);
    say('bot', tr('hi2', { name: prof.name, user: prof.userName ? ', ' + prof.userName : '' }));
    if (!Store.key()) { hinted.no_key = true; say('sys', 'Tip: tap ' + prof.name + "'s face to add a free Gemini key, so we can really chat."); }
    setInterval(updateFace, 15000);
  }

  /* ---------- breathing coach: 4 s in, 6 s out, readings compared before and after ---------- */
  const coach = { secs: 60, run: null };
  let lastBreath = 0;
  const fmtClock = s => Math.floor(s / 60) + ':' + String(Math.max(0, s % 60)).padStart(2, '0');
  const buzz = p => { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) { /* not on this device */ } };
  function coachIdle() {
    $('coachCue').textContent = 'Six slow breaths a minute';
    $('coachSub').textContent = 'Breathe in as the circle grows, and out as it shrinks.';
    $('coachPick').hidden = false; $('coachGo').hidden = false; $('coachGo').textContent = 'Start';
    $('orb').style.transform = 'scale(.62)'; $('orb').className = 'orb';
    renderPast();
  }
  function openCoach(auto) {
    const d = $('coachDlg');
    if (!d.open) { $('coachResult').hidden = true; coachIdle(); if (d.showModal) d.showModal(); else d.setAttribute('open', ''); }
    if (auto && !coach.run) startCoach();
  }
  function startCoach() {
    const c = engine.checkin;
    // breathing can answer a stress check-in, never a fall, an alert countdown or an emergency
    if (c && (c.source !== 'stress' || c.variant === 'final' || c.variant === 'emergency')) { closeCoachDlg(); botSay(tr('hold'), true); renderBanner(); return; }
    engine.respond('breathe', coach.secs); renderBanner(); renderLog();
    lastActivity = Date.now(); epoch++;
    coach.run = { t0: performance.now(), secs: coach.secs, before: Coach.snapshot(engine, 15), lastPhase: null, raf: 0, timer: 0 };
    breathing = true; updateFace();
    $('coachPick').hidden = true; $('coachGo').textContent = 'Stop'; $('coachResult').hidden = true;
    botSay(tr('b0'));
    const frame = () => {
      const r = coach.run; if (!r) return;
      const t = (performance.now() - r.t0) / 1000, ph = Coach.phaseAt(t);
      if (t >= r.secs) { finishCoach(true); return; }
      const e = ph.p < 0 ? 0 : 0.5 - Math.cos(Math.PI * ph.p) / 2; // ease in and out
      const k = ph.phase === 'in' ? e : 1 - e;
      if (!RM.matches) $('orb').style.transform = 'scale(' + (0.62 + 0.38 * k).toFixed(3) + ')';
      if (ph.phase !== r.lastPhase) {
        r.lastPhase = ph.phase;
        $('orb').className = 'orb ' + ph.phase;
        $('coachCue').textContent = ph.phase === 'in' ? 'Breathe in' : 'Breathe out';
        buzz(ph.phase === 'in' ? 90 : [40, 70, 40]); // phones only; the band's motor joins with a firmware update
      }
      $('coachSub').textContent = 'Breath ' + ph.breath + ' of ' + Math.round(r.secs / Coach.CYCLE) + ' · ' + fmtClock(Math.ceil(r.secs - t)) + ' left';
      r.raf = requestAnimationFrame(frame);
    };
    // rAF pauses in a hidden window; a timer makes sure the session still ends on time
    coach.run.timer = setTimeout(() => finishCoach(true), coach.secs * 1000 + 300);
    frame();
  }
  function finishCoach(done) {
    const r = coach.run; if (!r) return;
    coach.run = null; cancelAnimationFrame(r.raf); clearTimeout(r.timer);
    breathing = false; lastBreath = Date.now(); updateFace();
    const ran = Math.round((performance.now() - r.t0) / 1000);
    if (ran < 30) { engine.addLog('user', 'Breathing session stopped after ' + ran + ' s'); renderLog(); if ($('coachDlg').open) coachIdle(); return; }
    const s = Coach.summarize(r.before, Coach.snapshot(engine, 15), Math.min(ran, r.secs));
    Store.pushSession(s);
    const text = Coach.resultText(s, $('lang').value);
    engine.addLog('user', 'Breathing session ' + s.secs + ' s: ' + Coach.resultText(s, 'en')); renderLog();
    if ($('coachDlg').open) { coachIdle(); $('coachCue').textContent = done ? 'Well done' : 'Stopped'; $('coachSub').textContent = ''; $('coachResult').textContent = text; $('coachResult').hidden = false; $('coachGo').textContent = 'Again'; }
    botSay(tr('bd') + ' ' + text, true);
  }
  function stopCoach() { if (coach.run) { const r = coach.run; coach.run = null; cancelAnimationFrame(r.raf); clearTimeout(r.timer); breathing = false; updateFace(); } closeCoachDlg(); }
  function closeCoachDlg() { const d = $('coachDlg'); if (d.open) { if (d.close) d.close(); else d.removeAttribute('open'); } }
  function renderPast() {
    const list = Store.sessions().slice(-6).reverse(), ul = $('coachPast'); ul.textContent = '';
    for (const s of list) { const li = document.createElement('li'); li.textContent = new Date(s.at).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) + ' · ' + Math.round(s.secs / 60 * 10) / 10 + ' min · ' + Coach.resultText(s, 'en'); ul.append(li); }
    if (!list.length) { const li = document.createElement('li'); li.textContent = 'No sessions yet.'; ul.append(li); }
    const n = Store.nudges(), asked = n.filter(x => x.answer && x.answer !== 'superseded'), yes = asked.filter(x => x.answer === 'breathe' || x.answer === 'replied');
    $('coachYield').textContent = n.length ? prof.name + ' checked in ' + n.length + ' time' + (n.length === 1 ? '' : 's') + ' when your stress rose; you took it up ' + yes.length + ' time' + (yes.length === 1 ? '' : 's') + (asked.length ? ' (' + Math.round(100 * yes.length / asked.length) + '% of answered).' : '.') : '';
  }
  $('coachPick').onclick = e => { const b = e.target.closest('[data-secs]'); if (!b) return; coach.secs = +b.dataset.secs; $('coachPick').querySelectorAll('[data-secs]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); };
  $('coachGo').onclick = () => { Voice.unlock(); if (coach.run) finishCoach(false); else startCoach(); };
  $('coachClose').onclick = () => { if (coach.run) finishCoach(false); closeCoachDlg(); };
  $('coachDlg').addEventListener('cancel', () => { if (coach.run) finishCoach(false); });
  $('coachCopy').onclick = async () => { try { await navigator.clipboard.writeText(Coach.csv(Store.sessions())); $('coachCopy').textContent = 'Copied'; } catch (e) { $('coachCopy').textContent = 'Copy was blocked here'; } setTimeout(() => { $('coachCopy').textContent = 'Copy sessions'; }, 2500); };
  $('breatheBtn').onclick = () => { Voice.unlock(); openCoach(false); };

  /* ---------- companion check-in when stress rises, saying why ---------- */
  let nudge = null; // { at, el, timer }
  function maybeNudge(x) {
    const n = Explain.shouldNudge(x, { history: Store.nudges().map(v => v.at), lastBreath, busy: breathing || pending || !!listening || !!nudge || $('coachDlg').open }, Date.now());
    if (!n) return;
    const at = Date.now(), text = Explain.text('nudge', x, $('lang').value);
    Store.pushNudge({ at, stress: n.stress, reasons: n.reasons, answer: null });
    Store.pushHistory('model', text); // so the AI knows what it just asked
    engine.addLog('decision', 'Companion check-in: Stress Index ' + n.stress + ' and rising while still (' + n.reasons.join(', ') + ')'); renderLog();
    const d = say('bot', text); d.classList.add('nudge');
    const row = document.createElement('div'); row.className = 'row';
    const yes = document.createElement('button'); yes.type = 'button'; yes.className = 'pill solid'; yes.textContent = 'Breathe with me';
    const no = document.createElement('button'); no.type = 'button'; no.className = 'pill light'; no.textContent = "I'm fine";
    yes.onclick = () => { Voice.unlock(); say('me', 'Breathe with me'); closeNudge('breathe'); openCoach(true); };
    no.onclick = () => { say('me', "I'm fine"); closeNudge('declined'); botSay(tr('ok')); };
    row.append(yes, no); d.append(row);
    lastOffer = 'breathe';
    nudge = { at, el: d, timer: setTimeout(() => closeNudge('ignored'), 120000) };
    speakOut(text, true); updateFace();
  }
  function closeNudge(answer) {
    if (!nudge) return;
    clearTimeout(nudge.timer); const r = nudge.el.querySelector('.row'); if (r) r.remove();
    Store.updateNudge(nudge.at, { answer });
    if (answer !== 'superseded') engine.addLog('user', 'Companion check-in answer: ' + ({ breathe: 'took the breather', declined: '"I\'m fine"', ignored: 'no answer in 2 min', replied: 'replied in chat' }[answer] || answer));
    nudge = null; renderLog();
  }

  /* ---------- countdown sound and vibration ---------- */
  let actx = null;
  document.addEventListener('pointerdown', () => { try { if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch (e) { /* no audio */ } }, { capture: true });
  function beep(freq, vol, dur) {
    if (!actx) return;
    try {
      const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime;
      o.frequency.value = freq; o.type = 'sine'; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + dur + 0.05);
    } catch (e) { /* ignore */ }
  }
  // stage 1: a soft double tone every 5 s; stage 2: a beep every second that grows louder
  function alarmTick() {
    const c = engine.checkin;
    if (!c || !c.deadline || !Store.alerts().sound) return;
    const left = c.deadline - engine.sec, since = engine.sec - c.opened;
    if (c.variant === 'alert' && since % 5 === 0) { beep(660, 0.08, 0.18); setTimeout(() => beep(880, 0.08, 0.18), 220); buzz([200, 100, 200]); }
    if (c.variant === 'final') { const k = 1 - left / H.config.finalCountdown; beep(988, 0.08 + 0.3 * k, 0.25); buzz(400); }
  }

  /* ---------- family alerts (Telegram + ntfy) ---------- */
  const fam = { active: null, poll: 0 };
  function setBannerNote(t) { bannerNote = t; if (engine.checkin && engine.checkin.variant === 'emergency') $('bNote').textContent = t; }
  // The band's GPS fix, or else the phone's own location when Harmony runs on a phone.
  const bestFix = () => engine.lastFix || (window.harmonyApp && window.harmonyApp.lastFix ? window.harmonyApp.lastFix() : null);
  function alertFamily(n) {
    const cfg = Store.alerts();
    if (!Alerts.configured(cfg)) { engine.addLog('alert', 'Family alerts are not set up, so nobody was told'); setBannerNote('Family alerts are not set up, so nobody was told. Call 112 if you need help.'); renderLog(); return; }
    if (fam.active && Date.now() - fam.active.at < 10 * 60e3) { engine.addLog('system', 'Family already alerted for this emergency'); renderLog(); return; }
    const ackId = Date.now().toString(36);
    fam.active = { ackId, at: Date.now(), tries: 0, cfg };
    const msg = Alerts.compose({ kind: 'emergency', origin: n.origin, reasons: n.reasons, hr: lastSnap && lastSnap.hr, fix: bestFix(), wearer: cfg.wearer || prof.userName, ackId });
    setBannerNote('Sending your location to your family…');
    sendAlert(msg);
  }
  function sendAlert(msg) {
    const a = fam.active; if (!a) return;
    a.tries++;
    Alerts.send(a.cfg, msg).then(res => {
      if (fam.active !== a) return;
      const s = Alerts.summary(res);
      engine.addLog('alert', (s.ok ? 'Family alert sent: ' : 'Family alert failed (try ' + a.tries + '): ') + s.text); renderLog();
      if (s.ok) {
        setBannerNote('Your family has been sent your location' + (s.all ? '.' : ' (' + s.text + ').'));
        toast('Family alert sent', 'good');
        if (Alerts.telegramReady(a.cfg)) watchAck(a);
      } else if (a.tries < 4) { setBannerNote('Could not reach your family yet. Trying again… Call 112 if you need help.'); setTimeout(() => sendAlert(msg), 15000); }
      else setBannerNote('Could not reach your family: ' + s.text + '. Call 112 if you need help.');
    });
  }
  function watchAck(a) {
    clearInterval(fam.poll);
    const state = {}, until = Date.now() + 15 * 60e3; let busy = false;
    fam.poll = setInterval(async () => {
      if (fam.active !== a || Date.now() > until) { clearInterval(fam.poll); return; }
      if (busy) return; busy = true;
      try {
        const by = await Alerts.checkAck(a.cfg.token, a.ackId, state);
        if (by && fam.active === a) {
          clearInterval(fam.poll);
          const secs = Math.round((Date.now() - a.at) / 1000);
          engine.addLog('event', by + ' saw the family alert and tapped "I\'ve got it" (' + secs + ' s after it was sent)'); renderLog();
          setBannerNote(by + ' has seen your alert.'); toast(by + ' has seen your alert', 'good');
          botSay(tr('ackd', { who: by }));
          Alerts.send(a.cfg, Alerts.compose({ kind: 'ack', by, wearer: a.cfg.wearer || prof.userName }));
        }
      } catch (e) { /* try again next round */ } finally { busy = false; }
    }, 4000);
  }
  function familyAllClear() {
    const a = fam.active; if (!a) return;
    fam.active = null; clearInterval(fam.poll); bannerNote = '';
    Alerts.send(a.cfg, Alerts.compose({ kind: 'clear', wearer: a.cfg.wearer || prof.userName })).then(res => { engine.addLog('alert', 'All-clear sent to family: ' + Alerts.summary(res).text); renderLog(); });
  }

  // settings
  function famState() {
    const a = Store.alerts(), on = Alerts.configured(a);
    const n = Alerts.chatList(a.chats).length + (Alerts.ntfyTarget(a.ntfy) ? 1 : 0);
    $('famState').textContent = on ? 'Family alerts are on (' + n + ' contact' + (n === 1 ? '' : 's') + ').' : 'Family alerts are off.';
    $('famSetup').textContent = on ? 'Change' : 'Set up';
  }
  function famLoad() { const a = Store.alerts(); $('alToken').value = a.token; $('alChats').value = a.chats; $('alWearer').value = a.wearer; $('alNtfy').value = a.ntfy; $('alSound').checked = a.sound; famState(); }
  const famMsg = t => { $('alMsg').textContent = t; };
  $('alToken').onchange = e => { Store.saveAlerts({ token: e.target.value.trim() }); famState(); famMsg(Alerts.tokenOk(e.target.value) || !e.target.value.trim() ? '' : 'That does not look like a bot token (123456789:ABC…).'); };
  $('alChats').onchange = e => { Store.saveAlerts({ chats: Alerts.chatList(e.target.value).join(', ') }); e.target.value = Store.alerts().chats; famState(); };
  $('alWearer').onchange = e => { Store.saveAlerts({ wearer: e.target.value.trim().slice(0, 30) }); };
  $('alNtfy').onchange = e => { const v = e.target.value.trim(); Store.saveAlerts({ ntfy: v }); famState(); famMsg(!v || Alerts.ntfyTarget(v) ? '' : 'Use letters, digits, - or _ for the ntfy topic.'); };
  $('alSound').onchange = e => { Store.saveAlerts({ sound: e.target.checked }); };
  $('alFind').onclick = async () => {
    const box = $('alFound'); box.hidden = true; box.textContent = ''; famMsg('Looking…');
    try {
      const chats = await Alerts.findChats($('alToken').value);
      if (!chats.length) { famMsg('No chats yet. Ask each family member to open your bot in Telegram and tap Start, then try again.'); return; }
      famMsg('Tap a name to add it:');
      for (const c of chats) {
        const b = chip(c.name + (c.type !== 'private' ? ' (group)' : ''), Alerts.chatList(Store.alerts().chats).includes(c.id), () => {
          const cur = Alerts.chatList(Store.alerts().chats), on = cur.includes(c.id);
          Store.saveAlerts({ chats: (on ? cur.filter(x => x !== c.id) : cur.concat(c.id)).join(', ') });
          $('alChats').value = Store.alerts().chats; b.setAttribute('aria-pressed', String(!on)); famState();
        });
        box.append(b);
      }
      box.hidden = false;
    } catch (e) { famMsg(e.code === 'offline' ? "Can't reach Telegram here. Use the Harmony app or open index.html in Chrome or Edge." : e.message); }
  };
  $('alTest').onclick = async () => {
    const cfg = Store.alerts();
    if (!Alerts.configured(cfg)) { famMsg('Add a bot token and at least one chat ID (or an ntfy topic) first.'); return; }
    famMsg('Sending…'); $('alTest').disabled = true;
    try {
      const res = await Alerts.send(cfg, Alerts.compose({ kind: 'test', wearer: cfg.wearer || prof.userName, fix: bestFix() }));
      const s = Alerts.summary(res); famMsg((s.ok ? 'Sent: ' : 'Not sent: ') + s.text);
      engine.addLog('system', 'Test family alert: ' + s.text); renderLog();
    } finally { $('alTest').disabled = false; }
  };
  $('famSetup').onclick = () => { const d = $('alertsBox'); d.open = true; d.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' }); setTimeout(() => $(Alerts.tokenOk(Store.alerts().token) ? 'alChats' : 'alToken').focus({ preventScroll: true }), 400); };
  famLoad();

  /* ---------- settings ---------- */
  $('gate').oninput = e => { H.config.gate = +e.target.value; $('gateOut').textContent = Math.round(H.config.gate * 100) + '%'; $('gateMark').style.left = Math.round(H.config.gate * 100) + '%'; };
  $('ciTimeout').onchange = e => { H.config.gentleTimeout = Math.max(10, Math.min(180, +e.target.value || 45)); };
  $('gsrDir').onchange = e => { H.config.gsrRisesWithArousal = e.target.checked; };
  $('recal').onclick = () => { engine.base = { hr: 0, hrN: 0, gsr: 0, gsrN: 0 }; engine.stress = null; engine.addLog('system', 'Baseline reset, learning again'); renderLog(); };

  /* ---------- export ---------- */
  const flash = t => { $('copyMsg').textContent = t; setTimeout(() => { $('copyMsg').textContent = ''; }, 4000); };
  async function copy(text, what) { try { await navigator.clipboard.writeText(text); flash(what + ' copied'); } catch (e) { flash('Copy was blocked here'); } }
  $('csvCopy').onclick = () => copy(engine.csv(), engine.samples.length + ' readings');
  $('logCopy').onclick = () => copy(engine.log.slice().reverse().map(l => [l.time.toLocaleString(), l.kind, l.level != null ? LV[l.level] : '', l.conf != null ? Math.round(l.conf * 100) + '%' : '', l.text, l.action].join('\t')).join('\n'), 'Log');
  $('csvDl').onclick = () => {
    try {
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([engine.csv()], { type: 'text/csv' }));
      const d = new Date(); a.download = 'harmony_' + d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0') + '_' + String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0') + '.csv';
      document.body.appendChild(a); a.click(); a.remove(); flash('If nothing downloaded, this preview blocks it: use Copy.');
    } catch (e) { flash('Download blocked here: use Copy'); }
  };

  /* ---------- heartbeat: show staleness ---------- */
  setInterval(() => {
    if (paused || !source) return;
    const age = lastAt ? (Date.now() - lastAt) / 1000 : null;
    $('lastSeen').textContent = (source ? source.name : '') + ' · ' + engine.samples.length + ' readings' + (engine.gaps ? ' · ' + engine.gaps + ' gaps' : '') + (age != null ? ' · last ' + age.toFixed(1) + ' s ago' : ' · waiting for the first line');
    if (live && age != null && age > 3) setConn('error', 'No data for ' + Math.round(age) + ' s'); // the next reading turns it back to live
  }, 500);

  startCompanion();
  if (!APP) use(new H.SimulatorSource()); // the app starts the board or the simulator itself
})(window.Harmony);
