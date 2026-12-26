// easyserver-plugin: checks, packs and test-runs an EasyServer app outside EasyServer, using the same
// code the client and server use. Bundled into tools/easyserver-plugin.mjs (npm run build:plugin-tool).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MAX_PLUGIN_FILE, PLUGIN_MANIFEST_FILE, PackageError, makePluginZip, pluginFolders, readPluginFiles, readPluginZip, type Platform, type PluginPackage } from '../packages/core/src';
import { PluginManager } from '../packages/agent/src/plugins';
import { errMsg, tailFile } from '../packages/agent/src/util';

const HELP = `Checks, packs and tests EasyServer apps. Needs Node 20 or newer; nothing to install.

  node easyserver-plugin.mjs check <folder|app.zip>
      Lists every problem. Exit code 0 means EasyServer will accept it.

  node easyserver-plugin.mjs pack <folder> [output.zip]
      Checks the folder and writes <id>-<version>.zip, ready for "Install from Zip…".

  node easyserver-plugin.mjs test <folder|app.zip> [options]
      Really installs, starts, health-checks, restarts, stops and removes the app in a temporary
      folder, exactly as a server would, and prints its output if anything fails.
        --install         run the app's "requires" install steps if a program is missing
                          (this can install software on this computer)
        --actions         also run every action that isn't destructive
        --set key=value   change a setting first (repeatable; lists as JSON)
        --seconds N       how long it must keep running (default 5)
`;

const out = (s = '') => console.log(s);
class Failed extends Error {}

function readFolder(dir: string): Record<string, Uint8Array> {
  const all: Record<string, Uint8Array> = {};
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === '.git' || e.name === '.DS_Store' || e.name.endsWith('.zip')) continue;
      const full = path.join(d, e.name);
      const rel = path.relative(dir, full).replace(/\\/g, '/');
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) {
        if (fs.statSync(full).size > MAX_PLUGIN_FILE) throw new PackageError([`${rel} is larger than 25 MB. Download big files with an install step instead of shipping them.`]);
        all[rel] = new Uint8Array(fs.readFileSync(full));
      }
    }
  };
  walk(dir);
  if (!all[PLUGIN_MANIFEST_FILE]) throw new PackageError([`${PLUGIN_MANIFEST_FILE} isn't in ${dir}.`]);
  return all;
}

function load(target: string | undefined): { pkg: PluginPackage; zip: Uint8Array } {
  if (!target) throw new Failed(HELP);
  if (!fs.existsSync(target)) throw new Failed(`${target} doesn't exist.`);
  if (fs.statSync(target).isDirectory()) {
    const all = readFolder(path.resolve(target));
    return { pkg: readPluginFiles(all), zip: makePluginZip(all) };
  }
  const zip = new Uint8Array(fs.readFileSync(target));
  return { pkg: readPluginZip(zip), zip };
}

function report(pkg: PluginPackage) {
  const m = pkg.manifest;
  out(`OK  ${m.name} ${m.version} (${m.id}) · ${m.files.length} files · ${m.platforms.join(', ')}`);
  for (const w of pkg.warnings) out(`warning  ${w}`);
}

