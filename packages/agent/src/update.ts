import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { PluginManifest, Platform } from '@easyserver/core';
import { ensureDir, readJson } from './util';

/**
 * Helpers for replacing an installed plugin's files with a newer version.
 *
 * Apps are told to keep everything in their data folder, which updates never touch. Some still write a
 * config file or a database next to their code, so those are carried over to the new version.
 */

/** Lives inside the package folder, so it always describes the version it sits next to. */
const SHIPPED = '.easyserver-files.json';
const MANIFEST = 'easyserver.plugin.json';

/** Settings and data. Code and programs are left out, so an update never brings back old ones. */
const KEEP = /(^|\/)\.env(\.[^/]*)?$|\.(json|ya?ml|toml|ini|cfg|conf|config|env|properties|xml|plist|txt|csv|pem|key|crt|(db|sqlite3?)(-wal|-shm|-journal)?)$/i;
const NEVER_KEEP = /(^|\/)(package(-lock)?\.json|requirements\.txt|easyserver\.plugin\.json|\.easyserver-files\.json)$/i;
const SKIP_DIRS = /^(node_modules|\.?venv|__pycache__|\.git)$/i;

const sha256 = (file: string) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

/** Remembers what a version shipped, so the next update can tell which files were edited since. */
export function recordShipped(pkg: string, files: string[]) {
  fs.writeFileSync(path.join(pkg, SHIPPED), JSON.stringify(Object.fromEntries(files.map((f) => [f, sha256(path.join(pkg, f))]))));
}

/** Copies config and data files that were created or edited in `oldPkg` into `newPkg`. Returns their paths. */
export function carryFiles(oldPkg: string, newPkg: string, oldFiles: string[]): string[] {
  if (!fs.existsSync(oldPkg)) return [];
  const shipped = readJson<Record<string, string> | null>(path.join(oldPkg, SHIPPED), null);
  // Versions installed before EasyServer 1.2.3 have no record: the manifest was written last, so a
  // file changed noticeably later was edited.
  const manifest = path.join(oldPkg, MANIFEST);
  const installedAt = fs.existsSync(manifest) ? fs.statSync(manifest).mtimeMs : 0;
  const untouched = (rel: string, full: string) => {
    if (!oldFiles.includes(rel)) return false;
    return shipped?.[rel] ? shipped[rel] === sha256(full) : fs.statSync(full).mtimeMs <= installedAt + 2000;
  };

  const kept: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(path.join(oldPkg, dir), { withFileTypes: true })) {
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!SKIP_DIRS.test(e.name)) walk(rel);
        continue;
      }
      const full = path.join(oldPkg, rel);
      if (!e.isFile() || !KEEP.test(rel) || NEVER_KEEP.test(rel) || untouched(rel, full)) continue;
      const dest = path.join(newPkg, rel);
      ensureDir(path.dirname(dest));
      fs.copyFileSync(full, dest);
      kept.push(rel);
    }
  };
  walk('');
  return kept;
}

/**
 * Identifies how a requirement gets installed: its steps plus the shipped scripts they run. When this
 * changes, a program the app downloaded or built for itself is out of date.
 */
export function installKey(r: NonNullable<PluginManifest['requires']>[number] | undefined, plat: Platform, pkg: string): string {
  const steps = JSON.stringify(r?.install?.[plat] ?? null);
  const scripts = [...new Set([...steps.matchAll(/\{\{\s*pluginDir\s*\}\}\/([^"'\s\\{}]+)/g)].map((m) => m[1]))];
  return steps + scripts.map((f) => (fs.existsSync(path.join(pkg, f)) ? sha256(path.join(pkg, f)) : '')).join();
}

/** Windows keeps files locked for a moment after a program ends (and while antivirus looks at them). */
export async function moveDir(from: string, to: string, ms = 10_000) {
  const until = Date.now() + ms;
  for (;;) {
    try {
      return fs.renameSync(from, to);
    } catch (e: any) {
      if (!['EBUSY', 'EPERM', 'EACCES', 'ENOTEMPTY'].includes(e?.code)) throw e;
      if (Date.now() > until) throw new Error('Its files are in use by another program. Close it, then try again.');
      await new Promise((r) => setTimeout(r, 250));
    }
  }
}

export const removeDir = (dir: string) => fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
