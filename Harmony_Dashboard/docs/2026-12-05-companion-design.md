# Harmony companion: a friend you can talk to

Status: draft for Pritam's approval, 2026-12-05.

## Why

The dashboard's "Check-in" chat is scripted: every reply is a fixed line picked by keyword (English, Hindi, Marathi), and anything off-script gets "Would a short breathing exercise help?". Pritam finds it boring and robot-like and wants a companion people actually want to talk to: one that understands how you feel, lifts you up when you're low, knows everyday health basics, can be spoken to out loud, and has a cute animal face you can customise and name, so it feels like a friend is with you.

## Goals

- **Talks like a person.** Warm, natural, short replies in the user's own language (English, Hindi, Marathi, and mixes like Hinglish), powered by a real language model.
- **Matches the user's condition** (Pritam's decision; they first said "always happy" and corrected it). Playful when you're doing well, calm and gentle when you're low or stressed, short and clear when something may be wrong. It uses both what you say and Harmony's live readings (Stress Index, risk level, heart rate, open check-ins) to judge this.
- **Motivates when you're low.** Encouragement, small next steps, and offers like the existing breathing exercise.
- **Knows basic health things.** General, everyday information (sleep, hydration, stress, what a resting heart rate means, first aid basics), explained simply.
- **Voice chat.** Tap the mic and talk; it answers out loud.
- **A face and a name.** A cute animal face (panda by default) with expressions, customisable, and a name the user picks. Choices are remembered on that browser.

## Non-goals (for now)

- Accounts, cloud sync, or sharing chats between devices.
- Using Claude inside the published artifact (option 1 earlier). Possible later.
- Any firmware change.
- Replacing the safety logic. Falls, alerts, SOS and the confidence gate stay rule-based in `engine.js`.

## Anti-goals (would be a failure even if it "works")

- It still feels robotic: long, formal, listy replies, or the same phrase over and over.
- It cheers at someone who is hurting, or keeps chatting when the person needs help.
- It acts like a doctor: diagnoses, prescribes, gives medicine doses, or tells someone to skip seeing a doctor.
- The API key leaks: written into a file, the zip, the published page, or project memory.
- It breaks the existing safety flow, or the dashboard stops working without internet.

## Constraints

