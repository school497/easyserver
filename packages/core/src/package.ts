import { unzipSync, zipSync } from 'fflate';
import { CATEGORIES, PLATFORMS, SETTING_TYPES, sanitizeSettings, validateManifest, type PluginManifest, type SettingField } from './manifest';

/**
 * Plugin packages: a .zip holding `easyserver.plugin.json` and the files it lists. The client reads
 * a package to preview it, the server reads it again before installing, and tools/easyserver-plugin.mjs
 * uses the same code, so "check passes" means "installs". The format is documented in APP_GUIDE.md.
 */
export const PLUGIN_MANIFEST_FILE = 'easyserver.plugin.json';
/** Just under the 50 MB Supabase Storage allows per object, leaving room for the encryption tag. */
export const MAX_ZIP_BYTES = 50 * 1024 * 1024 - 1024;
export const MAX_PLUGIN_FILE = 25 * 1024 * 1024;
export const MAX_PLUGIN_TOTAL = 100 * 1024 * 1024;
const MAX_ENTRIES = 5000;
const MAX_ICON = 256 * 1024;
const ICON_TYPES: Record<string, string> = { svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };

export interface PluginPackage {
  manifest: PluginManifest;
  manifestText: string;
  /** Exactly the files listed in the manifest, by relative path. */
  files: Record<string, Uint8Array>;
  /** Things that install but probably aren't what the author meant. */
  warnings: string[];
}

/** Every problem found, so an author (or an AI) can fix them all in one go. */
export class PackageError extends Error {
  constructor(public problems: string[]) {
    super(problems.length === 1 ? problems[0] : `${problems.length} problems:\n${problems.map((p) => `• ${p}`).join('\n')}`);
    this.name = 'PackageError';
  }
}

const JUNK = /(^|\/)(__MACOSX|\.git|\.DS_Store|Thumbs\.db|desktop\.ini)(\/|$)/i;

function decode(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '');
}

