'use strict';
// Packs src/ into one index.html, so there is a single file to upload.
const fs = require('fs'); const crypto = require('crypto'); const path = require('path');
const src = (f) => fs.readFileSync(path.join(__dirname, 'src', f), 'utf8');
const lib = (f) => fs.readFileSync(require.resolve(f), 'utf8');
const nm = path.join(__dirname, 'node_modules');
const qr = lib('qrcode-generator');
const scripts = [fs.readFileSync(path.join(nm, 'mqtt/dist/mqtt.min.js'), 'utf8'), qr, src('net.js'), src('host.js'), src('join.js'), src('main.js')]
  .map((s) => s.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--'));
const hash = (s) => `'sha256-${crypto.createHash('sha256').update(s).digest('base64')}'`;
const font = fs.readFileSync(path.join(nm, '@fontsource-variable/rubik/files/rubik-latin-wght-normal.woff2')).toString('base64');
const icon = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='9' fill='%23e4e8f1'/%3E%3Ccircle cx='16' cy='16' r='10' fill='%23b9c1d4'/%3E%3Ccircle cx='16' cy='16' r='7' fill='%233346c4'/%3E%3C/svg%3E";
const local = process.argv.includes('--test') ? ' ws://localhost:*' : '';
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${scripts.map(hash).join(' ')}; style-src 'unsafe-inline'; font-src data:; img-src data:; connect-src wss:${local}; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#e4e8f1">
<title>Hands Up: live classroom quiz</title>
<link rel="icon" href="${icon}">
<style>
@font-face { font-family: 'Rubik Variable'; font-weight: 300 900; font-display: swap; src: url(data:font/woff2;base64,${font}) format('woff2'); }
${src('style.css')}</style>
</head>
<body>
<main id="app"></main>
${scripts.map((s) => `<script>${s}</script>`).join('\n')}
</body>
</html>
`;
const out = path.join(__dirname, process.argv.includes('--test') ? 'test/page.html' : 'index.html');
fs.writeFileSync(out, html);
console.log(`${path.relative(__dirname, out)}  ${(html.length / 1024).toFixed(0)} KB`);
