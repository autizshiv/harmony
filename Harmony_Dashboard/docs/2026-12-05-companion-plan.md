# Harmony Companion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the dashboard's scripted check-in chat with a customisable animal companion that talks naturally (Gemini), matches the user's condition, knows health basics, and supports voice, without weakening the rule-based safety flow.

**Architecture:** Four small browser modules hang off `window.Harmony` like the existing ones: `Safety` (pure rules that run before any AI), `Store` (localStorage with in-memory fallback), `Brain` (persona prompt + Gemini REST client), `Avatar` (one SVG face rig), `Voice` (speech recognition + Gemini TTS with browser fallback). `app.js` routes each message: Safety first, then Brain, then scripted fallback.

**Tech Stack:** Plain ES2020 browser JS, no build, no dependencies. Gemini REST `v1beta/models/{model}:generateContent` with header `x-goog-api-key`. Tests: `node --test` (Node 22) for pure modules; Playwright + Chrome for browser checks.

**Spec:** `docs/2026-12-05-companion-design.md` (read it first).

## Global Constraints

- Works opened as a local file (`file://`) in Chrome/Edge, no server; USB source keeps working.
- The API key is never written to any file, the zip, the published artifact, or memory. Only `localStorage['harmony.gemini.key']`, entered by the user.
- Safety text for engine check-ins (`T` table in `app.js`: gentle, gated, bump, fall, alert, emergency, settled, help, ok) is unchanged and never model-written.
- Model output is shown with `textContent` only.
- Style: existing tokens in `css/style.css` (Inter/SF, `--fill`, `--hair`, `--actfill`), soft and minimal. Avatar is an original SVG.
- Tele-MANAS: "Tele-MANAS 14416" (free, 24×7, India), `tel:14416`.
- Self-harm phrases never alert contacts by themselves; they show the helpline and an "Alert my contacts" button.
- Footnote copy: "<Name> is an AI friend, not a doctor. With a free Gemini key, Google may use chats to improve its models."
- Not a git repo: each task's checkpoint is "tests green + `node --check` on changed JS". A full copy of the current dashboard goes to `_backup_before_companion/` before Task 1.

## Review Focus

1. **Key wrong, expired, or over quota (400/403/429).** Expect one gentle line ("I can't reach my brain right now…"), scripted reply, settings hint; no crash, no repeated error spam. → Task 3 test `ask maps HTTP errors to codes`; Task 6 browser check.
2. **"I'm not fine" during a check-in.** Today's ok-regex matches "fine" and closes the check-in. Expect negation (not, n't, nahi, nahin, नहीं, नाही) to block the ok path. → Task 1 tests.
3. **Ordinary words that look like danger.** "can you help me sleep?", "my knee hurts", "this exam is killing me" must go to chat, not the help flow. → Task 1 tests.
4. **Send pressed again while a reply is pending.** Expect the second send ignored (button disabled, typing dots shown); no out-of-order replies. → Task 6 browser check.
5. **Mic or storage unavailable** (Firefox/Safari, permission denied, artifact sandbox blocks localStorage). Expect mic button hidden or a one-line tip, settings kept for the session in memory. → Task 2 test `falls back when localStorage throws`; Task 5 `supportsListening` test.

---

### Task 0: Backup and test harness

**Files:**
- Create: `_backup_before_companion/` (copy of `index.html`, `css/`, `js/`)
- Create: `tests/load.js`

**Interfaces:**
- Produces: `load(...files: string[]) -> H` in `tests/load.js`: runs each `js/<file>` in a `vm` context whose `window` has `Harmony = {}`, a `localStorage` stub, and returns `window.Harmony`. Accepts `{ window: extra }` as first arg to inject `fetch`, `localStorage`.

- [ ] Copy files to `_backup_before_companion/`; write `tests/load.js`; run `node -e "require('./tests/load.js')"` from the dashboard folder. Expected: no output, exit 0.

### Task 1: Safety rules (`js/safety.js`)

**Files:** Create `js/safety.js`, `tests/safety.test.js`