export function readPluginZip(bytes: Uint8Array): PluginPackage {
  if (bytes.length > MAX_ZIP_BYTES) throw new PackageError(['The zip is larger than 50 MB.']);
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new PackageError(["This isn't a zip file."]);
  let raw: Record<string, Uint8Array>;
  let total = 0;
  let count = 0;
  try {
    raw = unzipSync(bytes, {
      filter: (f) => {
        if (f.name.endsWith('/') || JUNK.test(f.name.replace(/\\/g, '/'))) return false;
        total += f.originalSize;
        if (++count > MAX_ENTRIES) throw new PackageError([`The zip has more than ${MAX_ENTRIES} files.`]);
        if (f.originalSize > MAX_PLUGIN_FILE) throw new PackageError([`${f.name} is larger than 25 MB. Download big files with an install step instead of shipping them.`]);
        if (total > MAX_PLUGIN_TOTAL) throw new PackageError(['The zip unpacks to more than 100 MB.']);
        return true;
      },
    });
  } catch (e: any) {
    if (e instanceof PackageError) throw e;
    throw new PackageError([`The zip is damaged or uses an unsupported format (${e?.message ?? e}).`]);
  }

  // Some Windows tools write backslashes; paths always use "/" from here on.
  const all: Record<string, Uint8Array> = {};
  for (const [name, data] of Object.entries(raw)) all[name.replace(/\\/g, '/').replace(/^\.\//, '')] = data;
  for (const name of Object.keys(all)) {
    if (name.startsWith('/') || /^[a-zA-Z]:/.test(name) || name.split('/').includes('..')) throw new PackageError([`The zip contains an unsafe path: ${name}`]);
  }

  // The manifest may sit at the top of the zip or inside one folder (what "Compress" on a folder makes).
  const manifests = Object.keys(all).filter((n) => n === PLUGIN_MANIFEST_FILE || n.endsWith('/' + PLUGIN_MANIFEST_FILE));
  if (!manifests.length) throw new PackageError([`${PLUGIN_MANIFEST_FILE} is missing. It must be at the top of the zip or inside its only folder.`]);
  const depth = (n: string) => n.split('/').length;
  const top = Math.min(...manifests.map(depth));
  const best = manifests.filter((n) => depth(n) === top);
  if (best.length > 1) throw new PackageError([`The zip holds more than one app (${best.map((n) => n.split('/').slice(-2)[0]).join(', ')}). Zip one app at a time.`]);
  const prefix = best[0].slice(0, -PLUGIN_MANIFEST_FILE.length);
  const files: Record<string, Uint8Array> = {};
  for (const [name, data] of Object.entries(all)) if (name.startsWith(prefix)) files[name.slice(prefix.length)] = data;
  return readPluginFiles(files);
}

/** Checks a plugin given as path → bytes (including the manifest) and returns what gets installed. */
export function readPluginFiles(all: Record<string, Uint8Array>): PluginPackage {
  const source = all[PLUGIN_MANIFEST_FILE];
  if (!source) throw new PackageError([`${PLUGIN_MANIFEST_FILE} is missing.`]);
  if (source.length > 256 * 1024) throw new PackageError([`${PLUGIN_MANIFEST_FILE} is larger than 256 KB.`]);
  let text: string;
  let json: any;
  try {
    text = decode(source);
    json = JSON.parse(text);
  } catch (e: any) {
    throw new PackageError([`${PLUGIN_MANIFEST_FILE} isn't valid JSON: ${e?.message ?? e}. Comments and trailing commas aren't allowed.`]);
  }
  const { errors, warnings } = checkPlugin(json, all);
  if (errors.length) throw new PackageError(errors);
  const manifest = json as PluginManifest;
  const files: Record<string, Uint8Array> = {};
  for (const f of manifest.files) files[f] = all[f];
  return { manifest, manifestText: text, files, warnings };
}

/** Builds a package from path → bytes: the manifest plus exactly the files it lists. */
export function makePluginZip(all: Record<string, Uint8Array>): Uint8Array {
  const pkg = readPluginFiles(all);
  const zip = zipSync({ [PLUGIN_MANIFEST_FILE]: all[PLUGIN_MANIFEST_FILE], ...pkg.files }, { level: 9 });
  if (zip.length > MAX_ZIP_BYTES) throw new PackageError(['The zip is larger than 50 MB.']);
  return zip;
}

/** The icon as a data: URL, so the app can show it for plugins that aren't on GitHub. */
export function iconDataUrl(name: string, bytes: Uint8Array): string | null {
  const mime = ICON_TYPES[name.split('.').pop()?.toLowerCase() ?? ''];
  if (!mime || bytes.length > MAX_ICON) return null;
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${mime};base64,${btoa(bin)}`;
}

/* ───────────── Shape: which keys exist and what type each one is ───────────── */

type Shape =
  | 'string'
  | 'number'
  | 'boolean'
  | 'any'
  | { list: Shape }
  | { map: Shape; keys?: readonly string[] }
  | { enum: readonly (string | number)[] }
  | { or: Shape[] }
  | { obj: Record<string, Shape>; need?: string[] };

const strings: Shape = { list: 'string' };
const platform: Shape = { enum: PLATFORMS };
const perPlatform = (map: Shape): Shape => ({ map, keys: PLATFORMS });
const command = { command: 'string', args: strings, env: { map: 'string' } } as Record<string, Shape>;
const runShape: Shape = { obj: { ...command, cwd: 'string', stop: { obj: { ...command, timeoutSec: 'number' }, need: ['command'] } }, need: ['command'] };
const folder: Record<string, Shape> = { label: 'string', root: 'string', description: 'string', accept: strings, maxFileMB: 'number', download: 'boolean' };

const MANIFEST: Shape = {
  need: ['schema', 'id', 'name', 'version', 'developer', 'description', 'category', 'icon', 'platforms', 'files', 'run'],
  obj: {
    schema: { enum: [1] },
    id: 'string',
    name: 'string',
    version: 'string',
    developer: 'string',
    subtitle: 'string',
    description: 'string',
    category: { enum: Object.keys(CATEGORIES) },
    icon: 'string',
    platforms: { list: platform },
    files: strings,
    requires: {
      list: {
        need: ['id', 'label', 'candidates'],
        obj: {
          id: 'string',
          label: 'string',
          candidates: perPlatform({ list: { obj: { path: 'string', vars: { map: 'string' } }, need: ['path'] } }),
          install: perPlatform({ list: { or: ['string', { obj: command, need: ['command'] }] } }),
          hint: 'string',
          refresh: 'boolean',
        },
      },
    },
    settings: {
      list: {
        need: ['key', 'label', 'type', 'default'],
        obj: {
          key: 'string',
          label: 'string',
          type: { enum: SETTING_TYPES },
          default: 'any',
          description: 'string',
          placeholder: 'string',
          group: 'string',
          options: { list: { obj: { label: 'string', value: 'string' }, need: ['label', 'value'] } },
          min: 'number',
          max: 'number',
          step: 'number',
          unit: 'string',
          rows: 'number',
          pattern: 'string',
          patternHint: 'string',
          required: 'boolean',
          maxItems: 'number',
          accept: strings,
          maxFileMB: 'number',
          visibleIf: { obj: { key: 'string', equals: { or: ['string', 'number', 'boolean'] } }, need: ['key', 'equals'] },
          restart: 'boolean',
        },
      },
    },
    templates: { list: { obj: { src: 'string', dest: 'string', into: { enum: ['runtime', 'data'] } }, need: ['src', 'dest'] } },
    seed: { list: { obj: { src: 'string', dest: 'string' }, need: ['src', 'dest'] } },
    run: runShape,
    platformRun: perPlatform(runShape),
    health: { obj: { type: { enum: ['http', 'tcp'] }, target: 'string', intervalSec: 'number' }, need: ['type', 'target'] },
    logs: { list: { obj: { id: 'string', label: 'string', path: 'string' }, need: ['id', 'label', 'path'] } },
    links: { list: { obj: { label: 'string', url: 'string' }, need: ['label', 'url'] } },
    actions: {
      list: {
        need: ['id', 'label', 'command'],
        obj: {
          ...command,
          id: 'string',
          label: 'string',
          description: 'string',
          platforms: { list: platform },
          background: 'boolean',
          timeoutSec: 'number',
          confirm: 'string',
          destructive: 'boolean',
        },
      },
    },
    folders: { list: { obj: { id: 'string', ...folder }, need: ['id', 'label', 'root'] } },
    content: { obj: folder, need: ['label', 'root'] },
  },
};

const kind = (v: any) => (v === null ? 'null' : Array.isArray(v) ? 'a list' : typeof v === 'object' ? 'an object' : `a ${typeof v}`);
const article = (s: string) => `a ${s}`;

function checkShape(v: any, s: Shape, at: string, errors: string[], warnings: string[]): void {
  const where = at || 'the manifest';
  if (s === 'any') return;
  if (typeof s === 'string') {
    if (typeof v !== s || (s === 'number' && !Number.isFinite(v))) errors.push(`${where} must be ${article(s)}, not ${kind(v)}`);
    return;
  }
  if ('enum' in s) {
    if (!s.enum.includes(v)) errors.push(`${where} must be ${s.enum.length === 1 ? '' : 'one of '}${s.enum.join(', ')}, not ${JSON.stringify(v)}`);
    return;
  }
  if ('or' in s) {
    const tries = s.or.map((o) => {
      const e: string[] = [];
      const w: string[] = [];
      checkShape(v, o, at, e, w);
      return { e, w };
    });
    const hit = tries.find((t) => !t.e.length);
    if (hit) warnings.push(...hit.w);
    else errors.push(...tries[v && typeof v === 'object' ? tries.length - 1 : 0].e);
    return;
  }
  if ('list' in s) {
    if (!Array.isArray(v)) return void errors.push(`${where} must be a list [ … ], not ${kind(v)}`);
    v.forEach((x, i) => checkShape(x, s.list, `${at}[${i}]`, errors, warnings));
    return;
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return void errors.push(`${where} must be an object { … }, not ${kind(v)}`);
  if ('map' in s) {
    for (const [k, x] of Object.entries(v)) {
      if (s.keys && !s.keys.includes(k)) errors.push(`${where}.${k} isn't a platform; use ${s.keys.join(', ')}`);
      else checkShape(x, s.map, `${at}.${k}`, errors, warnings);
    }
    return;
  }
  for (const k of s.need ?? []) if (v[k] === undefined) errors.push(`${at ? at + '.' : ''}${k} is missing`);
  for (const [k, x] of Object.entries(v)) {
    const path = at ? `${at}.${k}` : k;
    if (!Object.prototype.hasOwnProperty.call(s.obj, k)) warnings.push(`${path} isn't a known key and is ignored`);
    else if (x !== undefined) checkShape(x, s.obj[k], path, errors, warnings);
  }
}

