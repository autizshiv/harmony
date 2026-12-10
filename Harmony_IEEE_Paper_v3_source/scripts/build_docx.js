// Build the IEEE-style Word version of the Harmony paper from blocks.json (made by tex2blocks.py).
// Usage: node build_docx.js blocks.json figs_dir out.docx
const fs = require('fs');
const path = require('path');
const {
  Document, Packer, Paragraph, TextRun, ImageRun, Table, TableRow, TableCell, WidthType, AlignmentType,
  BorderStyle, SectionType, TabStopType, LevelFormat, Math: OMath, MathRun, MathFraction, MathSubScript,
  MathSuperScript, MathSubSuperScript, MathSum, MathRoundBrackets, MathSquareBrackets, MathCurlyBrackets,
  VerticalAlign, TableLayoutType,
} = require('docx');

const [blocksFile, figDir, outFile] = process.argv.slice(2);
const blocks = JSON.parse(fs.readFileSync(blocksFile, 'utf8'));

const FONT = 'Times New Roman';
const COL = 5040;      // one column, DXA (3.5 in)
const FULL = 10440;    // text width, DXA (7.25 in)
const PX_COL = 336;    // 3.5 in at 96 px/in
const PX_FULL = 690;

// ---------------------------------------------------------------- runs
function runs(rs, opt = {}) {
  const size = opt.size || 20;
  return (rs || []).map((r) => {
    let t = r.t;
    if (opt.trimStart && r === rs[0]) t = t.replace(/^\s+/, '');
    return new TextRun({
      text: t, font: r.mono ? 'Courier New' : FONT, size: r.mono ? size - 2 : size,
      bold: !!(r.b || opt.bold), italics: !!(r.i || opt.italics), smallCaps: !!r.sc,
      subScript: !!r.sub, superScript: !!r.sup,
    });
  });
}
const T = (text, o = {}) => new TextRun({ text, font: FONT, size: o.size || 20, bold: o.bold, italics: o.italics, smallCaps: o.sc, superScript: o.sup, subScript: o.sub, allCaps: o.caps });

function para(rs, o = {}) {
  return new Paragraph({
    children: runs(rs, o),
    alignment: o.align || AlignmentType.JUSTIFIED,
    indent: o.noIndent ? undefined : { firstLine: o.firstLine === undefined ? 200 : o.firstLine },
    spacing: { before: o.before || 0, after: o.after || 0, line: o.line || 240 },
    keepNext: o.keepNext, keepLines: o.keepLines,
  });
}

// ---------------------------------------------------------------- math helpers
const M = (s) => new MathRun(s);
const sub = (base, s) => new MathSubScript({ children: [M(base)], subScript: [M(s)] });
const subsup = (base, s, p) => new MathSubSuperScript({ children: [M(base)], subScript: [M(s)], superScript: [M(p)] });
const frac = (n, d) => new MathFraction({ numerator: n, denominator: d });

const EQ = {
  '1': [M('R='), M('𝔼'), new MathSquareBrackets({ children: [sub('C', 'FP'), sub('𝟏', 'FP'), M('+'), sub('C', 'FN'), sub('𝟏', 'FN'), M('+'), sub('C', 'Q'), sub('𝟏', 'Q')] }), M(',')],
  '2': [M('c<'), subsup('τ', 'k', '*'), M('='), frac([sub('C', 'FP'), M('−'), sub('C', 'Q')], [sub('C', 'FP'), M('+'), sub('C', 'D,k')]), M('.')],
  '3': [sub('μ', 't'), M('=α'), sub('f', 't'), M('+'), new MathRoundBrackets({ children: [M('1−α')] }), sub('μ', 't−1'), M(',')],
  '4': [sub('d', 't'), M('='), frac([sub('f', 't'), M('−'), sub('μ', 't−1')], [sub('σ', 't−1'), M('+ε')]), M(',')],
  '5': [M('p=σ'), new MathRoundBrackets({ children: [M('A ln'), frac([M('v')], [M('1−v')]), M('+B')] }), M(',  v∈'), new MathSquareBrackets({ children: [new MathSuperScript({ children: [M('10')], superScript: [M('−4')] }), M(', 1−'), new MathSuperScript({ children: [M('10')], superScript: [M('−4')] })] }), M(',')],
  '6': [sub('SI', 't'), M('=100·'), frac([new MathSum({ children: [sub('w', 'i'), sub('d̄', 'i,t')], subScript: [M('i')] })], [new MathSum({ children: [sub('w', 'i')], subScript: [M('i')] })]), M(',   i∈'), new MathCurlyBrackets({ children: [M('HR, GSR, FSR')] }), M(',')],
};