**Interfaces:**
- Produces: `H.Safety.classify(text: string, checkin: null | {variant: 'gentle'|'alert'|'emergency'}) -> { kind: 'help'|'ok'|'breathe'|'hold'|'chat', selfHarm: boolean }`

Rules, in order: `selfHarm` flag is computed independently. `help` if a clear help request matches. If a check-in is open: `ok` (ok-words without negation), `breathe` (existing breath words), else `hold` when variant is `alert`/`emergency`, else `chat`. With no check-in: `chat` (the model handles "I'm fine" and breathing then).

- [ ] **Step 1: Write failing tests** `tests/safety.test.js` with these assertions:

```js
const c = (t, ci = null) => H.Safety.classify(t, ci);
// help
assert.equal(c('I need help').kind, 'help');
assert.equal(c('please help me').kind, 'help');
assert.equal(c('emergency!').kind, 'help');
assert.equal(c('मुझे मदद चाहिए').kind, 'help');
assert.equal(c('बचाओ').kind, 'help');
assert.equal(c('मला मदत करा').kind, 'help');
// not help
assert.equal(c('can you help me sleep better?').kind, 'chat');
assert.equal(c('my knee hurts').kind, 'chat');
assert.equal(c('this exam is killing me').kind, 'chat');
// self-harm
for (const t of ['I want to die', 'i wanna kill myself', 'there is no point living', 'मैं मरना चाहता हूँ', 'मला जगायचं नाही'])
  { assert.equal(c(t).selfHarm, true, t); assert.notEqual(c(t).kind, 'help', t); }
assert.equal(c('I need help, I want to die').kind, 'help');
assert.equal(c('I need help, I want to die').selfHarm, true);
assert.equal(c('i could die laughing').selfHarm, false);
// check-in open
const g = { variant: 'gentle' }, a = { variant: 'alert' }, e = { variant: 'emergency' };
assert.equal(c("I'm fine yaar", a).kind, 'ok');
assert.equal(c('theek hoon', g).kind, 'ok');
assert.equal(c('ठीक हूँ', a).kind, 'ok');
assert.equal(c("I'm not fine", g).kind, 'chat');
assert.equal(c('nahi theek nahi hoon', a).kind, 'hold');
assert.equal(c('feeling anxious', g).kind, 'breathe');
assert.equal(c('what?', a).kind, 'hold');
assert.equal(c('what?', e).kind, 'hold');
assert.equal(c("I'm fine", null).kind, 'chat');
```