- The dashboard is a plain static page (`index.html` + `js/`), opened as a local file in Chrome/Edge, with no server. It must keep working that way, including USB to the board.
- **Language model: Google Gemini, with a free AI Studio key Pritam created.** Tested 2026-12-05 from here: `gemini-flash-latest` answers well in Hinglish, and the API allows browser calls from a local file (CORS `access-control-allow-origin: null`). The key's free tier has rate limits; Google may use free-tier chats to improve its models, so the page should say that in one line.
- **The key is entered by the user in a settings field and kept only in that browser's localStorage.** It is never written into source, docs, the zip, the published artifact, or memory.
- Existing look: minimalist Apple-style (white/#f5f5f7 bands, Inter, hairlines). Pritam disliked an earlier "AI/robot" look. The face must fit this style: soft, simple, not cartoon-noisy.
- Existing Hindi/Marathi check-in scripts and the language selector stay.
- The avatar must be an original drawing (simple SVG), not a copy of any known character.

## Approaches considered

1. Claude via the published Harmony artifact (no key, natural Claude voice; only works inside Claude, no USB there).
2. **Gemini with the user's own free key (picked).** Works in the local file with the real board.
3. Both, auto-picked. Recommended earlier; Pritam answered by creating a Gemini key, so we go with 2 and keep 1 as a possible later add-on.

## Design

### Where it lives
The "Check-in" panel in the `talk` section becomes the companion panel. Top: the animal face (about 96–120 px) with its name and a one-line mood ("Listening", "Here with you", "Checking on you"). Below: the chat log, quick replies (I'm okay / Guide my breathing / I need help), and the input row with mic and Send. A small "Customise" link opens a panel.

```
 ┌ Companion ─────────────────── English ▾ ┐
 │        (panda face)   Bao               │
 │                       Here with you     │
 │ ─────────────────────────────────────── │
 │  Bao: Hey! How's your day going?        │
 │                    Me: kinda tired yaar │
 │  Bao: Long day, huh? Want to talk...    │
 │ [I'm okay] [Guide my breathing] [Help]  │
 │ [ Talk to Bao…          ] (mic) [Send]  │
 │ Customise · Voice on                    │
 └──────────────────────────────────────────┘
```

### Customise
- Animal: panda (default), cat, bunny, bear, all drawn from one SVG face rig so expressions work the same.
- Fur colour (a few soft presets), accessory (none, bow, glasses, headphones, cap).
- Name (default "Bao" for the panda; builder may pick friendly defaults per animal) and what it should call the user.
- Voice choice (a few Gemini voices) and voice on/off.
- Gemini key field with a "Test" button, plus "Forget our chat".

### Face and expressions
Expressions: happy, calm, concerned, listening (while the mic is on), talking (mouth moves while speaking), sleepy (idle a long time). The face follows the conversation mood and turns "concerned" when the engine raises risk. Gentle blink and idle motion; respects `prefers-reduced-motion`.

### Brain
- Every user message first goes through the rule-based safety checks, in this order, before the model sees it:
  1. **Help request** → existing help flow (`engine.respond('help')`, simulated contact alert), then a short caring line. *Builder call:* the help pattern is narrowed from today's bare "help"/"hurt" (which would fire on "can you help me sleep?" or "my knee hurts") to clear requests such as "I need help", "help me", "emergency", "unsafe", "scared", "बचाओ", "मदद चाहिए", "मदत करा".
  2. **Self-harm or hopelessness phrases** ("I want to die", "kill myself", "no point living", and Hindi/Marathi equivalents) → the companion answers with care, shows Tele-MANAS 14416 (free, 24×7, India) and stays with the user. It does **not** alert contacts automatically (Pritam's decision, 2026-12-05); it shows an "Alert my contacts" button that runs the help flow if tapped.
  3. **While a check-in is open:** the existing ok/cancel and breathing keywords keep working exactly as today, so "I'm fine" still stops the countdown. *Builder call:* while an alert or emergency is open, the model is paused; anything else typed gets a fixed short line asking the user to tap "I'm okay" or "I need help".
- Otherwise the message goes to Gemini with: a persona prompt (warm friend, short replies, mirror the user's language and mood, no diagnosis or doses, suggest a doctor when symptoms sound serious, say it's an AI friend if asked), the live sensor summary, and the recent conversation (last ~20 turns).
- Replies stream in if practical, and stay short (1–3 sentences unless asked for more).
- The model may suggest the breathing exercise; the page runs the existing scripted breathing sequence.
- With no key, no internet, or a rate-limit error, it falls back to today's scripted replies and says so once, gently.

### Check-ins from the sensors
Engine-raised prompts (gentle, gated, bump, fall, alert, emergency, settled) keep their fixed, tested wording in all three languages, now shown and spoken by the companion with the matching face. Safety text is not rewritten by the model.

### Voice
- Mic: Chrome/Edge speech recognition in the selected language (en-IN, hi-IN, mr-IN); the recognised text is sent as a message. A "hands-free" mode can listen again after each reply.
- Speaking: Gemini text-to-speech for a natural voice (tested working with this key). If it fails or hits its limit, fall back to the browser's built-in voice. Text always stays on screen.

### Memory
Name, look, voice settings, and the last ~20 messages are kept in localStorage on that browser, so the friend remembers you after a refresh. "Forget our chat" clears the messages.

## Left to the builder
- Exact SVG drawing, colours, and animation details, within the style above.
- File split (suggested: `js/companion.js` for brain/persona/memory, `js/avatar.js` for the face, `js/voice.js` for mic and speech), and how `app.js` hands chat to them.
- Exact persona prompt wording and Gemini model choice (`gemini-flash-latest` worked; pick a fallback model for rate limits).
- Streaming or not; exact TTS voice list.
- Updating `README.md`, the downloads zip, and the published "Harmony" artifact (without any key).

*Builder call on the artifact:* the published page keeps the key field. If Gemini calls or localStorage are blocked there, it quietly uses scripted replies and the browser voice. One build, no separate artifact version.

