import * as esbuild from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const distDir = join(root, 'dist');
await mkdir(distDir, { recursive: true });

// 1. Bundle browser UI into a single self-contained HTML
const uiBuild = await esbuild.build({
  entryPoints: [join(root, 'ui', 'main.js')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2022',
  write: false,
});

const jsCode = uiBuild.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const cssCode = await readFile(join(root, 'ui', 'styles.css'), 'utf8');
const template = await readFile(join(root, 'ui', 'template.html'), 'utf8');

const html = template
  .replace('/*__INLINE_CSS__*/', () => cssCode)
  .replace('/*__INLINE_JS__*/', () => jsCode);

const outHtml = join(distDir, 'app.html');
await writeFile(outHtml, html, 'utf8');

// 2. Bundle MCP server into a single CJS file
const outServer = join(distDir, 'server.cjs');
await esbuild.build({
  entryPoints: [join(root, 'server.mjs')],
  bundle: true,
  minify: false,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  define: {
    'import.meta.url': '__import_meta_url',
  },
  banner: {
    js: "const __import_meta_url = require('node:url').pathToFileURL(__filename).href;",
  },
  outfile: outServer,
});

const serverBuf = await readFile(outServer);
console.log(`Built UI:     ${outHtml} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)`);
console.log(`Built server: ${outServer} (${(serverBuf.length / 1024).toFixed(1)} KB)`);