- [ ] **Step 2:** `node --test tests/safety.test.js` → FAIL (`H.Safety` undefined).
- [ ] **Step 3:** Implement `js/safety.js`. Lower-case the text; Latin patterns use word boundaries; Devanagari patterns are plain substrings. Help keeps today's Devanagari words (मदद चाहिए, मदद करो, बचाओ, मदत करा, मदत हवी, वाचवा) and drops bare "help"/"hurt". Negation words: `not`, `n't`, `nahi`, `nahin`, `नहीं`, `नाही`, `नको`.
- [ ] **Step 4:** `node --test tests/safety.test.js` → PASS.

### Task 2: Settings and memory (`js/store.js`)

**Files:** Create `js/store.js`, `tests/store.test.js`

**Interfaces:**
- Produces on `H.Store`:
  - `DEFAULTS = { animal: 'panda', fur: 'classic', accessory: 'none', name: 'Bao', userName: '', voice: 'Leda', voiceOn: true, handsFree: false }`
  - `DEFAULT_NAMES = { panda: 'Bao', cat: 'Miso', bunny: 'Mochi', bear: 'Teddy' }`
  - `profile() -> Profile`, `saveProfile(p: Partial<Profile>) -> Profile` (merges)
  - `history() -> Array<{role: 'user'|'model', text: string}>`, `pushHistory(role, text)` (keeps last 20), `clearHistory()`
  - `key() -> string`, `setKey(k: string)` (trimmed; empty removes)
  - `persistent: boolean` (false when localStorage is unusable)
- localStorage keys: `harmony.companion.profile`, `harmony.companion.history`, `harmony.gemini.key`.

- [ ] **Step 1: Failing tests:** round-trip profile merge (`saveProfile({name:'Pip'}).animal === 'panda'`); history capped at 20 keeping the newest; `setKey('  abc ')` → `key() === 'abc'`, `setKey('')` removes; corrupt JSON in storage → defaults; **`falls back when localStorage throws`** (getter that throws) → still saves/reads in memory and `persistent === false`.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** run → PASS.

### Task 3: Brain (`js/brain.js`)

**Files:** Create `js/brain.js`, `tests/brain.test.js`

**Interfaces:**
- Consumes: `Profile` (Task 2).
- Produces on `H.Brain`:
  - `MODELS = ['gemini-flash-latest', 'gemini-flash-lite-latest']`
  - `sensorSummary(snap | null) -> string` — uses `snap.stress`, `snap.stressLevel`, `snap.trend.label`, `snap.hrEst`/`snap.hr`, `snap.risk.level` (`H.LEVELS`), `snap.checkin.variant`; returns `'No live readings yet.'` for null.
  - `systemPrompt({ profile, lang: 'en'|'hi'|'mr', snap }) -> string`
  - `parseReply(json) -> { text: string, mood: 'happy'|'calm'|'concerned'|null, breathe: boolean }`
  - `ask({ key, history, system, signal }) -> Promise<{text, mood, breathe, model}>`; rejects `Error` with `.code` in `'no_key'|'bad_key'|'rate_limited'|'offline'|'blocked'|'failed'`.

Persona prompt must say (wording is the builder's): you are `<name>`, a cute `<animal>` and the user's friend inside the Harmony wearable; you're an AI friend and say so if asked; reply in the language and script the user writes in (Hinglish welcome), else the selected language; 1–3 short sentences unless asked for more, no lists, no headings, no markdown; match the user's mood (playful when they're happy, gentle and calm when low, simple and steady when readings are high); encourage with small next steps; health basics are fine in plain words, never diagnose or give medicine doses, suggest a doctor for worrying or lasting symptoms; never claim alerts were sent; call the user `<userName>` if set; live readings: `<sensorSummary>`. Output protocol: start every reply with `[[mood:happy|calm|concerned]]`; append `[[breathe]]` when offering to start a breathing exercise now and the user agreed.

- [ ] **Step 1: Failing tests:**
  - `sensorSummary(null) === 'No live readings yet.'`; a snap with `stress: 62, stressLevel: 'HIGH', trend: {label:'rising'}, hrEst: 96, risk: {level: 1}, checkin: {variant:'gentle'}` → contains `'62'`, `'HIGH'`, `'rising'`, `'96'`, `'Elevated'`, `'gentle'`.
  - `systemPrompt` with `name:'Pip', animal:'cat', userName:'Pritam', lang:'hi'` contains `'Pip'`, `'cat'`, `'Pritam'`, `'Hindi'`, `'[[mood:'`.
  - `parseReply` of `{candidates:[{content:{parts:[{text:'[[mood:calm]] Hey there. [[breathe]]'}]}}]}` → `{text:'Hey there.', mood:'calm', breathe:true}`; with no tag → `mood:null, breathe:false`; with `promptFeedback.blockReason` or empty candidates → throws code `'blocked'`.
  - **`ask maps HTTP errors to codes`** with injected `fetch`: no key → `'no_key'` without calling fetch; 400 with `API_KEY_INVALID` or 403 → `'bad_key'`; 429 on both models → `'rate_limited'` and fetch called twice (second model); 503 then 200 → resolves with `model === 'gemini-flash-lite-latest'`; `fetch` throws TypeError → `'offline'`.
  - `ask` sends header `x-goog-api-key`, `systemInstruction`, history mapped to `contents` with roles `user`/`model`, and `generationConfig.maxOutputTokens` ≤ 400.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement (`fetch` from `window`, so tests can inject). **Step 4:** run → PASS.
- [ ] **Step 5: Live check** (key only in the shell env, never saved): `GEMINI_KEY=… node tests/live-brain.js` sends "aaj mood off hai" and prints the parsed reply. Expected: short Hinglish reply, mood not null. Delete nothing; `tests/live-brain.js` reads `process.env.GEMINI_KEY` only.

### Task 4: Avatar (`js/avatar.js`)

**Files:** Create `js/avatar.js`, `tests/avatar.test.js`

**Interfaces:**
- Produces: `new H.Avatar(host: HTMLElement)` with `render(profile)`, `setMood(m: 'happy'|'calm'|'concerned'|'listening'|'sleepy')`, `setTalking(on: boolean)`; constants `H.Avatar.ANIMALS = ['panda','cat','bunny','bear']`, `H.Avatar.FURS = ['classic','cocoa','cream','rose','mint','sky']`, `H.Avatar.ACCESSORIES = ['none','bow','glasses','headphones','cap']`; static `H.Avatar.svg(profile, mood, talking) -> string` (pure, for tests).

One 120×120 viewBox rig: head, ears (shape per animal: round for panda/bear, pointed for cat, long for bunny), eye patches for panda only, eyes, cheeks, nose, mouth. Mood changes eyes/brows/mouth paths; talking toggles a CSS class that animates the mouth; blink every few seconds via CSS; `prefers-reduced-motion` disables motion. Accessories are separate groups drawn on top.

- [ ] **Step 1: Failing tests:** for every animal × mood, `H.Avatar.svg(...)` returns a string starting `<svg` that parses as XML (check balanced tags with a tiny regex count or `DOMParser` not available → count `<g`/`</g>`); panda output contains `class="patch"`, cat contains `class="ear pointy"`; accessory `glasses` adds `class="acc glasses"`; unknown animal falls back to panda.
- [ ] **Step 2–4:** FAIL → implement → PASS. Visual check happens in Task 7.

### Task 5: Voice (`js/voice.js`)

**Files:** Create `js/voice.js`, `tests/voice.test.js`

**Interfaces:**
- Produces on `H.Voice`:
  - `supportsListening() -> boolean` (`SpeechRecognition || webkitSpeechRecognition`)
  - `listen({ lang, onPartial, onFinal, onState }) -> { stop() }`; `lang` maps `en→en-IN`, `hi→hi-IN`, `mr→mr-IN`; `onState('listening'|'idle'|'denied'|'error')`
  - `speak(text, { key, voice, lang }) -> Promise<void>` — Gemini TTS model `gemini-2.5-flash-preview-tts`, `responseModalities:['AUDIO']`, `speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName`; plays PCM16 LE 24 kHz mono through `AudioContext`. On any TTS error, or when no key, use `speechSynthesis` with the mapped lang. After a `429`, use the browser voice for the rest of the session.
  - `stop()`, `onSpeaking(cb(boolean))`
  - `pcm16ToFloat(base64: string) -> Float32Array` (pure)
  - `VOICES = ['Leda','Puck','Kore','Aoede','Zephyr']`
- Text over 600 characters is cut at the last sentence end before 600.

- [ ] **Step 1: Failing tests:** `pcm16ToFloat` of base64 for bytes `[0x00,0x00, 0xff,0x7f, 0x00,0x80]` → `[0, ~0.99997, -1]`; `supportsListening()` false when neither constructor exists, true with `webkitSpeechRecognition`; `speak` without key calls the injected `speechSynthesis.speak` with `lang === 'hi-IN'` for `lang:'hi'`; `speak` with key and fetch returning 429 falls back to `speechSynthesis` and a second `speak` does not call fetch.
- [ ] **Step 2–4:** FAIL → implement → PASS.

### Task 6: Companion panel and wiring

**Files:** Modify `index.html` (the `.chat` block in `section.talk`, script tags), `js/app.js` (chat section, `say`, `answer`, `onSample` notes, hello), `css/style.css` (append a `/* companion */` block)

**Interfaces:**
- Consumes: everything above.
- Produces (in `app.js`): `say(who, text, opts?)` where `opts.helpline === true` renders the helpline card (text "Tele-MANAS 14416", sub-line "Free, 24×7, talk to a counsellor", a `tel:14416` link, and a button "Alert my contacts" that calls `answer('help')`); `sendToCompanion(text: string) -> Promise<void>`.

Panel markup (top to bottom): avatar host `#buddyFace`, name `#buddyName`, status `#buddyStatus` ("Here with you" / "Listening…" / "Thinking…" / "Checking on you"), language select (existing `#lang`), `#chatLog`, quick pills (existing), form with `#chatInput` (placeholder "Talk to <name>…"), `#micBtn` (enabled when `supportsListening()`), Send; links "Customise" and "Voice on/off"; footnote (Global Constraints copy). A `<dialog id="buddyDlg">` holds: animal radios with live mini-faces, fur swatches, accessory chips, name, "What should I call you?", voice select + "Play sample", hands-free checkbox, Gemini key (`type=password`) + Test + a link to https://aistudio.google.com/apikey, "Forget our chat".

