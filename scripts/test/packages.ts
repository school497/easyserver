// Plugin packages: the zip reader, the checker's messages, installing/updating from a zip, and every
// example in APP_GUIDE.md, which is extracted and really run. Offline. Run: node scripts/test/run.mjs
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { zipSync } from 'fflate';
import { PackageError, checkPlugin, generateKeyPair, makePluginZip, readPluginZip, seal } from '../../packages/core/src';
import { PluginManager } from '../../packages/agent/src/plugins';

let n = 0;
const ok = (s: string) => console.log(`  ok ${++n}  ${s}`);
const enc = (s: string) => new TextEncoder().encode(s);
const freePort = () =>
  new Promise<number>((r) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => r(port));
    });
  });
const tool = (...args: string[]) =>
  new Promise<{ code: number; out: string }>((r) => execFile(process.execPath, ['tools/easyserver-plugin.mjs', ...args], { timeout: 90_000 }, (e: any, so, se) => r({ code: e ? (e.code ?? 1) : 0, out: so + se })));

const SVG = enc('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>');
const base = (patch: any = {}): any => ({
  schema: 1, id: 'dev.test.zip', name: 'Zip Test', version: '1.0.0', developer: 't', description: 'd', category: 'other', icon: 'icon.svg',
  platforms: ['darwin', 'linux', 'win32'], files: ['icon.svg', 'scripts/main.mjs', 'scripts/lib.mjs'],
  settings: [{ key: 'port', label: 'Port', type: 'port', default: 8420 }, { key: 'token', label: 'Token', type: 'password', default: '', required: true }],
  run: { command: '@node', args: ['{{pluginDir}}/scripts/main.mjs'] },
  health: { type: 'http', target: 'http://127.0.0.1:{{settings.port}}/' },
  ...patch,
});
const MAIN = "import http from 'node:http';\nimport { reply } from './lib.mjs';\nhttp.createServer((q, s) => s.end(reply)).listen(JSON.parse(process.env.ES_SETTINGS).port, '127.0.0.1');\n";
const files = (m: any, reply = 'one'): Record<string, Uint8Array> => ({
  'easyserver.plugin.json': enc(JSON.stringify(m)),
  'icon.svg': SVG,
  'scripts/main.mjs': enc(MAIN),
  'scripts/lib.mjs': enc(`export const reply = '${reply}';\n`),
});
const problems = (fn: () => unknown): string => {
  try {
    fn();
  } catch (e) {
    assert.ok(e instanceof PackageError, String(e));
    return e.problems.join('\n');
  }
  return '';
};