function eqPara(num) {
  return new Paragraph({
    tabStops: [{ type: TabStopType.CENTER, position: COL / 2 }, { type: TabStopType.RIGHT, position: COL }],
    spacing: { before: 80, after: 80 },
    children: [new TextRun({ text: '\t', font: FONT, size: 20 }), new OMath({ children: EQ[num] }), new TextRun({ text: `\t(${num})`, font: FONT, size: 20 })],
  });
}

// ---------------------------------------------------------------- headings, captions
const h1 = (b) => new Paragraph({
  alignment: AlignmentType.CENTER, spacing: { before: 200, after: 100 }, keepNext: true,
  children: [T(`${b.num}. `, { sc: true }), T(b.text, { sc: true })],
});
const h2 = (b) => new Paragraph({
  spacing: { before: 120, after: 60 }, keepNext: true,
  children: [T(`${b.num}. `, { italics: true }), T(b.text, { italics: true })],
});

function figCaption(b) {
  return new Paragraph({
    alignment: AlignmentType.JUSTIFIED, spacing: { before: 60, after: 200 },
    children: [T(`Fig. ${b.num}. `, { size: 16 }), ...runs(b.caption, { size: 16 })],
  });
}

const IMG = {
  'figs/fig1_architecture.pdf': ['fig1_architecture.png', 2882, 1064],
  'figs/fig2_cost.pdf': ['fig2_cost.png', 1259, 790],
  'figs/fig3_hardware.pdf': ['fig3_hardware.png', 1396, 936],
  'figs/fig4_companion.pdf': ['fig4_companion.png', 1396, 1196],
  'figs/fig5_gate.pdf': ['fig5_gate.png', 2843, 700],
  'figs/fig_ui.png': ['fig_ui.png', 580, 570],
};
function figure(b) {
  const [file, w, h] = IMG[b.file];
  const width = Math.round((b.full ? PX_FULL : PX_COL) * (b.scale || 1));
  return [
    new Paragraph({
      alignment: AlignmentType.CENTER, spacing: { before: 120, after: 0 }, keepNext: true,
      children: [new ImageRun({ type: 'png', data: fs.readFileSync(path.join(figDir, file)), transformation: { width, height: Math.round(width * h / w) } })],
    }),
    figCaption(b),
  ];
}

// ---------------------------------------------------------------- tables
const WIDTHS = {
  I: [2440, 900, 800, 900], II: [1300, 3740], III: [1840, 1600, 1600], IV: [480, 2200, 2360],
  V: [1540, 1100, 1100, 1300], VI: [3150, 1650, 1650, 900, 650, 1150, 800], VII: [1520, 1400, 700, 700, 720],
  VIII: [2140, 970, 965, 965], IX: [2090, 600, 590, 590, 580, 590], X: [2000, 1020, 1000, 1020],
};
const LEFT_ALL = new Set(['II', 'IV']);
const NONE = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
const rule = (sz) => ({ style: BorderStyle.SINGLE, size: sz, color: '000000' });

function table(b) {
  const widths = WIDTHS[b.num];
  const total = widths.reduce((a, x) => a + x, 0);
  const nrows = b.rows.length;
  const skip = new Set(); // "row:col" cells covered by a row span above
  b.rows.forEach((row, ri) => { let col = 0; row.cells.forEach((c) => { if (c.vmerge) for (let k = 1; k < c.vmerge; k++) skip.add(`${ri + k}:${col}`); col += c.span || 1; }); });
  const rows = b.rows.map((row, ri) => {
    let col = 0;
    const below = row.rule_below || [];
    const cells = row.cells.map((c) => {
      const span = c.span || 1;
      if (skip.has(`${ri}:${col}`)) { col += span; return null; }
      const w = widths.slice(col, col + span).reduce((a, x) => a + x, 0);
      const startCol = col;
      col += span;
      let bottom = NONE;
      const lastRow = c.vmerge ? b.rows[ri + c.vmerge - 1] : row;
      const belowEff = c.vmerge ? (lastRow.rule_below || []) : below;
      for (const r of belowEff) {
        if (r === 'midrule') bottom = rule(4);
        if (r === 'bottomrule') bottom = rule(8);
        const m = /cmidrule\(lr\)\{(\d+)-(\d+)\}/.exec(r);
        if (m && startCol + 1 >= +m[1] && startCol + span <= +m[2]) bottom = rule(4);
      }
      const align = (startCol === 0 || LEFT_ALL.has(b.num)) && span === 1 ? AlignmentType.LEFT : AlignmentType.CENTER;
      return new TableCell({
        width: { size: w, type: WidthType.DXA }, columnSpan: span > 1 ? span : undefined, rowSpan: c.vmerge ? c.vmerge : undefined,
        margins: { top: 15, bottom: 15, left: 50, right: 50 }, verticalAlign: VerticalAlign.CENTER,
        borders: { top: ri === 0 ? rule(8) : NONE, bottom, left: NONE, right: NONE },
        children: [new Paragraph({ alignment: align, spacing: { before: 0, after: 0 }, keepNext: ri < nrows - 1, children: runs(c.runs, { size: 16, trimStart: true }) })],
      });
    });
    return new TableRow({ children: cells.filter(Boolean), cantSplit: true, tableHeader: ri === 0 });
  });
  const out = [
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 160, after: 0 }, keepNext: true, children: [T(`TABLE ${b.num}`, { size: 16 })] }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 0, after: 80 }, keepNext: true, children: runs(b.caption, { size: 16 }).map((r) => r) }),
    new Table({
      width: { size: total, type: WidthType.DXA }, columnWidths: widths, alignment: AlignmentType.CENTER, layout: TableLayoutType.FIXED,
      borders: { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE },
      rows,
    }),
  ];
  if (b.note && b.note.length) {
    out.push(new Paragraph({ alignment: AlignmentType.LEFT, spacing: { before: 40, after: 160 }, children: runs(b.note, { size: 14, trimStart: true }) }));
  } else {
    out.push(new Paragraph({ spacing: { before: 0, after: 100 }, children: [] }));
  }
  return out;
}
// table captions are set in small caps like IEEEtran
function capRuns(b) { return b.caption.map((r) => Object.assign({}, r, { sc: true })); }