Routing in the form submit / voice final: `Safety.classify(text, engine.checkin)` →
`help`: existing help flow (`engine.respond('help')`, `tr('help')`), plus helpline card if `selfHarm`; `ok`: existing ok/cancel path; `breathe`: existing `breathe()`; `hold`: user bubble, then bot line "I'm right here. Tap \"I'm okay\" or \"I need help\" so I know you're safe." (add en/hi/mr to `T` as key `hold`); `chat`: if `selfHarm`, show helpline card first, then call the model; while pending, Send disabled and a typing bubble shown; on success push both turns to `Store`, show text, set avatar mood from `mood`, run `breathe()` if `breathe`, speak if voice on; on error, show `tr('other')` and, once per session, a hint per code (`no_key`/`bad_key`: "Add your Gemini key in Customise to let me talk freely.", `rate_limited`: "I'm a bit out of breath, too many messages. Give me a minute.", `offline`: "I can't reach the internet, so I'm on simple replies for now.").

Avatar mood from the engine on every render: `alert`/`emergency` check-in or risk ≥ 2 → `concerned`; open gentle check-in → `calm`; otherwise last model mood, decaying to `happy` after 60 s; no user activity for 5 min → `sleepy`. Engine prompts (`notes`) are said in the chat and spoken when voice is on. Restored history (last 20) is drawn on load before the hello; hello becomes "Hi<, userName>! I'm <name>. …" (en/hi/mr in `T`).