async function test(target: string | undefined, args: string[]) {
  const { pkg, zip } = load(target);
  report(pkg);
  const m = pkg.manifest;
  const seconds = Number(args[args.indexOf('--seconds') + 1]) || 5;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'easyserver-test-'));
  const pm = new PluginManager({
    home,
    log: () => {},
    onChange: () => {},
    isApprovedSource: async () => false,
    takeTransfer: async () => new Uint8Array(),
    putTransfer: async () => '',
    serverId: () => 'test',
    privateKey: () => ({}),
    installRequirements: args.includes('--install'),
  });
  const id = m.id;
  const step = (s: string) => out(`ok  ${s}`);
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const running = async (when: string) => {
    let s = pm.get(id);
    // A server only shows a note while an app is slow to start, so give it time here as well.
    for (let i = 0; i < 60 && s.status === 'running' && s.detail; i++) {
      if (await healthy(pm, id)) return out(`warning  ${when}: took more than 15 seconds to answer its health check`);
      await wait(500);
      s = pm.get(id);
    }
    if (s.status !== 'running') throw new Failed(`${when}: ${s.status}. ${s.detail ?? ''}`);
    if (s.detail) throw new Failed(`${when}: ${s.detail} (health: ${m.health?.type} ${m.health?.target})`);
  };
  try {
    await pm.installZip(zip).catch((e) => {
      throw new Failed(`Install failed: ${errMsg(e)}${args.includes('--install') ? '' : '\nIf a program is missing, --install runs the app’s own install steps.'}`);
    });
    step('installs');
    const settings: Record<string, any> = {};
    args.forEach((a, i) => {
      if (a !== '--set') return;
      const [k, ...v] = (args[i + 1] ?? '').split('=');
      if (!m.settings?.some((s) => s.key === k)) throw new Failed(`--set: there's no setting called "${k}"`);
      const raw = v.join('=');
      settings[k] = raw.startsWith('[') ? JSON.parse(raw) : raw;
    });
    if (Object.keys(settings).length) await pm.updateSettings(id, settings);
    await pm.start(id);
    await running('After starting');
    step(m.health ? `starts and answers its ${m.health.type} health check` : 'starts (add "health" so EasyServer can tell when it is ready)');
    await wait(seconds * 1000);
    await running(`After ${seconds} seconds`);
    step(`still running after ${seconds} s`);
    for (const f of pluginFolders(m)) await pm.listFiles(id, f.id);
    step(`folders open: ${pluginFolders(m).map((f) => f.label).join(', ')}`);
    for (const l of m.logs ?? []) await pm.logs(id, l.id);
    for (const a of m.actions ?? []) {
      const why = !args.includes('--actions') ? 'use --actions to run it' : a.destructive ? 'destructive' : a.platforms && !a.platforms.includes(process.platform as Platform) ? 'not for this OS' : '';
      if (why) {
        out(`--  action "${a.label}" skipped (${why})`);
        continue;
      }
      const r = await pm.runAction(id, a.id);
      if (r.code !== 0) throw new Failed(`Action "${a.label}" exited with code ${r.code}:\n${r.output}`);
      step(`action "${a.label}"`);
    }
    await pm.restart(id);
    await running('After restarting');
    step('restarts');
    await pm.stop(id);
    if (m.health && (await healthy(pm, id))) throw new Failed('Stopping left something running: the health check still answers. Forward SIGTERM to child processes, or add run.stop.');
    step('stops cleanly');
    await pm.uninstall(id);
    out(`\nPASS  ${m.name} works on ${process.platform}.`);
  } catch (e) {
    for (const log of ['install.log', 'process.log', 'actions.log']) {
      const lines = tailFile(path.join(home, 'plugins', id, 'logs', log), 30);
      if (lines.length) out(`\n── ${log}\n${lines.join('\n')}`);
    }
    throw e;
  } finally {
    await pm.stopAll();
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

const healthy = (pm: PluginManager, id: string): Promise<boolean> => (pm as any).probe(id);

async function main() {
  const [cmd, target, ...rest] = process.argv.slice(2);
  switch (cmd) {
    case 'check':
      return report(load(target).pkg);
    case 'pack': {
      const { pkg, zip } = load(target);
      report(pkg);
      const file = rest[0] ?? `${pkg.manifest.id}-${pkg.manifest.version}.zip`;
      fs.writeFileSync(file, zip);
      return out(`Wrote ${file} (${(zip.length / 1024).toFixed(0)} KB). Install it in EasyServer with Plugins › Install from Zip…`);
    }
    case 'test':
      return test(target, rest);
    default:
      out(HELP);
      if (cmd && cmd !== 'help' && cmd !== '--help') process.exitCode = 1;
  }
}

main().then(
  () => process.exit(process.exitCode ?? 0),
  (e) => {
    if (e instanceof PackageError) {
      console.error(`${e.problems.length} problem${e.problems.length === 1 ? '' : 's'}:`);
      for (const p of e.problems) console.error(`error  ${p}`);
    } else console.error(`FAIL  ${errMsg(e)}`);
    process.exit(1);
  },
);
