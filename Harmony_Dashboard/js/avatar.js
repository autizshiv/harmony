/* Harmony companion face: one small SVG rig shared by four animals.
   Original drawing. Moods change eyes, brows and mouth; CSS adds blink, bob and talking. */
window.Harmony = window.Harmony || {};
(function (H) {
  'use strict';
  const ANIMALS = ['panda', 'cat', 'bunny', 'bear'];
  const FURS = ['classic', 'cocoa', 'cream', 'rose', 'mint', 'sky'];
  const ACCESSORIES = ['none', 'bow', 'glasses', 'headphones', 'cap'];
  const MOODS = ['happy', 'calm', 'concerned', 'listening', 'sleepy'];
  const INK = '#2d2d33', PINK = '#f6a5b5', CHEEK = '#ff9fb0';
  const NATURAL = { panda: '#ffffff', cat: '#f3bd85', bunny: '#f5f1ec', bear: '#c08e63' };
  const TINT = { cocoa: '#a8775a', cream: '#f6e6cc', rose: '#f8cad3', mint: '#c8ead8', sky: '#c9dff6' };
  const pick = (v, list) => (list.includes(v) ? v : list[0]);
  const shade = (hex, f) => '#' + [1, 3, 5].map(i => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * f))).toString(16).padStart(2, '0')).join('');

  function ears(animal, fur) {
    const o = 'stroke="' + INK + '" stroke-opacity=".14" stroke-width="1.5"';
    if (animal === 'cat') return '<g class="ear pointy"><path d="M22 54 L28 14 L54 34 Z" fill="' + fur + '" ' + o + ' stroke-linejoin="round"/><path d="M98 54 L92 14 L66 34 Z" fill="' + fur + '" ' + o + ' stroke-linejoin="round"/><path d="M29 44 L32 24 L45 35 Z" fill="' + PINK + '"/><path d="M91 44 L88 24 L75 35 Z" fill="' + PINK + '"/></g>';
    if (animal === 'bunny') return '<g class="ear long"><ellipse cx="43" cy="28" rx="10" ry="23" transform="rotate(-12 43 28)" fill="' + fur + '" ' + o + '/><ellipse cx="77" cy="28" rx="10" ry="23" transform="rotate(12 77 28)" fill="' + fur + '" ' + o + '/><ellipse cx="43" cy="30" rx="4.5" ry="15" transform="rotate(-12 43 30)" fill="' + PINK + '"/><ellipse cx="77" cy="30" rx="4.5" ry="15" transform="rotate(12 77 30)" fill="' + PINK + '"/></g>';
    const earFill = animal === 'panda' ? INK : fur, inner = animal === 'panda' ? INK : shade(fur, 0.78);
    return '<g class="ear round"><circle cx="27" cy="36" r="14" fill="' + earFill + '" ' + o + '/><circle cx="93" cy="36" r="14" fill="' + earFill + '" ' + o + '/><circle cx="27" cy="37" r="7" fill="' + inner + '"/><circle cx="93" cy="37" r="7" fill="' + inner + '"/></g>';
  }

  function eyes(mood, panda) {
    const c = panda ? '#ffffff' : INK, L = 44, R = 76, Y = 64;
    const open = (r, hi) => [L, R].map(x => (panda ? '<circle cx="' + x + '" cy="' + Y + '" r="' + (r + 0.6) + '" fill="#ffffff"/><circle cx="' + x + '" cy="' + (Y + 0.6) + '" r="' + (r - 1.6) + '" fill="' + INK + '"/>' : '<circle cx="' + x + '" cy="' + Y + '" r="' + r + '" fill="' + INK + '"/>') + '<circle cx="' + (x - 1.7) + '" cy="' + (Y - 1.9) + '" r="' + hi + '" fill="#ffffff"/>').join('');
    const arc = d => [L, R].map(x => '<path d="M' + (x - 6) + ' ' + Y + d + '" fill="none" stroke="' + c + '" stroke-width="2.6" stroke-linecap="round"/>').join('');
    if (mood === 'calm') return '<g class="eyes">' + arc(' q6 5 12 0') + '</g>';
    if (mood === 'sleepy') return '<g class="eyes">' + arc(' q6 2.5 12 0') + '</g><path class="zz" d="M96 22 h7 l-7 8 h7 M106 10 h5 l-5 6 h5" fill="none" stroke="' + INK + '" stroke-opacity=".5" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>';
    if (mood === 'concerned') return '<g class="eyes">' + open(5.6, 1.9) + '</g><g class="brows"><path d="M35 52 Q41 51 49 47" fill="none" stroke="' + INK + '" stroke-width="2.4" stroke-linecap="round"/><path d="M85 52 Q79 51 71 47" fill="none" stroke="' + INK + '" stroke-width="2.4" stroke-linecap="round"/></g>';
    if (mood === 'listening') return '<g class="eyes">' + open(6, 2.4) + '</g>';
    return '<g class="eyes">' + open(5.5, 1.9) + '</g>';
  }

  function mouth(mood, talking) {
    const s = 'fill="none" stroke="' + INK + '" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"';
    if (talking) return '<g class="mouth-talk"><ellipse cx="60" cy="82" rx="4.6" ry="3.6" fill="' + INK + '"/><ellipse cx="60" cy="84" rx="2.6" ry="1.4" fill="' + CHEEK + '"/></g>';
    const d = { happy: 'M52 79 Q56 84 60 79 Q64 84 68 79', calm: 'M55 80 Q60 84 65 80', concerned: 'M55 83 Q60 79.5 65 83', listening: '', sleepy: 'M57 81.5 Q60 83 63 81.5' }[mood];
    if (mood === 'listening') return '<g class="mouth"><ellipse cx="60" cy="81.5" rx="2.6" ry="2.2" fill="' + INK + '"/></g>';
    return '<g class="mouth"><path d="' + d + '" ' + s + '/></g>';
  }

  function accessory(a) {
    if (a === 'bow') return '<g class="acc bow"><path d="M84 26 L72 18 L73 34 Z M84 26 L96 18 L95 34 Z" fill="#ff6f91" stroke="#e0517a" stroke-width="1.2" stroke-linejoin="round"/><circle cx="84" cy="26" r="3.6" fill="#e0517a"/></g>';
    if (a === 'glasses') return '<g class="acc glasses" fill="none" stroke="#3a3a40" stroke-width="2.2"><circle cx="44" cy="64" r="10.5" fill="#ffffff" fill-opacity=".12"/><circle cx="76" cy="64" r="10.5" fill="#ffffff" fill-opacity=".12"/><path d="M54.5 63 Q60 59.5 65.5 63" stroke-linecap="round"/></g>';
    if (a === 'headphones') return '<g class="acc headphones"><path d="M19 62 Q18 20 60 18 Q102 20 101 62" fill="none" stroke="#5e6ad2" stroke-width="5" stroke-linecap="round"/><rect x="11" y="54" width="13" height="22" rx="6" fill="#5e6ad2"/><rect x="96" y="54" width="13" height="22" rx="6" fill="#5e6ad2"/></g>';
    if (a === 'cap') return '<g class="acc cap"><path d="M31 42 Q34 17 60 16 Q86 17 89 42 Q60 34 31 42 Z" fill="#0071e3"/><path d="M60 39 Q84 34 104 41 Q86 47 62 44 Z" fill="#005bb8"/><circle cx="60" cy="17" r="2.6" fill="#005bb8"/></g>';
    return '';
  }

  function svg(profile, mood, talking) {
    const p = profile || {}, animal = pick(p.animal, ANIMALS), furKey = pick(p.fur, FURS), m = pick(mood, MOODS), acc = pick(p.accessory, ACCESSORIES);
    const fur = furKey === 'classic' ? NATURAL[animal] : TINT[furKey], panda = animal === 'panda';
    const nose = panda || animal === 'bear' ? '<ellipse cx="60" cy="74" rx="4.8" ry="3.4" fill="' + INK + '"/>' : '<path d="M56.5 72.5 L63.5 72.5 L60 76.5 Z" fill="' + (animal === 'cat' ? '#ef8aa0' : PINK) + '" stroke="' + INK + '" stroke-opacity=".25" stroke-linejoin="round"/>';
    const muzzle = animal === 'bear' ? '<ellipse cx="60" cy="78" rx="13" ry="10" fill="' + shade(fur, 1.18) + '"/>' : '';
    const whiskers = animal === 'cat' ? '<g class="whiskers" stroke="' + INK + '" stroke-opacity=".35" stroke-width="1.3" stroke-linecap="round"><path d="M30 74 L14 71 M30 78 L14 80 M90 74 L106 71 M90 78 L106 80"/></g>' : '';
    const patches = panda ? '<ellipse class="patch" cx="44" cy="65" rx="11" ry="13.5" transform="rotate(-28 44 65)" fill="' + INK + '"/><ellipse class="patch" cx="76" cy="65" rx="11" ry="13.5" transform="rotate(28 76 65)" fill="' + INK + '"/>' : '';
    const tilt = m === 'listening' ? ' transform="rotate(-5 60 70)"' : '';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" class="buddy mood-' + m + (talking ? ' talking' : '') + '" aria-hidden="true">' +
      '<g class="bob"><g class="tilt"' + tilt + '>' + ears(animal, fur) +
      '<ellipse class="head" cx="60" cy="67" rx="41" ry="37" fill="' + fur + '" stroke="' + INK + '" stroke-opacity=".14" stroke-width="1.5"/>' +
      patches + muzzle + whiskers + eyes(m, panda) +
      '<ellipse cx="33" cy="78" rx="6.5" ry="3.8" fill="' + CHEEK + '" opacity=".55"/><ellipse cx="87" cy="78" rx="6.5" ry="3.8" fill="' + CHEEK + '" opacity=".55"/>' +
      nose + mouth(m, talking) + accessory(acc) + '</g></g></svg>';
  }

  class Avatar {
    constructor(host) { this.host = host; this.profile = {}; this.mood = 'happy'; this.talking = false; }
    draw() { if (this.host) this.host.innerHTML = svg(this.profile, this.mood, this.talking); }
    render(profile) { this.profile = Object.assign({}, profile); this.draw(); }
    setMood(m) { m = pick(m, MOODS); if (m !== this.mood) { this.mood = m; this.draw(); } }
    setTalking(on) { on = !!on; if (on !== this.talking) { this.talking = on; this.draw(); } }
  }
  Avatar.ANIMALS = ANIMALS; Avatar.FURS = FURS; Avatar.ACCESSORIES = ACCESSORIES; Avatar.MOODS = MOODS; Avatar.svg = svg;
  Avatar.swatch = (animal, fur) => (pick(fur, FURS) === 'classic' ? NATURAL[pick(animal, ANIMALS)] : TINT[fur]);
  H.Avatar = Avatar;
})(window.Harmony);
