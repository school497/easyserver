import { build } from 'esbuild';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { root } from '../env.mjs';

// Independent suites, so they run side by side; each one's output prints when it finishes.
const suites = ['selftest', 'packages', 'session'];
const run = promisify(execFile);
const results = await Promise.all([
  ...suites.map(async (name) => {
    const out = path.join(root, 'node_modules', '.cache', `${name}.cjs`);
    await build({ entryPoints: [path.join(root, `scripts/test/${name}.ts`)], bundle: true, platform: 'node', format: 'cjs', outfile: out, logLevel: 'error', external: ['ws'] });
    return exec(name, [out]);
  }),
  exec('plugin tool', [path.join(root, 'scripts/build-plugin-tool.mjs'), '--check']),
]);
if (results.includes(false)) process.exit(1);

async function exec(name, args) {
  const r = await run(process.execPath, args, { cwd: root, maxBuffer: 1e7 }).then((x) => ({ ...x, ok: true }), (e) => ({ stdout: e.stdout, stderr: e.stderr, ok: false }));
  console.log(`── ${name}${r.ok ? '' : ' FAILED'}\n${r.stdout}${r.stderr}`);
  // GitHub shows these on the run's page, so a failure can be read without opening the log.
  if (!r.ok && process.env.GITHUB_ACTIONS) console.log(`::error title=${name}::${`${r.stdout}${r.stderr}`.slice(-3000).replace(/%/g, '%25').replace(/\r?\n/g, '%0A')}`);
  return r.ok;
}