async function reader() {
  const f = files(base());
  assert.equal(readPluginZip(makePluginZip(f)).manifest.id, 'dev.test.zip');
  const nested = Object.fromEntries(Object.entries(f).map(([k, v]) => [`my-app/${k}`, v]));
  assert.deepEqual(Object.keys(readPluginZip(zipSync({ ...nested, '__MACOSX/my-app/._icon.svg': SVG, 'my-app/.DS_Store': SVG })).files).sort(), ['icon.svg', 'scripts/lib.mjs', 'scripts/main.mjs']);
  const windows = Object.fromEntries(Object.entries(f).map(([k, v]) => [k.replace(/\//g, '\\'), v]));
  assert.equal(readPluginZip(zipSync(windows)).manifest.id, 'dev.test.zip');
  assert.equal(readPluginZip(zipSync({ ...f, 'easyserver.plugin.json': enc('\uFEFF' + JSON.stringify(base())) })).manifest.id, 'dev.test.zip');
  ok('reads zips with the manifest at the top or in one folder, backslash paths, junk files and a BOM');

  assert.match(problems(() => readPluginZip(enc('hello'))), /isn't a zip/);
  assert.match(problems(() => readPluginZip(makePluginZip(f).slice(0, 200))), /damaged/);
  assert.match(problems(() => readPluginZip(zipSync({ 'icon.svg': SVG }))), /easyserver\.plugin\.json is missing/);
  assert.match(problems(() => readPluginZip(zipSync({ ...f, '../evil.sh': SVG }))), /unsafe path/);
  assert.match(problems(() => readPluginZip(zipSync({ ...Object.fromEntries(Object.entries(f).flatMap(([k, v]) => [[`a/${k}`, v], [`b/${k}`, v]])) }))), /more than one app/);
  assert.match(problems(() => readPluginZip(zipSync({ ...f, 'big.bin': new Uint8Array(26 * 1024 * 1024) }))), /larger than 25 MB/);
  assert.match(problems(() => readPluginZip(zipSync({ ...f, 'easyserver.plugin.json': enc('{"a": 1,}') }))), /isn't valid JSON/);
  ok('refuses non-zips, damaged zips, missing manifests, path traversal, two apps, huge files and bad JSON');
}

function checker() {
  const all = files(base());
  const errs = (patch: any, extra: Record<string, Uint8Array> = {}) => checkPlugin(base(patch), { ...all, ...extra }).errors.join('\n');
  assert.equal(errs({}), '');
  const cases: [string, any, RegExp, Record<string, Uint8Array>?][] = [
    ['wrong type', { run: { command: '@node', args: [8080] } }, /run\.args\[0\] must be a string, not a number/],
    ['numeric env', { run: { ...base().run, env: { PORT: 1 } } }, /run\.env\.PORT must be a string/],
    ['missing key', { developer: undefined }, /developer is missing/],
    ['bad enum', { category: 'tools' }, /category must be one of/],
    ['unlisted import', { files: ['icon.svg', 'scripts/main.mjs'] }, /imports "\.\/lib\.mjs", but scripts\/lib\.mjs isn't listed/],
    ['missing file', { files: [...base().files, 'a.txt'] }, /"files" lists a\.txt/],
    ['npm import', {}, /imports "express"/, { 'scripts/lib.mjs': enc("import express from 'express';\nexport const reply = 1;") }],
    ['script not shipped', { run: { command: '@node', args: ['{{pluginDir}}/x.mjs'] } }, /runs x\.mjs, but it isn't listed/],
    ['command line', { run: { command: 'python -m http.server' } }, /must be one program/],
    ['unknown setting', { health: { type: 'http', target: 'http://127.0.0.1:{{settings.prt}}/' } }, /\{\{settings\.prt\}\} has no matching entry/],
    ['unknown variable', { run: { ...base().run, cwd: '{{dataDir}}/{{foo}}' } }, /\{\{foo\}\} isn't a known variable/],
    ['else', { run: { command: '@node', args: ['{{pluginDir}}/scripts/main.mjs', '{{#if isWin}}a{{else}}b{{/if}}'] } }, /else.*isn't supported/],
    ['unclosed', { run: { command: '@node', args: ['{{pluginDir}}/scripts/main.mjs', '{{#if isWin}}a'] } }, /never closed/],
    ['bad filter', { run: { command: '@node', args: ['{{pluginDir}}/scripts/main.mjs', '{{settings.port|upper}}'] } }, /filter "\|upper" doesn't exist/],
    ['link scope', { links: [{ label: 'Open', url: 'http://{{env.HOST}}/' }] }, /isn't available here/],
    ['default type', { settings: [{ key: 'port', label: 'Port', type: 'port', default: '80' }] }, /default must be a number/],
    ['default choice', { settings: [...base().settings, { key: 'm', label: 'M', type: 'select', default: 'x', options: [{ label: 'A', value: 'a' }] }] }, /default isn't valid/],
    ['candidates', { requires: [{ id: 'py', label: 'Py', candidates: { linux: [{ path: '/usr/bin/python3' }] } }] }, /candidates\.darwin is missing/],
    ['bin undefined', { actions: [{ id: 'v', label: 'V', command: '{{bin.py}}' }] }, /\{\{bin\.py\}\} has no matching entry/],
    ['duplicate id', { actions: [{ id: 'v', label: 'V', command: '@node', args: ['{{pluginDir}}/scripts/main.mjs'] }, { id: 'v', label: 'W', command: '@node', args: ['{{pluginDir}}/scripts/main.mjs'] }] }, /two entries with the id "v"/],
    ['tcp target', { health: { type: 'tcp', target: 'http://127.0.0.1:1/' } }, /must look like 127\.0\.0\.1/],
    ['template text', { files: [...base().files, 't.conf'], templates: [{ src: 't.conf', dest: 't.conf' }] }, /t\.conf: \{\{settings\.nope\}\}/, { 't.conf': enc('a={{settings.nope}}') }],
  ];
  for (const [name, patch, re, extra] of cases) assert.match(errs(patch, extra), re, name);
  assert.match(checkPlugin(base({ colour: 'red' }), all).warnings.join(), /colour isn't a known key/);
  // Values that used to crash the validator must be reported, not thrown.
  for (const bad of [null, [], 'x', { ...base(), settings: 5 }, { ...base(), files: 'a' }, { ...base(), requires: [null] }]) assert.ok(checkPlugin(bad, all).errors.length);
  ok(`explains ${cases.length} common mistakes and never crashes on malformed input`);
}

async function agent() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'es-zip-'));
  const kp = await generateKeyPair();
  const staged = new Map<string, Uint8Array>();
  const pm = new PluginManager({
    home,
    log: () => {},
    onChange: () => {},
    isApprovedSource: async () => false,
    takeTransfer: async (k) => {
      const v = staged.get(k)!;
      staged.delete(k);
      return v;
    },
    putTransfer: async () => '',
    serverId: () => 'srv-1',
    privateKey: () => kp.privateJwk,
  });
  const send = async (zip: Uint8Array, object = 'srv-1/a') => {
    const s = await seal(kp.publicJwk, 'srv-1', 'app.zip', zip);
    staged.set(object, s.ciphertext);
    return pm.receiveZip({ path: 'app.zip', object, size: zip.length, epk: s.epk, iv: s.iv, salt: s.salt, sha256: s.sha256 });
  };
  const id = 'dev.test.zip';
  const port = await freePort();
  const m = base();
  m.settings[0].default = port;
  const get = async () => (await fetch(`http://127.0.0.1:${port}/`)).text();

  const st = await send(makePluginZip(files(m)));
  assert.equal(st.id, id);
  assert.equal(st.status, 'stopped');
  assert.equal(st.record.sourceUrl, '');
  assert.ok(pm.iconData(id)?.startsWith('data:image/svg+xml;base64,'));
  await pm.start(id);
  assert.equal(await get(), 'one');
  ok('installs an encrypted zip and runs it');

  fs.writeFileSync(path.join(pm.dirs(id).data, 'keep.txt'), 'mine');
  const v2 = { ...m, version: '1.1.0', settings: [{ ...m.settings[0], default: port + 1 }, m.settings[1], { key: 'mode', label: 'Mode', type: 'string', default: 'x' }] };
  await send(makePluginZip(files(v2, 'two')));
  assert.equal(pm.get(id).status, 'running');
  assert.equal(await get(), 'two');
  assert.equal(pm.get(id).record.settings.mode, 'x');
  assert.equal(fs.readFileSync(path.join(pm.dirs(id).data, 'keep.txt'), 'utf8'), 'mine');
  ok('updating keeps data and settings (even with a required one still empty) and starts it again');

  // The app saved things beside its code: edited and new config files move over, code never does.
  const pkgDir = pm.dirs(id).pkg;
  const at = (f: string) => path.join(pkgDir, f);
  const read = (f: string) => fs.readFileSync(at(f), 'utf8');
  const shipConf = (m: any, reply: string, extra: Record<string, Uint8Array>) => makePluginZip({ ...files({ ...m, files: [...m.files, ...Object.keys(extra)] }, reply), ...extra });
  await send(shipConf(v2, 'two', { 'edited.yaml': enc('v2'), 'same.yaml': enc('v2') }));
  fs.writeFileSync(at('edited.yaml'), 'mine');
  fs.mkdirSync(at('state'));
  fs.writeFileSync(at('state/app.db'), 'rows');
  fs.writeFileSync(at('scripts/stale.mjs'), 'old code');
  fs.appendFileSync(at('scripts/lib.mjs'), '// edited code');
  await pm.updateSettings(id, { token: 'secret', mode: 'fast' });
  const v3 = { ...v2, version: '1.2.0' };
  for (const reply of ['three', 'four']) {
    // Twice: files kept by one update must survive the next one too.
    await send(shipConf(v3, reply, { 'edited.yaml': enc('v3'), 'same.yaml': enc('v3') }));
    assert.equal(await get(), reply);
    assert.deepEqual([read('edited.yaml'), read('same.yaml'), read('state/app.db')], ['mine', 'v3', 'rows']);
    assert.ok(!fs.existsSync(at('scripts/stale.mjs')) && !read('scripts/lib.mjs').includes('edited'));
    assert.deepEqual(pm.get(id).record.settings, { port, token: 'secret', mode: 'fast' });
  }
  assert.deepEqual(fs.readdirSync(pm.dirs(id).root).sort(), ['data', 'logs', 'package', 'runtime']);
  assert.equal(pm.list().length, 1);
  ok('a new zip replaces the code and keeps settings, edited config files and databases, update after update');

  // A program the app downloads for itself: installed again only when the way to install it changed.
  const withTool = (v: string, tool: string, patch: any = {}) => {
    const steps = [{ command: '@node', args: ['{{pluginDir}}/scripts/get.mjs'] }];
    const c = [{ path: '{{dataDir}}/bin/tool.txt' }];
    const get = tool === 'fail' ? 'process.exit(1);' : `import fs from 'node:fs';\nconst d = process.env.ES_DATA_DIR + '/bin';\nfs.mkdirSync(d, { recursive: true });\nfs.appendFileSync(d + '/tool.txt', '${tool} ');\n`;
    const man = { ...v3, version: v, files: [...v3.files, 'scripts/get.mjs'], requires: [{ id: 'tool', label: 'Tool', candidates: { darwin: c, linux: c, win32: c }, install: { darwin: steps, linux: steps, win32: steps }, ...patch }] };
    return makePluginZip({ ...files(man, v), 'scripts/get.mjs': enc(get) });
  };
  const toolRuns = () => fs.readFileSync(path.join(pm.dirs(id).data, 'bin/tool.txt'), 'utf8').trim();
  await send(withTool('2.0.0', 'a'));
  await send(withTool('2.0.1', 'a'));
  assert.equal(toolRuns(), 'a');
  await send(withTool('2.1.0', 'b'));
  assert.equal(toolRuns(), 'a b');
  await send(withTool('2.1.1', 'b', { refresh: true }));
  assert.equal(toolRuns(), 'a b b');
  ok('a program the app keeps for itself is installed again when its install script changed, or with "refresh"');

  await assert.rejects(send(withTool('3.0.0', 'fail')), /version 2\.1\.1 is still installed.*Tool couldn't be updated/s);
  for (let i = 0; i < 100 && pm.get(id).status !== 'running'; i++) await new Promise((r) => setTimeout(r, 100));
  assert.equal(pm.get(id).status, 'running');
  assert.equal(pm.get(id).record.manifest.version, '2.1.1');
  assert.equal(await get(), '2.1.1');
  assert.deepEqual([read('edited.yaml'), pm.get(id).record.settings.token], ['mine', 'secret']);
  ok('a failed update puts the old version back and starts it again');

  // Power lost between moving the old version away and finishing the new one.
  await pm.stop(id);
  fs.renameSync(pkgDir, pkgDir + '.old');
  fs.mkdirSync(pkgDir);
  const again = new PluginManager((pm as any).host);
  assert.equal(JSON.parse(read('easyserver.plugin.json')).version, '2.1.1');
  assert.ok(!fs.existsSync(pkgDir + '.old') && again.get(id));
  await send(makePluginZip(files(v2, 'two')));
  await pm.start(id);
  ok('an update cut off halfway is undone at the next launch');

  await assert.rejects(send(zipSync({ 'easyserver.plugin.json': enc('{}') })), /problems/);
  await assert.rejects(send(makePluginZip(files(m)), 'other-server/a'), /another server/);
  assert.equal(await get(), 'two');
  ok('a broken zip or a transfer for another server changes nothing');
  const other = (['darwin', 'linux', 'win32'] as const).filter((p) => p !== process.platform);
  await assert.rejects(pm.installZip(makePluginZip(files({ ...m, id: 'dev.test.other', platforms: other }))), /doesn't support/);
  await assert.rejects(pm.install('https://github.com/x/y'), /not listed in the plugin store/);
  ok('refuses other platforms; links outside the store are still refused');
  await pm.uninstall(id);
  fs.rmSync(home, { recursive: true, force: true });
}

async function guide() {
  const text = fs.readFileSync('APP_GUIDE.md', 'utf8').replace(/\r\n/g, '\n');
  // Every JSON block must parse; fragments that start with a key are wrapped first.
  let blocks = 0;
  for (const [, body] of text.matchAll(/```json\n([\s\S]*?)```/g)) {
    blocks++;
    assert.doesNotThrow(() => JSON.parse(/^\s*"/.test(body) ? `{${body}}` : body), `JSON block: ${body.slice(0, 80)}`);
  }
  for (const [, anchor] of text.matchAll(/\]\(#([^)]+)\)/g)) {
    const heads = [...text.matchAll(/^#+ (.+)$/gm)].map((h) => h[1].toLowerCase().replace(/[^\w\- ]/g, '').replace(/ /g, '-'));
    assert.ok(heads.includes(anchor), `broken link #${anchor}`);
  }
  const every = JSON.parse(text.split('### Example with every type')[1].match(/```json\n([\s\S]*?)```/)![1]);
  const all = files(base());
  assert.deepEqual(checkPlugin(base({ settings: every, health: undefined }), all).errors, []);
  assert.equal(new Set(every.map((s: any) => s.type)).size, 15);
  ok(`guide: ${blocks} JSON blocks parse, links work, and the all-types example passes the checker`);

  // Recipe scripts are complete files: they must parse and only use what the runtime has.
  const recipes = text.split('## 14. Recipes')[1].split('## 15.')[0];
  const js = [...recipes.matchAll(/```js\n([\s\S]*?)```/g)].map((m) => m[1]);
  js.forEach((src, i) => assert.deepEqual(checkPlugin(base({ settings: every, health: undefined }), { ...all, 'scripts/lib.mjs': enc(`${src}\nexport const reply = ${i};`) }).errors, []));
  const conf = recipes.match(/`templates\/app\.conf`:\n\n```\n([\s\S]*?)```/)![1];
  assert.deepEqual(checkPlugin(base({ settings: every, health: undefined, files: [...base().files, 'c'], templates: [{ src: 'c', dest: 'c' }] }), { ...all, c: enc(conf) }).errors, []);
  const syntax = fs.mkdtempSync(path.join(os.tmpdir(), 'es-js-'));
  await Promise.all(
    js.map((src, i) => {
      const file = path.join(syntax, `${i}.mjs`);
      fs.writeFileSync(file, src);
      return new Promise<void>((res, rej) => execFile(process.execPath, ['--check', file], (e) => (e ? rej(e) : res())));
    }),
  );
  fs.rmSync(syntax, { recursive: true, force: true });
  ok(`guide: ${js.length} recipe scripts and the config template are valid`);

  const examples = [...text.matchAll(/<!-- example:([\w-]+) -->([\s\S]*?)<!-- \/example -->/g)];
  assert.equal(examples.length, 2);
  await Promise.all(
    examples.map(async ([, name, body]) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), `es-guide-${name}-`));
      for (const [, file, src] of body.matchAll(/### FILE: (\S+)\n```\w*\n([\s\S]*?)```/g)) {
        fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
        fs.writeFileSync(path.join(dir, file), src);
      }
      const check = await tool('check', dir);
      assert.equal(check.code, 0, check.out);
      assert.doesNotMatch(check.out, /warning/, check.out);
      const zip = path.join(dir, 'app.zip');
      assert.equal((await tool('pack', dir, zip)).code, 0);
      const run = await tool('test', zip, '--actions', '--seconds', '1', '--set', `port=${await freePort()}`);
      if (/Python 3 was not found/.test(run.out)) console.log(`  --     guide example "${name}" not run: no Python here`);
      else {
        assert.equal(run.code, 0, run.out);
        assert.match(run.out, /PASS/);
        ok(`guide example "${name}" checks clean, packs, installs, runs, restarts and stops`);
      }
      fs.rmSync(dir, { recursive: true, force: true });
    }),
  );
  const bad = await tool('check', 'scripts');
  assert.equal(bad.code, 1);
  assert.match(bad.out, /error {2}/);
  ok('tool exits 1 and lists errors for a folder that is not an app');
}

async function main() {
  await reader();
  checker();
  await Promise.all([agent(), guide()]);
  console.log(`\n${n} package checks passed`);
  process.exit(0);
}
main().catch((e) => {
  console.error('FAILED:', e);
  process.exit(1);
});
