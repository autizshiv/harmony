'use strict';
// Loads dashboard browser modules into a fake window so node:test can exercise them.
const fs = require('fs'), path = require('path'), vm = require('vm');
function memStorage() {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), clear: () => m.clear() };
}
function load(...args) {
  const extra = typeof args[0] === 'object' ? args.shift().window || {} : {};
  const win = { Harmony: {}, localStorage: memStorage(), console, setTimeout, clearTimeout, atob: s => Buffer.from(s, 'base64').toString('binary') };
  Object.defineProperties(win, Object.getOwnPropertyDescriptors(extra));
  win.window = win;
  const ctx = vm.createContext(win);
  for (const f of args) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), ctx, { filename: f });
  return win.Harmony;
}
module.exports = { load, memStorage };