// ---------------------------------------------------------------- algorithm 1
function algorithm(b) {
  const L = [
    [0, [['compute '], ['d', 'i'], ['t', 'sub'], ['; ('], ['ŷ', 'i'], [', '], ['v', 'i'], [') ← model('], ['d', 'i'], ['t', 'sub'], [', '], ['q', 'i'], ['t', 'sub'], ['); '], ['p', 'i'], [' ← Platt('], ['v', 'i'], [')']]],
    [0, [['if', 'b'], [' manual SOS '], ['or', 'b'], [' spoken “help” '], ['then', 'b']]],
    [1, [['return', 'b'], [' '], ['Emergency', 'sc'], ['        // never gated', 'ci']]],
    [0, [['end if', 'b']]],
    [0, [['if', 'b'], [' only FSR features deviate '], ['then', 'b']]],
    [1, [['cap '], ['ŷ', 'i'], [' at '], ['Elevated', 'sc']]],
    [0, [['end if', 'b']]],
    [0, [['if', 'b'], [' '], ['ŷ', 'i'], [' = '], ['Normal', 'sc'], [' '], ['or', 'b'], [' '], ['p', 'i'], [' < '], ['τ', 'i'], ['lo', 'sub'], [' '], ['then', 'b']]],
    [1, [['return', 'b'], [' '], ['Log', 'sc']]],
    [0, [['else if', 'b'], [' '], ['p', 'i'], [' ≥ '], ['τ', 'i'], ['hi', 'sub'], [' '], ['then', 'b']]],
    [1, [['return', 'b'], [' '], ['Direct', 'sc'], ['('], ['ŷ', 'i'], [')']]],
    [0, [['else', 'b']]],
    [1, [['r', 'i'], [' ← '], ['CheckIn', 'sc'], ['('], ['T', 'i'], [')'], ['        // rate-limited', 'ci']]],
    [1, [['if', 'b'], [' '], ['r', 'i'], [' = OK '], ['then', 'b']]],
    [2, [['log; re-measure; snooze; '], ['return', 'b'], [' '], ['Level 0', 'sc']]],
    [1, [['else', 'b']]],
    [2, [['return', 'b'], [' '], ['Escalate', 'sc'], ['('], ['ŷ', 'i'], [')'], ['        // “help” or timeout', 'ci']]],
    [1, [['end if', 'b']]],
    [0, [['end if', 'b']]],
  ];
  const mk = (seg) => seg.map(([t, s]) => new TextRun({ text: t, font: FONT, size: 18, bold: s === 'b', italics: s === 'i' || s === 'ci', smallCaps: s === 'sc', subScript: s === 'sub' }));
  const out = [];
  out.push(new Paragraph({
    spacing: { before: 160, after: 40 }, keepNext: true,
    border: { top: { style: BorderStyle.SINGLE, size: 8, color: '000000', space: 2 }, bottom: { style: BorderStyle.SINGLE, size: 4, color: '000000', space: 2 } },
    children: [T('Algorithm 1 ', { bold: true, size: 18 }), T('Confidence-Gated Routing for One Window', { size: 18 })],
  }));
  L.forEach(([lvl, seg], i) => {
    const last = i === L.length - 1;
    out.push(new Paragraph({
      spacing: { before: 0, after: last ? 160 : 0 }, keepNext: !last, keepLines: true,
      indent: { left: 360 + lvl * 260, hanging: 360 + lvl * 260 },
      border: last ? { bottom: { style: BorderStyle.SINGLE, size: 8, color: '000000', space: 2 } } : undefined,
      children: [new TextRun({ text: `${i + 1}:`, font: FONT, size: 15 }), new TextRun({ text: '\t', font: FONT, size: 18 }), ...mk(seg)],
      tabStops: [{ type: TabStopType.LEFT, position: 360 + lvl * 260 }],
    }));
  });
  return out;
}

