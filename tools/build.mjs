// Builds a single self-contained HTML file: dist/fish-merge.html
// Usage: npm install && npm run build
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = await build({ entryPoints: [path.join(root, 'js/main.js')], bundle: true, minify: true, format: 'iife', write: false, target: ['safari14', 'chrome90'] });
const js = out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const css = fs.readFileSync(path.join(root, 'css/style.css'), 'utf8');
const icon = `data:image/svg+xml;base64,${fs.readFileSync(path.join(root, 'icon.svg')).toString('base64')}`;
let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
html = html
  .replace(/<link rel="manifest"[^>]*>\n?/, '')
  .replace(/href="icon.svg"/g, `href="${icon}"`)
  .replace('<link rel="stylesheet" href="css/style.css">', `<style>${css}</style>`)
  .replace('<script type="module" src="js/main.js"></script>', `<script>${js}</script>`);
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist/fish-merge.html'), html);
console.log(`dist/fish-merge.html ${(html.length / 1024).toFixed(0)} KB`);
