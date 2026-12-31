'use strict';

const path = require('node:path');
const fs = require('node:fs');
const esbuild = require('esbuild');
const root = path.resolve(__dirname, '..');
const options = {
  absWorkingDir: root,
  entryPoints: ['app/platform-entry.jsx'],
  outfile: 'public/assets/build/dashboard-react.js',
  bundle: true,
  minify: true,
  charset: 'utf8',
  sourcemap: false,
  platform: 'browser',
  format: 'iife',
  target: ['es2020'],
  jsx: 'automatic',
  // Never expose process.env or any deployment secret in browser assets.
  define: { 'process.env.NODE_ENV': '"production"' },
  legalComments: 'eof',
  logLevel: 'info'
};

async function run() {
  // PDF.js is a separate lazy import. Keep workers and fonts on our own origin.
  const pdf = path.dirname(require.resolve('pdfjs-dist/package.json'));
  const viewer = path.join(root, 'public/assets/build/pdf');
  fs.mkdirSync(viewer, { recursive:true });
  for (const file of ['pdf.min.mjs','pdf.worker.min.mjs','pdf.renderer.min.mjs']) {
    fs.copyFileSync(path.join(pdf,'legacy/build',file),path.join(viewer,file));
  }
  for(const entry of ['LICENSE','standard_fonts','cmaps','wasm','iccs']) {
    fs.cpSync(path.join(pdf,entry),path.join(viewer,entry),{recursive:true});
  }
  // Only the fallback encoder and its notices are published. Studio loads
  // them on demand when the browser's canvas cannot export WebP.
  const webp = path.dirname(require.resolve('@jsquash/webp/package.json'));
  const output = path.join(root, 'public/assets/build/webp');
  fs.mkdirSync(output, { recursive: true });
  for (const file of ['meta.js', 'codec/enc/webp_enc.js', 'codec/enc/webp_enc.wasm', 'LICENSE', 'codec/LICENSE.codec.md']) {
    fs.copyFileSync(path.join(webp, file), path.join(output, path.basename(file)));
  }
  if (process.argv.includes('--watch')) {
    const context = await esbuild.context(options);
    await context.watch();
  } else await esbuild.build(options);
}
if (require.main === module) run().catch(() => { process.exitCode = 1; });
module.exports = { options };
