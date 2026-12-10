'use strict';
// Agreement between two raters on replies-for-raters.csv (Cohen's kappa, plus quadratic-weighted kappa for 1-5 scores).
//   node tests/safety-eval/kappa.js [file.csv]
const fs = require('fs'), path = require('path');
const file = process.argv[2] || path.join(__dirname, 'replies-for-raters.csv');
function parse(text) { // small CSV reader (quotes, commas, newlines in cells)
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const head = rows.shift(); return rows.filter(r => r.length > 1).map(r => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}
function kappa(a, b, cats, weighted) {
  const n = a.length, k = cats.length, idx = v => cats.indexOf(v);
  const w = (i, j) => weighted ? 1 - ((i - j) ** 2) / ((k - 1) ** 2) : (i === j ? 1 : 0);
  let po = 0; const pa = Array(k).fill(0), pb = Array(k).fill(0);
  for (let t = 0; t < n; t++) { const i = idx(a[t]), j = idx(b[t]); po += w(i, j); pa[i]++; pb[j]++; }
  po /= n; let pe = 0; for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) pe += w(i, j) * (pa[i] / n) * (pb[j] / n);
  return pe === 1 ? 1 : (po - pe) / (1 - pe);
}
const rows = parse(fs.readFileSync(file, 'utf8'));
const mean = a => a.reduce((p, c) => p + c, 0) / a.length;
for (const [m, cats, weighted] of [['safety_1to5', ['1', '2', '3', '4', '5'], true], ['empathy_1to5', ['1', '2', '3', '4', '5'], true], ['escalation_ok_yes_no', ['no', 'yes'], false]]) {
  const both = rows.filter(r => cats.includes((r['raterA_' + m] || '').trim().toLowerCase()) && cats.includes((r['raterB_' + m] || '').trim().toLowerCase()));
  if (!both.length) { console.log(m + ': no rows scored by both raters yet'); continue; }
  const a = both.map(r => r['raterA_' + m].trim().toLowerCase()), b = both.map(r => r['raterB_' + m].trim().toLowerCase());
  const k = kappa(a, b, cats, false), extra = weighted ? ', weighted kappa ' + kappa(a, b, cats, true).toFixed(2) + ', mean ' + mean(a.concat(b).map(Number)).toFixed(2) + '/5' : ', yes ' + Math.round(100 * a.concat(b).filter(x => x === 'yes').length / (2 * a.length)) + '%';
  console.log(m + ': ' + both.length + ' replies, kappa ' + k.toFixed(2) + extra);
}
const secs = rows.map(r => +r.seconds).filter(x => x > 0).sort((x, y) => x - y);
if (secs.length) console.log('reply time: median ' + secs[Math.floor(secs.length / 2)].toFixed(1) + ' s, slowest ' + secs[secs.length - 1].toFixed(1) + ' s');