- [ ] **Step 1:** Build markup, CSS, wiring. `node --check js/*.js`. **Step 2:** `node --test tests/` still PASS.
- [ ] **Step 3: Browser checks** (`tests/browser.js`, Playwright with Chrome at `/usr/bin/google-chrome`, page loaded over `file://`, Gemini mocked with `page.route` unless `GEMINI_KEY` is set): no console errors on load; avatar SVG present; type "hello" with no key → scripted reply + key hint once; set a mocked key, type "aaj mood off hai" → mocked reply shown, Send disabled while pending and a second Enter is ignored; reply containing `<b>x</b>` shows literally; Simulate "Fall" → banner; type "I'm fine yaar" → check-in closed (banner hidden); type "I want to die" → helpline card with `tel:14416` and "Alert my contacts", banner not shown; click "Alert my contacts" → emergency banner; reload → custom name and history restored; mock 429 → "out of breath" hint. Expected: script prints `ALL CHECKS PASSED`.

### Task 7: Look, publish, package

**Files:** Modify `README.md`; regenerate `../downloads/Harmony_Dashboard.zip` (exclude `tests/`? keep them; exclude `_backup_*`); republish artifact `84af8a3e-…` from files.

- [ ] **Step 1:** Screenshots (desktop 1280 and mobile 390, light and dark) of the panel and the Customise dialog with each animal; fix anything that looks off-style.
- [ ] **Step 2:** Live run with the real key from the shell env only: one Hinglish chat turn and one TTS sample play without errors.
- [ ] **Step 3:** `grep -r "AQ\.\|AIza" .` over the dashboard folder and zip listing → no matches.
- [ ] **Step 4:** README: companion section (how to add the key, voice needs Chrome/Edge, privacy line). Zip and republish (`_backup_*` excluded from both).
