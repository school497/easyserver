// Bundles scripts/plugin-tool.ts into one dependency-free file people (and AI agents) can download.
// `--check` fails when the committed copy is out of date.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { root } from './env.mjs';

const file = path.join(root, 'tools', 'easyserver-plugin.mjs');
const { outputFiles } = await build({
  absWorkingDir: root,
  entryPoints: ['scripts/plugin-tool.ts'],
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  charset: 'utf8',
  logLevel: 'error',
  legalComments: 'none',
  define: { __APP_VERSION__: '"tool"' },
  banner: { js: '#!/usr/bin/env node\n// Generated from scripts/plugin-tool.ts by `npm run build:plugin-tool`. Do not edit.' },
});
const code = outputFiles[0].text;
if (process.argv.includes('--check')) {
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') : '';
  if (current !== code) {
    console.error('tools/easyserver-plugin.mjs is out of date. Run: npm run build:plugin-tool');
    process.exit(1);
  }
  console.log('tools/easyserver-plugin.mjs is up to date');
} else {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, code);
  console.log(`Wrote ${path.relative(root, file)} (${(code.length / 1024).toFixed(0)} KB)`);
}