// ---------------------------------------------------------------- document
const sections = [];
let cur = [];
const twoCol = (children) => ({ properties: { type: SectionType.CONTINUOUS, column: { count: 2, space: 360, equalWidth: true }, page: PAGE }, children });
const oneCol = (children, first) => ({ properties: { type: first ? undefined : SectionType.CONTINUOUS, column: { count: 1 }, page: PAGE }, children });
const PAGE = { size: { width: 12240, height: 15840 }, margin: { top: 1080, bottom: 1440, left: 900, right: 900 } };

// title block (one column)
const titleBlock = [
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 0, after: 200 }, children: [T('Harmony: A Confidence-Gated, Shared-Context Wearable for Personalized Safety Monitoring and Multilingual Voice-Based Wellness Support', { size: 48 })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 20 }, children: [T('Khyati R. Agarwal, Shiv N. Agrawal, Prashant K. Andhale, Praveen Pol, and Vikas Nandeshwar', { size: 22 })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 20 }, children: [T('Department of Instrumentation and Control Engineering, Vishwakarma Institute of Technology, Pune, India', { size: 20, italics: true })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: [T('{khyati.1251140229, agrawal.1251140108, prashant.1251140253}@vit.edu', { size: 20 })] }),
];
sections.push(oneCol(titleBlock, true));

const flush = () => { if (cur.length) { sections.push(twoCol(cur)); cur = []; } };
const pending = []; // full-width items are placed after the paragraph that follows them, like LaTeX top floats

for (const b of blocks) {
  switch (b.k) {
    case 'abstract':
      cur.push(new Paragraph({ alignment: AlignmentType.JUSTIFIED, spacing: { after: 100 }, children: [T('Abstract', { bold: true, italics: true, size: 18 }), T('—', { bold: true, size: 18 }), ...runs(b.runs, { size: 18, bold: true })] }));
      break;
    case 'keywords':
      cur.push(new Paragraph({ alignment: AlignmentType.JUSTIFIED, spacing: { after: 120 }, children: [T('Index Terms', { bold: true, italics: true, size: 18 }), T('—', { bold: true, size: 18 }), ...runs(b.runs, { size: 18, bold: true })] }));
      break;
    case 'h1': cur.push(h1(b)); break;
    case 'h2': cur.push(h2(b)); break;
    case 'p': {
      const prev = cur[cur.length - 1];
      cur.push(para(b.runs, {}));
      break;
    }
    case 'bullets':
      b.items.forEach((it) => cur.push(new Paragraph({ numbering: { reference: 'bul', level: 0 }, alignment: AlignmentType.JUSTIFIED, spacing: { after: 20 }, children: runs(it) })));
      break;
    case 'eq': b.nums.forEach((n) => cur.push(eqPara(n))); break;
    case 'fig':
      if (b.full) { flush(); sections.push(oneCol(figure(b))); } else cur.push(...figure(b));
      break;
    case 'table': {
      b.caption = capRuns(b);
      if (b.full) { flush(); sections.push(oneCol(table(b))); } else cur.push(...table(b));
      break;
    }
    case 'alg': cur.push(...algorithm(b)); break;
    case 'refs':
      cur.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 200, after: 100 }, keepNext: true, children: [T('References', { sc: true })] }));
      b.refs.forEach((r) => cur.push(new Paragraph({
        alignment: AlignmentType.LEFT, spacing: { after: 20 }, indent: { left: 400, hanging: 400 },
        tabStops: [{ type: TabStopType.LEFT, position: 400 }],
        children: [T(`[${r.n}]`, { size: 16 }), T('\t', { size: 16 }), ...runs(r.runs, { size: 16 })],
      })));
      break;
  }
}
flush();

const doc = new Document({
  creator: 'Harmony team', title: 'Harmony IEEE paper',
  styles: { default: { document: { run: { font: FONT, size: 20 } } } },
  numbering: { config: [{ reference: 'bul', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360, hanging: 200 } } } }] }] },
  sections,
});
Packer.toBuffer(doc).then((buf) => { fs.writeFileSync(outFile, buf); console.log('wrote', outFile); });
