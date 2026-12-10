// A bottom tab bar for phones: Home (status, situations, last two minutes), Readings (tiles and the
// band's sensors), Bao (the companion, full height) and More (history, settings, family alerts).
// Only the chosen tab's sections are shown; everything else on the page is untouched.
const TABS = [
  { id: 'home', label: 'Home', sel: ['#riskCard', '#simBar', '.trace'],
    icon: '<path d="M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5h-5v5H5a1 1 0 0 1-1-1z"/>' },
  { id: 'readings', label: 'Readings', sel: ['.readings', '.devsec'],
    icon: '<path d="M3 12h4l2.5-6 5 12 2.5-6h4"/>' },
  { id: 'bao', label: 'Bao', sel: ['.talk'],
    icon: '<path d="M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-8l-4 3.5V16H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/>' },
  { id: 'more', label: 'More', sel: ['.history', '.foot'],
    icon: '<circle cx="6" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18" cy="12" r="1.3"/>' }
];

export function installTabs(doc) {
  const main = doc.querySelector('main'); if (!main || doc.querySelector('.tabbar')) return null;
  const html = doc.documentElement;
  // The Device list sits beside the chat on a laptop; on a phone it belongs with the readings.
  const dev = doc.querySelector('.talk .device');
  if (dev) {
    const sec = doc.createElement('section'); sec.className = 'devsec';
    const wrap = doc.createElement('div'); wrap.className = 'wrap'; wrap.appendChild(dev); sec.appendChild(wrap);
    const r = doc.querySelector('.readings'); (r && r.nextSibling) ? main.insertBefore(sec, r.nextSibling) : main.appendChild(sec);
  }
  for (const t of TABS) for (const s of t.sel) doc.querySelectorAll(s).forEach(el => { el.dataset.tab = t.id; });

  const bar = doc.createElement('nav'); bar.className = 'tabbar'; bar.setAttribute('aria-label', 'Sections');
  bar.innerHTML = TABS.map(t => '<button type="button" data-go="' + t.id + '" aria-label="' + t.label + '">' +
    '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + t.icon + '</svg>' +
    '<span>' + t.label + '</span><i class="badge" hidden></i></button>').join('');
  doc.body.appendChild(bar);

  // the top bar's height (it wraps on narrow phones), for the sticky banner and the chat height
  const nav = doc.querySelector('.nav');
  if (nav && window.ResizeObserver) new ResizeObserver(() => html.style.setProperty('--navh', nav.offsetHeight + 'px')).observe(nav);

  let cur = null;
  const saved = (() => { try { return sessionStorage.getItem('harmony.tab'); } catch (e) { return null; } })();
  function go(id, keepScroll) {
    if (!TABS.some(t => t.id === id)) id = 'home';
    if (id === cur) { if (!keepScroll) window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    cur = id; html.dataset.tab = id;
    main.querySelectorAll('[data-tab]').forEach(el => el.classList.toggle('tab-on', el.dataset.tab === id));
    bar.querySelectorAll('button').forEach(b => { const on = b.dataset.go === id; b.classList.toggle('on', on); b.setAttribute('aria-current', on ? 'page' : 'false'); });
    if (id === 'bao') { const bd = bar.querySelector('[data-go=bao] .badge'); bd.hidden = true; const log = doc.getElementById('chatLog'); if (log) log.scrollTop = log.scrollHeight; }
    try { sessionStorage.setItem('harmony.tab', id); } catch (e) { /* private mode */ }
    if (!keepScroll) window.scrollTo(0, 0);
    window.dispatchEvent(new Event('resize')); // charts measure themselves again
  }
  bar.addEventListener('click', e => { const b = e.target.closest('button[data-go]'); if (b) go(b.dataset.go); });
  go(saved || 'home');

  // Anything that scrolls to a part of the page (e.g. "Set up" family alerts) first opens its tab.
  const tabOf = el => { const s = el && el.closest && el.closest('[data-tab]'); return s && s.dataset.tab; };
  const orig = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (...a) { const t = tabOf(this); if (t && t !== cur) go(t, true); return orig.apply(this, a); };
  doc.addEventListener('focusin', e => { const t = tabOf(e.target); if (t && t !== cur && !e.target.closest('.tabbar')) go(t, true); });
  // Hide the tab bar while the on-screen keyboard is up (it would sit on top of the message box).
  const vv = window.visualViewport;
  let fullH = Math.max(window.innerHeight, vv ? vv.height : 0);
  const kb = () => {
    const h = vv ? vv.height : window.innerHeight, a = doc.activeElement;
    const editing = !!(a && a.matches && a.matches('input:not([type=checkbox]):not([type=radio]),textarea'));
    if (!editing) fullH = Math.max(fullH, h);
    html.classList.toggle('typing', editing && h < fullH - 120);
  };
  (vv || window).addEventListener('resize', kb);
  window.addEventListener('orientationchange', () => { fullH = 0; setTimeout(kb, 400); });
  doc.addEventListener('focusin', () => setTimeout(kb, 350));
  doc.addEventListener('focusout', () => setTimeout(kb, 60));

  // A dot on Bao when it says something while you're on another tab.
  const log = doc.getElementById('chatLog');
  if (log) new MutationObserver(ms => {
    if (cur === 'bao') return;
    if (ms.some(m => [...m.addedNodes].some(n => n.classList && n.classList.contains('bot') && !n.classList.contains('typing')))) bar.querySelector('[data-go=bao] .badge').hidden = false;
  }).observe(log, { childList: true });
  return { go, current: () => cur };
}
