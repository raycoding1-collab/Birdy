// Bundles src/ (with Three.js) into one self-contained index.html — no CDN, no external assets.
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';

const minify = !process.argv.includes('--dev');
// texture worker: bundled separately, embedded as a string, started from a blob: URL at runtime
const wres = await build({ entryPoints: ['src/texworker.js'], bundle: true, format: 'iife', target: 'es2020', minify, write: false, legalComments: 'none', logLevel: 'warning' });
const workerSrc = wres.outputFiles[0].text;
const res = await build({
  entryPoints: ['src/main.js'], bundle: true, format: 'iife', target: 'es2020', minify, write: false,
  legalComments: 'none', treeShaking: true, logLevel: 'warning',
  define: { __TEXWORKER__: JSON.stringify(workerSrc) },
});
let js = res.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = readFileSync('src/template.html', 'utf8');
const banner = '/* A Pelican Riding a Bicycle — bundled with Three.js r187 (MIT License, Copyright 2010-2025 three.js authors). */\n';
const parts = html.split('/*__BUNDLE__*/');
if (parts.length !== 2) throw new Error('template marker missing');
const out = parts[0] + banner + js + parts[1];
writeFileSync('index.html', out);
console.log(`index.html written: ${(out.length / 1024).toFixed(0)} KB (texture worker ${(workerSrc.length / 1024).toFixed(0)} KB)`);