/* ───────────── Templates: every {{…}} must resolve ───────────── */

const FILTERS = ['json', 'lines', 'space', 'quote'];
const SCALARS = ['pluginDir', 'runtimeDir', 'dataDir', 'logsDir', 'platform', 'arch', 'isWin', 'isMac', 'isLinux', 'isArm', 'isX64', 'host', 'hostname', 'home'];

interface Scope {
  settings: Map<string, SettingField>;
  /** requirement id → variable names every candidate defines. */
  bins: Map<string, Set<string>>;
  /** Only these roots exist here (links are rendered with a smaller context). */
  only?: string[];
  extra?: string[];
  /** Template files may contain other tools' {{…}} syntax; only flag what EasyServer would act on. */
  file?: boolean;
}

function checkTemplate(text: string, at: string, scope: Scope, errors: string[]) {
  const stack: { tag: string; list?: string }[] = [];
  const variable = (name: string, filter?: string) => {
    const [root, ...rest] = name.split('.');
    const key = rest.join('.');
    const bad = (why: string) => void errors.push(`${at}: {{${name}}} ${why}`);
    if (root === 'else') return bad("isn't supported; use {{#unless …}}…{{/unless}} for the other case");
    if (root === 'this') return stack.some((x) => x.tag === 'each') ? undefined : bad('only works inside {{#each …}}');
    if (scope.only && !scope.only.includes(root)) return bad(`isn't available here; only ${scope.only.join(', ')} are`);
    if (scope.extra?.includes(root) && !key) return;
    if (SCALARS.includes(root)) return key ? bad(`has no part named "${key}"`) : undefined;
    if (root === 'env') return key ? undefined : bad('needs a variable name, e.g. {{env.PATH}}');
    if ((root === 'settings' || root === 'files' || root === 'bin') && !key) return filter === 'json' ? undefined : bad(`needs a name, e.g. {{${root}.name}}`);
    if (root === 'settings') return scope.settings.has(key) ? undefined : bad('has no matching entry in "settings"');
    if (root === 'files') return scope.settings.get(key)?.type === 'file' ? undefined : bad('has no matching setting of type "file"');
    if (root === 'bin') return scope.bins.has(key) ? undefined : bad('has no matching entry in "requires" (a requirement can only use ones listed before it)');
    if (root === 'req') {
      const vars = scope.bins.get(rest[0]);
      if (!vars) return bad('has no matching entry in "requires"');
      return rest.length === 2 && vars.has(rest[1]) ? undefined : bad(`isn't defined in "vars" of any candidate of "${rest[0]}"`);
    }
    bad("isn't a known variable");
  };

  for (const m of text.matchAll(/\{\{([^{}]*)\}\}/g)) {
    const inner = m[1];
    const open = inner.match(/^#(if|unless)\s+([\w.]+)(?:=([\w.:-]+))?$/) ?? inner.match(/^#(each)\s+([\w.]+)$/);
    const close = inner.match(/^\/(if|unless|each)$/);
    const value = inner.match(/^\s*([\w.]+)\s*(?:\|\s*(\w+))?\s*$/);
    if (open) {
      variable(open[2]);
      if (open[1] === 'each') {
        const type = open[2].startsWith('settings.') ? scope.settings.get(open[2].slice(9))?.type : undefined;
        if (type !== 'list' && type !== 'multiselect') errors.push(`${at}: {{#each ${open[2]}}} needs a setting of type "list" or "multiselect"`);
      }
      stack.push({ tag: open[1] });
    } else if (close) {
      const last = stack.pop();
      if (last?.tag !== close[1]) {
        errors.push(`${at}: {{/${close[1]}}} doesn't match ${last ? `the open {{#${last.tag}}}` : 'any open block'}`);
        return;
      }
    } else if (value) {
      variable(value[1], value[2]);
      if (value[2] && !FILTERS.includes(value[2])) errors.push(`${at}: filter "|${value[2]}" doesn't exist; use ${FILTERS.join(', ')}`);
    } else if (!scope.file || /^\s*[#/]\s*(if|unless|each|else)\b/.test(inner)) {
      errors.push(`${at}: {{${inner}}} isn't valid template syntax`);
    }
  }
  for (const s of stack) errors.push(`${at}: {{#${s.tag} …}} is never closed with {{/${s.tag}}}`);
}

/* ───────────── @node scripts: imports must resolve ───────────── */

const NODE_MODULES =
  'assert async_hooks buffer child_process cluster console constants crypto dgram diagnostics_channel dns domain events fs http http2 https inspector module net os path perf_hooks process punycode querystring readline repl stream string_decoder sys timers tls trace_events tty url util v8 vm wasi worker_threads zlib'.split(
    ' ',
  );

function checkScript(file: string, all: Record<string, Uint8Array>, listed: Set<string>, seen: Set<string>, errors: string[], warnings: string[]) {
  if (seen.has(file)) return;
  seen.add(file);
  let src: string;
  try {
    src = decode(all[file]);
  } catch {
    return void errors.push(`${file} isn't UTF-8 text`);
  }
  const specs = new Set<string>();
  for (const m of src.matchAll(/^[ \t]*(?:import|export)\b[^;'"]*?\bfrom\s*['"]([^'"\n]+)['"]/gm)) specs.add(m[1]);
  for (const m of src.matchAll(/^[ \t]*import\s*['"]([^'"\n]+)['"]/gm)) specs.add(m[1]);
  for (const s of specs) {
    if (s.startsWith('./') || s.startsWith('../')) {
      const parts = file.split('/').slice(0, -1);
      for (const seg of s.split('/')) {
        if (seg === '..') parts.pop();
        else if (seg !== '.') parts.push(seg);
      }
      const target = parts.join('/');
      if (!listed.has(target)) errors.push(`${file} imports "${s}", but ${target} isn't listed in "files"`);
      else if (all[target] && /\.(mjs|js)$/.test(target)) checkScript(target, all, listed, seen, errors, warnings);
    } else if (!NODE_MODULES.includes(s.replace(/^node:/, '').split('/')[0])) {
      errors.push(`${file} imports "${s}". Scripts can only import Node's built-in modules and files shipped with the app`);
    }
  }
  if (/\brequire\s*\(/.test(src) && !/createRequire/.test(src)) warnings.push(`${file} calls require(), which doesn't exist in .mjs files; use import`);
}

/* ───────────── The whole check ───────────── */

const SCRIPT_REF = /^\{\{(pluginDir|runtimeDir|dataDir)\}\}\/([^{}]+)$/;

export function checkPlugin(m: any, all: Record<string, Uint8Array>): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  checkShape(m, MANIFEST, '', errors, warnings);
  if (errors.length) return { errors, warnings }; // the rest assumes the right shapes
  const base = validateManifest(m);
  if (!base.ok) errors.push(...base.errors);
  const man = m as PluginManifest;
  const listed = new Set(man.files);

  // Files
  for (const f of listed) if (!all[f]) errors.push(`"files" lists ${f}, but it isn't in the zip`);
  for (const f of Object.keys(all)) {
    if (f !== PLUGIN_MANIFEST_FILE && !listed.has(f) && !/(^|\/)(README|LICENSE|CHANGELOG)[^/]*$/i.test(f)) warnings.push(`${f} isn't listed in "files", so it won't be installed`);
  }
  const ext = man.icon.split('.').pop()?.toLowerCase() ?? '';
  if (!ICON_TYPES[ext]) errors.push('icon must be an .svg, .png, .jpg or .webp file');
  else if (all[man.icon]?.length > MAX_ICON) errors.push('icon must be smaller than 256 KB');

  // Unique ids
  const unique = (list: { id: string }[] | undefined, name: string) => {
    const seen = new Set<string>();
    for (const x of list ?? []) {
      if (seen.has(x.id)) errors.push(`${name} has two entries with the id "${x.id}"`);
      seen.add(x.id);
    }
  };
  unique(man.requires, 'requires');
  unique(man.actions, 'actions');
  unique(man.folders, 'folders');
  unique(man.logs, 'logs');
  for (const l of man.logs ?? []) {
    if (['process', 'install', 'actions'].includes(l.id)) errors.push(`logs id "${l.id}" is reserved; EasyServer already shows that log`);
    if (!l.path.startsWith('{{')) errors.push(`logs.${l.id}.path must start with {{logsDir}}, {{dataDir}} or {{runtimeDir}}`);
  }

  // Settings
  const settings = new Map((man.settings ?? []).map((s) => [s.key, s]));
  for (const s of settings.values()) {
    const want = s.type === 'boolean' ? 'boolean' : ['number', 'port', 'slider'].includes(s.type) ? 'number' : ['list', 'multiselect'].includes(s.type) ? 'list' : 'string';
    const got = Array.isArray(s.default) ? 'list' : typeof s.default;
    if (got !== want) {
      errors.push(`settings.${s.key}.default must be a ${want} for type "${s.type}", not ${kind(s.default)}`);
      continue;
    }
    if (s.type === 'file' && s.default !== '') errors.push(`settings.${s.key}.default must be "" for type "file"; people upload the file`);
    for (const x of s.accept ?? []) if (!x.startsWith('.')) errors.push(`settings.${s.key}.accept: "${x}" must start with a dot, e.g. ".pem"`);
    try {
      const v = sanitizeSettings({ ...man, settings: [{ ...s, required: false, visibleIf: undefined }] }, {})[s.key];
      if (want === 'number' && v !== s.default) warnings.push(`settings.${s.key}.default ${s.default} becomes ${v}, because values snap to multiples of step (${s.step})`);
    } catch (e: any) {
      errors.push(`settings.${s.key}.default isn't valid: ${e.message}`);
    }
    if (s.type === 'port' && Number(s.default) < 1024) warnings.push(`settings.${s.key}.default ${s.default} is below 1024 and needs admin rights on macOS and Linux`);
    if (s.visibleIf) {
      const other = settings.get(s.visibleIf.key);
      if (other && typeof s.visibleIf.equals !== typeof other.default) errors.push(`settings.${s.key}.visibleIf.equals must be a ${typeof other.default}, like the value of "${other.key}"`);
    }
  }

  // Folders
  for (const f of [...(man.folders ?? []), ...(man.content ? [{ id: 'content', ...man.content }] : [])]) {
    if (f.id.startsWith('setting.')) errors.push(`folders id "${f.id}" is reserved`);
    for (const x of f.accept ?? []) if (!x.startsWith('.')) errors.push(`folders.${f.id}.accept: "${x}" must start with a dot, e.g. ".html"`);
    if (/^\{\{\w+\}\}\/?$/.test(f.root)) errors.push(`folders.${f.id}.root must be a folder inside ${f.root.replace(/\/$/, '')}, e.g. ${f.root.replace(/\/$/, '')}/${f.id}`);
  }

  // Requirements must be findable on every supported platform
  const bins = new Map<string, Set<string>>();
  const tpl = (text: string | undefined, at: string, extra: Partial<Scope> = {}) => text !== undefined && checkTemplate(text, at, { settings, bins, ...extra }, errors);
  const scripts = new Set<string>();
  const cmd = (c: { command: string; args?: string[]; env?: Record<string, string> }, at: string) => {
    tpl(c.command, `${at}.command`);
    (c.args ?? []).forEach((a, i) => tpl(a, `${at}.args[${i}]`));
    for (const [k, v] of Object.entries(c.env ?? {})) tpl(v, `${at}.env.${k}`);
    if (c.command === '@node') {
      const ref = c.args?.[0]?.match(SCRIPT_REF);
      if (!c.args?.length) errors.push(`${at}: "@node" needs a script as its first argument, e.g. "{{pluginDir}}/scripts/main.mjs"`);
      else if (!ref) warnings.push(`${at}: couldn't check which script "@node" runs (${c.args[0]})`);
      else if (ref[1] === 'pluginDir') {
        if (!listed.has(ref[2])) errors.push(`${at} runs ${ref[2]}, but it isn't listed in "files"`);
        else if (!/\.mjs$/.test(ref[2])) errors.push(`${at} runs ${ref[2]}; scripts must be ES modules named .mjs`);
        else if (all[ref[2]]) checkScript(ref[2], all, listed, scripts, errors, warnings);
      }
    } else if (/\s/.test(c.command.replace(/\{\{[^{}]*\}\}/g, '')) && !/[\\/]/.test(c.command)) {
      errors.push(`${at}.command "${c.command}" must be one program; put its arguments in "args"`);
    } else if (!c.command.includes('{{') && !/[\\/]/.test(c.command)) {
      warnings.push(`${at}.command "${c.command}" is only found if it's on the server's PATH; add it to "requires" and use {{bin.<id>}}`);
    }
  };
  for (const r of man.requires ?? []) {
    const at = `requires.${r.id}`;
    for (const p of man.platforms) if (!r.candidates[p]?.length) errors.push(`${at}.candidates.${p} is missing, so the app can't start on ${p}. Add it, or remove ${p} from "platforms"`);
    const vars = new Set<string>();
    for (const [p, list] of Object.entries(r.candidates)) {
      list!.forEach((c, i) => {
        tpl(c.path, `${at}.candidates.${p}[${i}].path`);
        if (c.path.startsWith('~')) errors.push(`${at}.candidates.${p}[${i}].path can't use "~"; use {{home}}`);
        else if (!/^(\{\{|\/|[a-zA-Z]:|@path:)/.test(c.path)) errors.push(`${at}.candidates.${p}[${i}].path "${c.path}" must be a full path, or "@path:${c.path}" to search PATH`);
        for (const [k, v] of Object.entries(c.vars ?? {})) {
          vars.add(k);
          tpl(v, `${at}.candidates.${p}[${i}].vars.${k}`, { extra: ['match', 'matchDir'] });
        }
      });
    }
    for (const [p, list] of Object.entries(r.install ?? {})) {
      list!.forEach((s, i) => (typeof s === 'string' ? tpl(s, `${at}.install.${p}[${i}]`) : cmd(s, `${at}.install.${p}[${i}]`)));
    }
    bins.set(r.id, vars);
  }

  // Commands
  const run = (r: PluginManifest['run'], at: string) => {
    cmd(r, at);
    tpl(r.cwd, `${at}.cwd`);
    if (r.cwd && !/^\{\{(runtimeDir|dataDir|logsDir|pluginDir)\}\}/.test(r.cwd)) errors.push(`${at}.cwd must start with {{runtimeDir}}, {{dataDir}}, {{logsDir}} or {{pluginDir}}`);
    if (r.stop) cmd(r.stop, `${at}.stop`);
  };
  run(man.run, 'run');
  for (const [p, r] of Object.entries(man.platformRun ?? {})) run(r!, `platformRun.${p}`);
  for (const a of man.actions ?? []) {
    cmd(a, `actions.${a.id}`);
    if (!a.background && (a.timeoutSec ?? 0) > 600) warnings.push(`actions.${a.id}.timeoutSec is capped at 600 unless "background" is true`);
    if (a.destructive && !a.confirm) warnings.push(`actions.${a.id} is destructive but has no "confirm" text`);
  }

  // Everything else that is rendered
  if (man.health) {
    const { type, target } = man.health;
    tpl(target, 'health.target');
    if (type === 'http' && !/^https?:\/\//.test(target)) errors.push('health.target must start with http:// for type "http"');
    if (type === 'tcp' && (/\/\//.test(target) || !/:[^:]+$/.test(target))) errors.push('health.target must look like 127.0.0.1:{{settings.port}} for type "tcp"');
  }
  for (const l of man.logs ?? []) tpl(l.path, `logs.${l.id}.path`);
  for (const l of man.links ?? []) {
    tpl(l.url, `links "${l.label}"`, { only: ['host', 'hostname', 'settings'] });
    if (/\/\/(localhost|127\.0\.0\.1)\b/.test(l.url)) warnings.push(`links "${l.label}" points at localhost, which only opens on the server itself; use {{host}}`);
  }
  for (const f of man.folders ?? []) tpl(f.root, `folders.${f.id}.root`);
  if (man.content) tpl(man.content.root, 'content.root');
  for (const t of man.templates ?? []) {
    if (!all[t.src]) continue;
    try {
      tpl(decode(all[t.src]), t.src, { file: true });
    } catch {
      errors.push(`${t.src} is a template, so it must be UTF-8 text`);
    }
  }

  // {{pluginDir}}/… paths anywhere in the manifest must point at a shipped file or folder
  const walk = (v: any) => {
    if (typeof v === 'string') {
      for (const x of v.matchAll(/\{\{pluginDir\}\}\/([\w./-]+)/g)) {
        const p = x[1].replace(/\/$/, '');
        if (!listed.has(p) && ![...listed].some((f) => f.startsWith(p + '/'))) errors.push(`{{pluginDir}}/${p} isn't listed in "files"`);
      }
    } else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(m);

  return { errors: [...new Set(errors)], warnings: [...new Set(warnings)] };
}
