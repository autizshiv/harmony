#!/usr/bin/env node
// Builds www/ for the phone app: the dashboard from ../Harmony_Dashboard as it is, plus the phone bridge.
// Run again after any change to the dashboard (npm run sync does it for you).
'use strict';
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), dash = path.join(root, '..', 'Harmony_Dashboard'), out = path.join(root, 'www');

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
for (const d of ['css', 'js']) fs.cpSync(path.join(dash, d), path.join(out, d), { recursive: true });

let html = fs.readFileSync(path.join(dash, 'index.html'), 'utf8');
const patch = (from, to) => { if (!html.includes(from)) throw new Error('index.html changed, cannot find: ' + from); html = html.replace(from, to); };
patch('<meta name="viewport" content="width=device-width, initial-scale=1">',
  '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">');
patch('<link rel="stylesheet" href="css/style.css">', '<link rel="stylesheet" href="css/style.css">\n<link rel="stylesheet" href="css/phone.css">');
patch('<script src="js/sources.js"></script>', '<script src="js/phone.js"></script>\n<script src="js/sources.js"></script>');
fs.writeFileSync(path.join(out, 'index.html'), html);
fs.copyFileSync(path.join(root, 'src', 'phone.css'), path.join(out, 'css', 'phone.css'));

require('esbuild').buildSync({
  entryPoints: [path.join(root, 'src', 'phone.js')], outfile: path.join(out, 'js', 'phone.js'),
  bundle: true, format: 'iife', target: ['safari16', 'chrome110'], minify: false, legalComments: 'none', logLevel: 'warning'
});
console.log('www/ built from Harmony_Dashboard (' + fs.readdirSync(path.join(out, 'js')).length + ' scripts)');
