#!/usr/bin/env node
// Generated from scripts/plugin-tool.ts by `npm run build:plugin-tool`. Do not edit.

// scripts/plugin-tool.ts
import fs5 from "node:fs";
import os3 from "node:os";
import path5 from "node:path";

// packages/core/src/config.ts
function env(name) {
  try {
    return typeof process !== "undefined" ? process.env?.[name] : void 0;
  } catch {
    return void 0;
  }
}
var SUPABASE_URL = env("EASYSERVER_SUPABASE_URL") || (typeof __SUPABASE_URL__ !== "undefined" ? __SUPABASE_URL__ : "");
var SUPABASE_KEY = env("EASYSERVER_SUPABASE_KEY") || (typeof __SUPABASE_KEY__ !== "undefined" ? __SUPABASE_KEY__ : "");
var MANIFEST_FILE = "easyserver.plugin.json";

// packages/core/src/manifest.ts
var PLATFORMS = ["darwin", "linux", "win32"];
var CATEGORIES = {
  "web-servers": "Web Servers",
  computing: "Computing",
  storage: "Storage",
  networking: "Networking",
  "developer-tools": "Developer Tools",
  media: "Media",
  games: "Games",
  other: "Other"
};
var SETTING_TYPES = [
  "string",
  // single-line text
  "text",
  // multi-line text (rows)
  "password",
  // secret, masked in the app
  "number",
  // any number (min, max, step, unit)
  "port",
  // 1-65535 integer
  "slider",
  // number picked on a track (min, max, step, unit)
  "boolean",
  // on/off switch
  "select",
  // one of options (segmented control)
  "multiselect",
  // any of options (chips) -> string[]
  "list",
  // list of strings, add/remove rows -> string[]
  "email",
  "url",
  "path",
  // a path on the server
  "color",
  // #RRGGBB
  "file"
  // a file people upload from the app; value = file name, path = {{files.<key>}}
];
var DEFAULT_FOLDER = {
  id: "files",
  label: "Files",
  root: "{{dataDir}}/files",
  description: "Files this plugin can use. Its commands and templates find them at {{dataDir}}/files."
};
function pluginFolders(m) {
  if (m.folders?.length) return m.folders;
  if (m.content) return [{ id: "content", ...m.content }];
  return [DEFAULT_FOLDER];
}
var settingFolderId = (key) => `setting.${key}`;
var ID_RE = /^[a-z0-9]+(\.[a-z0-9-]+)+$/;
var KEY_RE = /^[a-zA-Z][a-zA-Z0-9_]*$/;
var SAFE_REL = (p) => !!p && !p.startsWith("/") && !p.includes("..") && !/^[a-zA-Z]:/.test(p) && !p.includes("\\");
function validateManifest(m) {
  const e = [];
  const str = (v, f) => typeof v === "string" && v.trim() ? true : (e.push(`${f} must be a non-empty string`), false);
  if (!m || typeof m !== "object") return { ok: false, errors: ["manifest is not an object"] };
  if (m.schema !== 1) e.push("schema must be 1");
  if (str(m.id, "id") && !ID_RE.test(m.id)) e.push("id must be reverse-DNS, e.g. dev.example.myplugin");
  str(m.name, "name");
  if (str(m.version, "version") && !/^\d+\.\d+\.\d+/.test(m.version)) e.push("version must be semver");
  str(m.developer, "developer");
  str(m.description, "description");
  if (!(m.category in CATEGORIES)) e.push(`category must be one of ${Object.keys(CATEGORIES).join(", ")}`);
  if (str(m.icon, "icon") && !SAFE_REL(m.icon)) e.push("icon must be a relative path");
  if (!Array.isArray(m.platforms) || !m.platforms.length || m.platforms.some((p) => !PLATFORMS.includes(p)))
    e.push("platforms must list darwin, linux and/or win32");
  if (!Array.isArray(m.files) || m.files.some((f) => typeof f !== "string" || !SAFE_REL(f)))
    e.push('files must be relative paths without ".."');
  else if (m.icon && !m.files.includes(m.icon)) e.push("files must include the icon");
  if (!m.run || typeof m.run.command !== "string") e.push("run.command is required");
  for (const r of m.requires ?? []) {
    if (!KEY_RE.test(r.id ?? "")) e.push(`requires.id "${r.id}" is invalid`);
    if (!r.candidates || typeof r.candidates !== "object") e.push(`requires.${r.id}.candidates is required`);
  }
  for (const s of m.settings ?? []) {
    if (!KEY_RE.test(s.key ?? "")) e.push(`settings.key "${s.key}" is invalid`);
    if (!SETTING_TYPES.includes(s.type)) e.push(`settings.${s.key}.type must be one of ${SETTING_TYPES.join(", ")}`);
    if ((s.type === "select" || s.type === "multiselect") && !Array.isArray(s.options)) e.push(`settings.${s.key}.options is required for ${s.type}`);
    if (s.type === "slider" && (typeof s.min !== "number" || typeof s.max !== "number")) e.push(`settings.${s.key} slider needs min and max`);
    if (s.pattern) {
      try {
        new RegExp(s.pattern);
      } catch {
        e.push(`settings.${s.key}.pattern is not a valid regular expression`);
      }
    }
    if (s.visibleIf && !(m.settings ?? []).some((o) => o.key === s.visibleIf.key)) e.push(`settings.${s.key}.visibleIf refers to unknown key ${s.visibleIf.key}`);
  }
  const keys = (m.settings ?? []).map((s) => s.key);
  if (new Set(keys).size !== keys.length) e.push("settings keys must be unique");
  for (const f of m.folders ?? []) {
    if (!KEY_RE.test((f.id ?? "").replace(/-/g, "_"))) e.push(`folders.id "${f.id}" is invalid`);
    if (typeof f.root !== "string" || !/^\{\{(dataDir|runtimeDir|logsDir)\}\}/.test(f.root)) e.push(`folders.${f.id}.root must start with {{dataDir}}, {{runtimeDir}} or {{logsDir}}`);
  }
  for (const t of [...m.templates ?? [], ...m.seed ?? []]) {
    if (!SAFE_REL(t.src) || !SAFE_REL(t.dest)) e.push(`template/seed paths must be relative: ${t.src} -> ${t.dest}`);
    else if (!m.files?.includes(t.src)) e.push(`files must include ${t.src}`);
  }
  for (const a of m.actions ?? []) if (!KEY_RE.test((a.id ?? "").replace(/-/g, "_"))) e.push(`actions.id "${a.id}" is invalid`);
  return e.length ? { ok: false, errors: e } : { ok: true, manifest: m };
}
function defaultSettings(m) {
  const out2 = {};
  for (const s of m.settings ?? []) out2[s.key] = s.default;
  return out2;
}
var isSettingVisible = (f, values) => !f.visibleIf || values[f.visibleIf.key] === f.visibleIf.equals;
function carrySettings(m, old) {
  const out2 = defaultSettings(m);
  for (const s of m.settings ?? []) {
    if (!(s.key in old)) continue;
    try {
      out2[s.key] = sanitizeSettings({ ...m, settings: [{ ...s, required: false, visibleIf: void 0 }] }, { [s.key]: old[s.key] })[s.key];
    } catch {
    }
  }
  return out2;
}
function sanitizeSettings(m, input) {
  const out2 = defaultSettings(m);
  const fields = m.settings ?? [];
  for (const s of fields) if (s.key in input) out2[s.key] = input[s.key];
  for (const s of fields) {
    let v = out2[s.key];
    const fail = (msg) => {
      throw new Error(`${s.label} ${msg}`);
    };
    const checkPattern = (x) => {
      if (s.pattern && x && !new RegExp(s.pattern).test(x)) fail(s.patternHint ?? "doesn't match the required format");
    };
    switch (s.type) {
      case "boolean":
        v = v === true || v === "true";
        break;
      case "number":
      case "port":
      case "slider": {
        v = Number(v);
        if (!Number.isFinite(v)) fail("must be a number");
        const min = s.min ?? (s.type === "port" ? 1 : -Infinity);
        const max2 = s.max ?? (s.type === "port" ? 65535 : Infinity);
        if (v < min || v > max2) fail(`must be between ${min} and ${max2}`);
        if (s.type === "port") v = Math.round(v);
        if (s.step) v = Number((Math.round(v / s.step) * s.step).toFixed(6));
        break;
      }
      case "select":
        if (!s.options?.some((o) => o.value === v)) fail("has an invalid choice");
        break;
      case "multiselect":
      case "list": {
        if (typeof v === "string") v = v ? v.split(/\r?\n/) : [];
        if (!Array.isArray(v)) fail("must be a list");
        v = v.map((x) => String(x).trim()).filter(Boolean);
        if (s.maxItems && v.length > s.maxItems) fail(`can have at most ${s.maxItems} items`);
        for (const x of v) {
          if (/[\r\n]/.test(x)) fail("items can't contain line breaks");
          if (s.type === "multiselect" && !s.options?.some((o) => o.value === x)) fail("has an invalid choice");
          if (s.type === "list") checkPattern(x);
        }
        break;
      }
      case "color":
        v = String(v ?? "").trim();
        if (!/^#[0-9a-fA-F]{6}$/.test(v)) fail("must be a color like #3366FF");
        break;
      case "email":
        v = String(v ?? "").trim();
        if (v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) fail("must be an email address");
        break;
      case "url":
        v = String(v ?? "").trim();
        if (v && !/^https?:\/\/\S+$/.test(v)) fail("must start with http:// or https://");
        break;
      case "file":
        v = String(v ?? "");
        if (v && (v.includes("/") || v.includes("\\") || v.startsWith("."))) fail("is not a valid file name");
        break;
      case "text":
        v = String(v ?? "");
        if (v.length > 64e3) fail("is too long");
        checkPattern(v);
        break;
      default:
        v = String(v ?? "");
        if (/[\r\n]/.test(v)) fail("can't contain line breaks");
        checkPattern(v);
    }
    out2[s.key] = v;
  }
  for (const s of fields) {
    const empty = out2[s.key] === "" || Array.isArray(out2[s.key]) && !out2[s.key].length;
    if (s.required && empty && isSettingVisible(s, out2)) throw new Error(`${s.label} is required`);
  }
  return out2;
}

// node_modules/fflate/esm/index.mjs
import { createRequire } from "module";
var require2 = createRequire("/");
var Worker;
try {
  Worker = require2("worker_threads").Worker;
} catch (e) {
}
var u8 = Uint8Array;
var u16 = Uint16Array;
var i32 = Int32Array;
var fleb = new u8([
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  1,
  1,
  1,
  1,
  2,
  2,
  2,
  2,
  3,
  3,
  3,
  3,
  4,
  4,
  4,
  4,
  5,
  5,
  5,
  5,
  0,
  /* unused */
  0,
  0,
  /* impossible */
  0
]);
var fdeb = new u8([
  0,
  0,
  0,
  0,
  1,
  1,
  2,
  2,
  3,
  3,
  4,
  4,
  5,
  5,
  6,
  6,
  7,
  7,
  8,
  8,
  9,
  9,
  10,
  10,
  11,
  11,
  12,
  12,
  13,
  13,
  /* unused */
  0,
  0
]);
var clim = new u8([16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]);
var freb = function(eb, start) {
  var b = new u16(31);
  for (var i = 0; i < 31; ++i) {
    b[i] = start += 1 << eb[i - 1];
  }
  var r = new i32(b[30]);
  for (var i = 1; i < 30; ++i) {
    for (var j = b[i]; j < b[i + 1]; ++j) {
      r[j] = j - b[i] << 5 | i;
    }
  }
  return { b, r };
};
var _a = freb(fleb, 2);
var fl = _a.b;
var revfl = _a.r;
fl[28] = 258, revfl[258] = 28;
var _b = freb(fdeb, 0);
var fd = _b.b;
var revfd = _b.r;
var rev = new u16(32768);
for (i = 0; i < 32768; ++i) {
  x = (i & 43690) >> 1 | (i & 21845) << 1;
  x = (x & 52428) >> 2 | (x & 13107) << 2;
  x = (x & 61680) >> 4 | (x & 3855) << 4;
  rev[i] = ((x & 65280) >> 8 | (x & 255) << 8) >> 1;
}
var x;
var i;
var hMap = function(cd, mb, r) {
  var s = cd.length;
  var i = 0;
  var l = new u16(mb);
  for (; i < s; ++i) {
    if (cd[i])
      ++l[cd[i] - 1];
  }
  var le = new u16(mb);
  for (i = 1; i < mb; ++i) {
    le[i] = le[i - 1] + l[i - 1] << 1;
  }
  var co;
  if (r) {
    co = new u16(1 << mb);
    var rvb = 15 - mb;
    for (i = 0; i < s; ++i) {
      if (cd[i]) {
        var sv = i << 4 | cd[i];
        var r_1 = mb - cd[i];
        var v = le[cd[i] - 1]++ << r_1;
        for (var m = v | (1 << r_1) - 1; v <= m; ++v) {
          co[rev[v] >> rvb] = sv;
        }
      }
    }
  } else {
    co = new u16(s);
    for (i = 0; i < s; ++i) {
      if (cd[i]) {
        co[i] = rev[le[cd[i] - 1]++] >> 15 - cd[i];
      }
    }
  }
  return co;
};
var flt = new u8(288);
for (i = 0; i < 144; ++i)
  flt[i] = 8;
var i;
for (i = 144; i < 256; ++i)
  flt[i] = 9;
var i;
for (i = 256; i < 280; ++i)
  flt[i] = 7;
var i;
for (i = 280; i < 288; ++i)
  flt[i] = 8;
var i;
var fdt = new u8(32);
for (i = 0; i < 32; ++i)
  fdt[i] = 5;
var i;
var flm = /* @__PURE__ */ hMap(flt, 9, 0);
var flrm = /* @__PURE__ */ hMap(flt, 9, 1);
var fdm = /* @__PURE__ */ hMap(fdt, 5, 0);
var fdrm = /* @__PURE__ */ hMap(fdt, 5, 1);
var max = function(a) {
  var m = a[0];
  for (var i = 1; i < a.length; ++i) {
    if (a[i] > m)
      m = a[i];
  }
  return m;
};
var bits = function(d, p, m) {
  var o = p / 8 | 0;
  return (d[o] | d[o + 1] << 8) >> (p & 7) & m;
};
var bits16 = function(d, p) {
  var o = p / 8 | 0;
  return (d[o] | d[o + 1] << 8 | d[o + 2] << 16) >> (p & 7);
};
var shft = function(p) {
  return (p + 7) / 8 | 0;
};
var slc = function(v, s, e) {
  if (s == null || s < 0)
    s = 0;
  if (e == null || e > v.length)
    e = v.length;
  return new u8(v.subarray(s, e));
};
var ec = [
  "unexpected EOF",
  "invalid block type",
  "invalid length/literal",
  "invalid distance",
  "stream finished",
  "no stream handler",
  ,
  "no callback",
  "invalid UTF-8 data",
  "extra field too long",
  "date not in range 1980-2099",
  "filename too long",
  "stream finishing",
  "invalid zip data"
  // determined by unknown compression method
];
var err = function(ind, msg, nt) {
  var e = new Error(msg || ec[ind]);
  e.code = ind;
  if (Error.captureStackTrace)
    Error.captureStackTrace(e, err);
  if (!nt)
    throw e;
  return e;
};
var inflt = function(dat, st, buf2, dict) {
  var sl = dat.length, dl = dict ? dict.length : 0;
  if (!sl || st.f && !st.l)
    return buf2 || new u8(0);
  var noBuf = !buf2;
  var resize = noBuf || st.i != 2;
  var noSt = st.i;
  if (noBuf)
    buf2 = new u8(sl * 3);
  var cbuf = function(l2) {
    var bl = buf2.length;
    if (l2 > bl) {
      var nbuf = new u8(Math.max(bl * 2, l2));
      nbuf.set(buf2);
      buf2 = nbuf;
    }
  };
  var final = st.f || 0, pos = st.p || 0, bt = st.b || 0, lm = st.l, dm = st.d, lbt = st.m, dbt = st.n;
  var tbts = sl * 8;
  do {
    if (!lm) {
      final = bits(dat, pos, 1);
      var type = bits(dat, pos + 1, 3);
      pos += 3;
      if (!type) {
        var s = shft(pos) + 4, l = dat[s - 4] | dat[s - 3] << 8, t = s + l;
        if (t > sl) {
          if (noSt)
            err(0);
          break;
        }
        if (resize)
          cbuf(bt + l);
        buf2.set(dat.subarray(s, t), bt);
        st.b = bt += l, st.p = pos = t * 8, st.f = final;
        continue;
      } else if (type == 1)
        lm = flrm, dm = fdrm, lbt = 9, dbt = 5;
      else if (type == 2) {
        var hLit = bits(dat, pos, 31) + 257, hcLen = bits(dat, pos + 10, 15) + 4;
        var tl = hLit + bits(dat, pos + 5, 31) + 1;
        pos += 14;
        var ldt = new u8(tl);
        var clt = new u8(19);
        for (var i = 0; i < hcLen; ++i) {
          clt[clim[i]] = bits(dat, pos + i * 3, 7);
        }
        pos += hcLen * 3;
        var clb = max(clt), clbmsk = (1 << clb) - 1;
        var clm = hMap(clt, clb, 1);
        for (var i = 0; i < tl; ) {
          var r = clm[bits(dat, pos, clbmsk)];
          pos += r & 15;
          var s = r >> 4;
          if (s < 16) {
            ldt[i++] = s;
          } else {
            var c = 0, n = 0;
            if (s == 16)
              n = 3 + bits(dat, pos, 3), pos += 2, c = ldt[i - 1];
            else if (s == 17)
              n = 3 + bits(dat, pos, 7), pos += 3;
            else if (s == 18)
              n = 11 + bits(dat, pos, 127), pos += 7;
            while (n--)
              ldt[i++] = c;
          }
        }
        var lt = ldt.subarray(0, hLit), dt = ldt.subarray(hLit);
        lbt = max(lt);
        dbt = max(dt);
        lm = hMap(lt, lbt, 1);
        dm = hMap(dt, dbt, 1);
      } else
        err(1);
      if (pos > tbts) {
        if (noSt)
          err(0);
        break;
      }
    }
    if (resize)
      cbuf(bt + 131072);
    var lms = (1 << lbt) - 1, dms = (1 << dbt) - 1;
    var lpos = pos;
    for (; ; lpos = pos) {
      var c = lm[bits16(dat, pos) & lms], sym = c >> 4;
      pos += c & 15;
      if (pos > tbts) {
        if (noSt)
          err(0);
        break;
      }
      if (!c)
        err(2);
      if (sym < 256)
        buf2[bt++] = sym;
      else if (sym == 256) {
        lpos = pos, lm = null;
        break;
      } else {
        var add = sym - 254;
        if (sym > 264) {
          var i = sym - 257, b = fleb[i];
          add = bits(dat, pos, (1 << b) - 1) + fl[i];
          pos += b;
        }
        var d = dm[bits16(dat, pos) & dms], dsym = d >> 4;
        if (!d)
          err(3);
        pos += d & 15;
        var dt = fd[dsym];
        if (dsym > 3) {
          var b = fdeb[dsym];
          dt += bits16(dat, pos) & (1 << b) - 1, pos += b;
        }
        if (pos > tbts) {
          if (noSt)
            err(0);
          break;
        }
        if (resize)
          cbuf(bt + 131072);
        var end = bt + add;
        if (bt < dt) {
          var shift = dl - dt, dend = Math.min(dt, end);
          if (shift + bt < 0)
            err(3);
          for (; bt < dend; ++bt)
            buf2[bt] = dict[shift + bt];
        }
        for (; bt < end; ++bt)
          buf2[bt] = buf2[bt - dt];
      }
    }
    st.l = lm, st.p = lpos, st.b = bt, st.f = final;
    if (lm)
      final = 1, st.m = lbt, st.d = dm, st.n = dbt;
  } while (!final);
  return bt != buf2.length && noBuf ? slc(buf2, 0, bt) : buf2.subarray(0, bt);
};
var wbits = function(d, p, v) {
  v <<= p & 7;
  var o = p / 8 | 0;
  d[o] |= v;
  d[o + 1] |= v >> 8;
};
var wbits16 = function(d, p, v) {
  v <<= p & 7;
  var o = p / 8 | 0;
  d[o] |= v;
  d[o + 1] |= v >> 8;
  d[o + 2] |= v >> 16;
};
var hTree = function(d, mb) {
  var t = [];
  for (var i = 0; i < d.length; ++i) {
    if (d[i])
      t.push({ s: i, f: d[i] });
  }
  var s = t.length;
  var t2 = t.slice();
  if (!s)
    return { t: et, l: 0 };
  if (s == 1) {
    var v = new u8(t[0].s + 1);
    v[t[0].s] = 1;
    return { t: v, l: 1 };
  }
  t.sort(function(a, b) {
    return a.f - b.f;
  });
  t.push({ s: -1, f: 25001 });
  var l = t[0], r = t[1], i0 = 0, i1 = 1, i2 = 2;
  t[0] = { s: -1, f: l.f + r.f, l, r };
  while (i1 != s - 1) {
    l = t[t[i0].f < t[i2].f ? i0++ : i2++];
    r = t[i0 != i1 && t[i0].f < t[i2].f ? i0++ : i2++];
    t[i1++] = { s: -1, f: l.f + r.f, l, r };
  }
  var maxSym = t2[0].s;
  for (var i = 1; i < s; ++i) {
    if (t2[i].s > maxSym)
      maxSym = t2[i].s;
  }
  var tr = new u16(maxSym + 1);
  var mbt = ln(t[i1 - 1], tr, 0);
  if (mbt > mb) {
    var i = 0, dt = 0;
    var lft = mbt - mb, cst = 1 << lft;
    t2.sort(function(a, b) {
      return tr[b.s] - tr[a.s] || a.f - b.f;
    });
    for (; i < s; ++i) {
      var i2_1 = t2[i].s;
      if (tr[i2_1] > mb) {
        dt += cst - (1 << mbt - tr[i2_1]);
        tr[i2_1] = mb;
      } else
        break;
    }
    dt >>= lft;
    while (dt > 0) {
      var i2_2 = t2[i].s;
      if (tr[i2_2] < mb)
        dt -= 1 << mb - tr[i2_2]++ - 1;
      else
        ++i;
    }
    for (; i >= 0 && dt; --i) {
      var i2_3 = t2[i].s;
      if (tr[i2_3] == mb) {
        --tr[i2_3];
        ++dt;
      }
    }
    mbt = mb;
  }
  return { t: new u8(tr), l: mbt };
};
var ln = function(n, l, d) {
  return n.s == -1 ? Math.max(ln(n.l, l, d + 1), ln(n.r, l, d + 1)) : l[n.s] = d;
};
var lc = function(c) {
  var s = c.length;
  while (s && !c[--s])
    ;
  var cl = new u16(++s);
  var cli = 0, cln = c[0], cls = 1;
  var w = function(v) {
    cl[cli++] = v;
  };
  for (var i = 1; i <= s; ++i) {
    if (c[i] == cln && i != s)
      ++cls;
    else {
      if (!cln && cls > 2) {
        for (; cls > 138; cls -= 138)
          w(32754);
        if (cls > 2) {
          w(cls > 10 ? cls - 11 << 5 | 28690 : cls - 3 << 5 | 12305);
          cls = 0;
        }
      } else if (cls > 3) {
        w(cln), --cls;
        for (; cls > 6; cls -= 6)
          w(8304);
        if (cls > 2)
          w(cls - 3 << 5 | 8208), cls = 0;
      }
      while (cls--)
        w(cln);
      cls = 1;
      cln = c[i];
    }
  }
  return { c: cl.subarray(0, cli), n: s };
};
var clen = function(cf, cl) {
  var l = 0;
  for (var i = 0; i < cl.length; ++i)
    l += cf[i] * cl[i];
  return l;
};
var wfblk = function(out2, pos, dat) {
  var s = dat.length;
  var o = shft(pos + 2);
  out2[o] = s & 255;
  out2[o + 1] = s >> 8;
  out2[o + 2] = out2[o] ^ 255;
  out2[o + 3] = out2[o + 1] ^ 255;
  for (var i = 0; i < s; ++i)
    out2[o + i + 4] = dat[i];
  return (o + 4 + s) * 8;
};
var wblk = function(dat, out2, final, syms, lf, df, eb, li, bs, bl, p) {
  wbits(out2, p++, final);
  ++lf[256];
  var _a2 = hTree(lf, 15), dlt = _a2.t, mlb = _a2.l;
  var _b2 = hTree(df, 15), ddt = _b2.t, mdb = _b2.l;
  var _c = lc(dlt), lclt = _c.c, nlc = _c.n;
  var _d = lc(ddt), lcdt = _d.c, ndc = _d.n;
  var lcfreq = new u16(19);
  for (var i = 0; i < lclt.length; ++i)
    ++lcfreq[lclt[i] & 31];
  for (var i = 0; i < lcdt.length; ++i)
    ++lcfreq[lcdt[i] & 31];
  var _e = hTree(lcfreq, 7), lct = _e.t, mlcb = _e.l;
  var nlcc = 19;
  for (; nlcc > 4 && !lct[clim[nlcc - 1]]; --nlcc)
    ;
  var flen = bl + 5 << 3;
  var ftlen = clen(lf, flt) + clen(df, fdt) + eb;
  var dtlen = clen(lf, dlt) + clen(df, ddt) + eb + 14 + 3 * nlcc + clen(lcfreq, lct) + 2 * lcfreq[16] + 3 * lcfreq[17] + 7 * lcfreq[18];
  if (bs >= 0 && flen <= ftlen && flen <= dtlen)
    return wfblk(out2, p, dat.subarray(bs, bs + bl));
  var lm, ll, dm, dl;
  wbits(out2, p, 1 + (dtlen < ftlen)), p += 2;
  if (dtlen < ftlen) {
    lm = hMap(dlt, mlb, 0), ll = dlt, dm = hMap(ddt, mdb, 0), dl = ddt;
    var llm = hMap(lct, mlcb, 0);
    wbits(out2, p, nlc - 257);
    wbits(out2, p + 5, ndc - 1);
    wbits(out2, p + 10, nlcc - 4);
    p += 14;
    for (var i = 0; i < nlcc; ++i)
      wbits(out2, p + 3 * i, lct[clim[i]]);
    p += 3 * nlcc;
    var lcts = [lclt, lcdt];
    for (var it = 0; it < 2; ++it) {
      var clct = lcts[it];
      for (var i = 0; i < clct.length; ++i) {
        var len = clct[i] & 31;
        wbits(out2, p, llm[len]), p += lct[len];
        if (len > 15)
          wbits(out2, p, clct[i] >> 5 & 127), p += clct[i] >> 12;
      }
    }
  } else {
    lm = flm, ll = flt, dm = fdm, dl = fdt;
  }
  for (var i = 0; i < li; ++i) {
    var sym = syms[i];
    if (sym > 255) {
      var len = sym >> 18 & 31;
      wbits16(out2, p, lm[len + 257]), p += ll[len + 257];
      if (len > 7)
        wbits(out2, p, sym >> 23 & 31), p += fleb[len];
      var dst = sym & 31;
      wbits16(out2, p, dm[dst]), p += dl[dst];
      if (dst > 3)
        wbits16(out2, p, sym >> 5 & 8191), p += fdeb[dst];
    } else {
      wbits16(out2, p, lm[sym]), p += ll[sym];
    }
  }
  wbits16(out2, p, lm[256]);
  return p + ll[256];
};
var deo = /* @__PURE__ */ new i32([65540, 131080, 131088, 131104, 262176, 1048704, 1048832, 2114560, 2117632]);
var et = /* @__PURE__ */ new u8(0);
var dflt = function(dat, lvl, plvl, pre, post, st) {
  var s = st.z || dat.length;
  var o = new u8(pre + s + 5 * (1 + Math.ceil(s / 7e3)) + post);
  var w = o.subarray(pre, o.length - post);
  var lst = st.l;
  var pos = (st.r || 0) & 7;
  if (lvl) {
    if (pos)
      w[0] = st.r >> 3;
    var opt = deo[lvl - 1];
    var n = opt >> 13, c = opt & 8191;
    var msk_1 = (1 << plvl) - 1;
    var prev2 = st.p || new u16(32768), head = st.h || new u16(msk_1 + 1);
    var bs1_1 = Math.ceil(plvl / 3), bs2_1 = 2 * bs1_1;
    var hsh = function(i2) {
      return (dat[i2] ^ dat[i2 + 1] << bs1_1 ^ dat[i2 + 2] << bs2_1) & msk_1;
    };
    var syms = new i32(25e3);
    var lf = new u16(288), df = new u16(32);
    var lc_1 = 0, eb = 0, i = st.i || 0, li = 0, wi = st.w || 0, bs = 0;
    for (; i + 2 < s; ++i) {
      var hv = hsh(i);
      var imod = i & 32767, pimod = head[hv];
      prev2[imod] = pimod;
      head[hv] = imod;
      if (wi <= i) {
        var rem = s - i;
        if ((lc_1 > 7e3 || li > 24576) && (rem > 423 || !lst)) {
          pos = wblk(dat, w, 0, syms, lf, df, eb, li, bs, i - bs, pos);
          li = lc_1 = eb = 0, bs = i;
          for (var j = 0; j < 286; ++j)
            lf[j] = 0;
          for (var j = 0; j < 30; ++j)
            df[j] = 0;
        }
        var l = 2, d = 0, ch_1 = c, dif = imod - pimod & 32767;
        if (rem > 2 && hv == hsh(i - dif)) {
          var maxn = Math.min(n, rem) - 1;
          var maxd = Math.min(32767, i);
          var ml = Math.min(258, rem);
          while (dif <= maxd && --ch_1 && imod != pimod) {
            if (dat[i + l] == dat[i + l - dif]) {
              var nl = 0;
              for (; nl < ml && dat[i + nl] == dat[i + nl - dif]; ++nl)
                ;
              if (nl > l) {
                l = nl, d = dif;
                if (nl > maxn)
                  break;
                var mmd = Math.min(dif, nl - 2);
                var md = 0;
                for (var j = 0; j < mmd; ++j) {
                  var ti = i - dif + j & 32767;
                  var pti = prev2[ti];
                  var cd = ti - pti & 32767;
                  if (cd > md)
                    md = cd, pimod = ti;
                }
              }
            }
            imod = pimod, pimod = prev2[imod];
            dif += imod - pimod & 32767;
          }
        }
        if (d) {
          syms[li++] = 268435456 | revfl[l] << 18 | revfd[d];
          var lin = revfl[l] & 31, din = revfd[d] & 31;
          eb += fleb[lin] + fdeb[din];
          ++lf[257 + lin];
          ++df[din];
          wi = i + l;
          ++lc_1;
        } else {
          syms[li++] = dat[i];
          ++lf[dat[i]];
        }
      }
    }
    for (i = Math.max(i, wi); i < s; ++i) {
      syms[li++] = dat[i];
      ++lf[dat[i]];
    }
    pos = wblk(dat, w, lst, syms, lf, df, eb, li, bs, i - bs, pos);
    if (!lst) {
      st.r = pos & 7 | w[pos / 8 | 0] << 3;
      pos -= 7;
      st.h = head, st.p = prev2, st.i = i, st.w = wi;
    }
  } else {
    for (var i = st.w || 0; i < s + lst; i += 65535) {
      var e = i + 65535;
      if (e >= s) {
        w[pos / 8 | 0] = lst;
        e = s;
      }
      pos = wfblk(w, pos + 1, dat.subarray(i, e));
    }
    st.i = s;
  }
  return slc(o, 0, pre + shft(pos) + post);
};
var crct = /* @__PURE__ */ function() {
  var t = new Int32Array(256);
  for (var i = 0; i < 256; ++i) {
    var c = i, k = 9;
    while (--k)
      c = (c & 1 && -306674912) ^ c >>> 1;
    t[i] = c;
  }
  return t;
}();
var crc = function() {
  var c = -1;
  return {
    p: function(d) {
      var cr = c;
      for (var i = 0; i < d.length; ++i)
        cr = crct[cr & 255 ^ d[i]] ^ cr >>> 8;
      c = cr;
    },
    d: function() {
      return ~c;
    }
  };
};
var dopt = function(dat, opt, pre, post, st) {
  if (!st) {
    st = { l: 1 };
    if (opt.dictionary) {
      var dict = opt.dictionary.subarray(-32768);
      var newDat = new u8(dict.length + dat.length);
      newDat.set(dict);
      newDat.set(dat, dict.length);
      dat = newDat;
      st.w = dict.length;
    }
  }
  return dflt(dat, opt.level == null ? 6 : opt.level, opt.mem == null ? st.l ? Math.ceil(Math.max(8, Math.min(13, Math.log(dat.length))) * 1.5) : 20 : 12 + opt.mem, pre, post, st);
};
var mrg = function(a, b) {
  var o = {};
  for (var k in a)
    o[k] = a[k];
  for (var k in b)
    o[k] = b[k];
  return o;
};
var b2 = function(d, b) {
  return d[b] | d[b + 1] << 8;
};
var b4 = function(d, b) {
  return (d[b] | d[b + 1] << 8 | d[b + 2] << 16 | d[b + 3] << 24) >>> 0;
};
var b8 = function(d, b) {
  return b4(d, b) + b4(d, b + 4) * 4294967296;
};
var wbytes = function(d, b, v) {
  for (; v; ++b)
    d[b] = v, v >>>= 8;
};
function deflateSync(data, opts) {
  return dopt(data, opts || {}, 0, 0);
}
function inflateSync(data, opts) {
  return inflt(data, { i: 2 }, opts && opts.out, opts && opts.dictionary);
}
var fltn = function(d, p, t, o) {
  for (var k in d) {
    var val = d[k], n = p + k, op = o;
    if (Array.isArray(val))
      op = mrg(o, val[1]), val = val[0];
    if (val instanceof u8)
      t[n] = [val, op];
    else {
      t[n += "/"] = [new u8(0), op];
      fltn(val, n, t, o);
    }
  }
};
var te = typeof TextEncoder != "undefined" && /* @__PURE__ */ new TextEncoder();
var td = typeof TextDecoder != "undefined" && /* @__PURE__ */ new TextDecoder();
var tds = 0;
try {
  td.decode(et, { stream: true });
  tds = 1;
} catch (e) {
}
var dutf8 = function(d) {
  for (var r = "", i = 0; ; ) {
    var c = d[i++];
    var eb = (c > 127) + (c > 223) + (c > 239);
    if (i + eb > d.length)
      return { s: r, r: slc(d, i - 1) };
    if (!eb)
      r += String.fromCharCode(c);
    else if (eb == 3) {
      c = ((c & 15) << 18 | (d[i++] & 63) << 12 | (d[i++] & 63) << 6 | d[i++] & 63) - 65536, r += String.fromCharCode(55296 | c >> 10, 56320 | c & 1023);
    } else if (eb & 1)
      r += String.fromCharCode((c & 31) << 6 | d[i++] & 63);
    else
      r += String.fromCharCode((c & 15) << 12 | (d[i++] & 63) << 6 | d[i++] & 63);
  }
};
function strToU8(str, latin1) {
  if (latin1) {
    var ar_1 = new u8(str.length);
    for (var i = 0; i < str.length; ++i)
      ar_1[i] = str.charCodeAt(i);
    return ar_1;
  }
  if (te)
    return te.encode(str);
  var l = str.length;
  var ar = new u8(str.length + (str.length >> 1));
  var ai = 0;
  var w = function(v) {
    ar[ai++] = v;
  };
  for (var i = 0; i < l; ++i) {
    if (ai + 5 > ar.length) {
      var n = new u8(ai + 8 + (l - i << 1));
      n.set(ar);
      ar = n;
    }
    var c = str.charCodeAt(i);
    if (c < 128 || latin1)
      w(c);
    else if (c < 2048)
      w(192 | c >> 6), w(128 | c & 63);
    else if (c > 55295 && c < 57344)
      c = 65536 + (c & 1023 << 10) | str.charCodeAt(++i) & 1023, w(240 | c >> 18), w(128 | c >> 12 & 63), w(128 | c >> 6 & 63), w(128 | c & 63);
    else
      w(224 | c >> 12), w(128 | c >> 6 & 63), w(128 | c & 63);
  }
  return slc(ar, 0, ai);
}
function strFromU8(dat, latin1) {
  if (latin1) {
    var r = "";
    for (var i = 0; i < dat.length; i += 16384)
      r += String.fromCharCode.apply(null, dat.subarray(i, i + 16384));
    return r;
  } else if (td) {
    return td.decode(dat);
  } else {
    var _a2 = dutf8(dat), s = _a2.s, r = _a2.r;
    if (r.length)
      err(8);
    return s;
  }
}
var slzh = function(d, b) {
  return b + 30 + b2(d, b + 26) + b2(d, b + 28);
};
var zh = function(d, b, z) {
  var fnl = b2(d, b + 28), fn = strFromU8(d.subarray(b + 46, b + 46 + fnl), !(b2(d, b + 8) & 2048)), es = b + 46 + fnl, bs = b4(d, b + 20);
  var _a2 = z && bs == 4294967295 ? z64e(d, es) : [bs, b4(d, b + 24), b4(d, b + 42)], sc = _a2[0], su = _a2[1], off = _a2[2];
  return [b2(d, b + 10), sc, su, fn, es + b2(d, b + 30) + b2(d, b + 32), off];
};
var z64e = function(d, b) {
  for (; b2(d, b) != 1; b += 4 + b2(d, b + 2))
    ;
  return [b8(d, b + 12), b8(d, b + 4), b8(d, b + 20)];
};
var exfl = function(ex) {
  var le = 0;
  if (ex) {
    for (var k in ex) {
      var l = ex[k].length;
      if (l > 65535)
        err(9);
      le += l + 4;
    }
  }
  return le;
};
var wzh = function(d, b, f, fn, u, c, ce, co) {
  var fl2 = fn.length, ex = f.extra, col = co && co.length;
  var exl = exfl(ex);
  wbytes(d, b, ce != null ? 33639248 : 67324752), b += 4;
  if (ce != null)
    d[b++] = 20, d[b++] = f.os;
  d[b] = 20, b += 2;
  d[b++] = f.flag << 1 | (c < 0 && 8), d[b++] = u && 8;
  d[b++] = f.compression & 255, d[b++] = f.compression >> 8;
  var dt = new Date(f.mtime == null ? Date.now() : f.mtime), y = dt.getFullYear() - 1980;
  if (y < 0 || y > 119)
    err(10);
  wbytes(d, b, y << 25 | dt.getMonth() + 1 << 21 | dt.getDate() << 16 | dt.getHours() << 11 | dt.getMinutes() << 5 | dt.getSeconds() >> 1), b += 4;
  if (c != -1) {
    wbytes(d, b, f.crc);
    wbytes(d, b + 4, c < 0 ? -c - 2 : c);
    wbytes(d, b + 8, f.size);
  }
  wbytes(d, b + 12, fl2);
  wbytes(d, b + 14, exl), b += 16;
  if (ce != null) {
    wbytes(d, b, col);
    wbytes(d, b + 6, f.attrs);
    wbytes(d, b + 10, ce), b += 14;
  }
  d.set(fn, b);
  b += fl2;
  if (exl) {
    for (var k in ex) {
      var exf = ex[k], l = exf.length;
      wbytes(d, b, +k);
      wbytes(d, b + 2, l);
      d.set(exf, b + 4), b += 4 + l;
    }
  }
  if (col)
    d.set(co, b), b += col;
  return b;
};
var wzf = function(o, b, c, d, e) {
  wbytes(o, b, 101010256);
  wbytes(o, b + 8, c);
  wbytes(o, b + 10, c);
  wbytes(o, b + 12, d);
  wbytes(o, b + 16, e);
};
function zipSync(data, opts) {
  if (!opts)
    opts = {};
  var r = {};
  var files = [];
  fltn(data, "", r, opts);
  var o = 0;
  var tot = 0;
  for (var fn in r) {
    var _a2 = r[fn], file = _a2[0], p = _a2[1];
    var compression = p.level == 0 ? 0 : 8;
    var f = strToU8(fn), s = f.length;
    var com = p.comment, m = com && strToU8(com), ms = m && m.length;
    var exl = exfl(p.extra);
    if (s > 65535)
      err(11);
    var d = compression ? deflateSync(file, p) : file, l = d.length;
    var c = crc();
    c.p(file);
    files.push(mrg(p, {
      size: file.length,
      crc: c.d(),
      c: d,
      f,
      m,
      u: s != fn.length || m && com.length != ms,
      o,
      compression
    }));
    o += 30 + s + exl + l;
    tot += 76 + 2 * (s + exl) + (ms || 0) + l;
  }
  var out2 = new u8(tot + 22), oe = o, cdl = tot - o;
  for (var i = 0; i < files.length; ++i) {
    var f = files[i];
    wzh(out2, f.o, f, f.f, f.u, f.c.length);
    var badd = 30 + f.f.length + exfl(f.extra);
    out2.set(f.c, f.o + badd);
    wzh(out2, o, f, f.f, f.u, f.c.length, f.o, f.m), o += 16 + badd + (f.m ? f.m.length : 0);
  }
  wzf(out2, o, files.length, cdl, oe);
  return out2;
}
function unzipSync(data, opts) {
  var files = {};
  var e = data.length - 22;
  for (; b4(data, e) != 101010256; --e) {
    if (!e || data.length - e > 65558)
      err(13);
  }
  ;
  var c = b2(data, e + 8);
  if (!c)
    return {};
  var o = b4(data, e + 16);
  var z = o == 4294967295 || c == 65535;
  if (z) {
    var ze = b4(data, e - 12);
    z = b4(data, ze) == 101075792;
    if (z) {
      c = b4(data, ze + 32);
      o = b4(data, ze + 48);
    }
  }
  var fltr = opts && opts.filter;
  for (var i = 0; i < c; ++i) {
    var _a2 = zh(data, o, z), c_2 = _a2[0], sc = _a2[1], su = _a2[2], fn = _a2[3], no = _a2[4], off = _a2[5], b = slzh(data, off);
    o = no;
    if (!fltr || fltr({
      name: fn,
      size: sc,
      originalSize: su,
      compression: c_2
    })) {
      if (!c_2)
        files[fn] = slc(data, b, b + sc);
      else if (c_2 == 8)
        files[fn] = inflateSync(data.subarray(b, b + sc), { out: new u8(su) });
      else
        err(14, "unknown compression type " + c_2);
    }
  }
  return files;
}

// packages/core/src/package.ts
var PLUGIN_MANIFEST_FILE = "easyserver.plugin.json";
var MAX_ZIP_BYTES = 50 * 1024 * 1024 - 1024;
var MAX_PLUGIN_FILE = 25 * 1024 * 1024;
var MAX_PLUGIN_TOTAL = 100 * 1024 * 1024;
var MAX_ENTRIES = 5e3;
var MAX_ICON = 256 * 1024;
var ICON_TYPES = { svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };
var PackageError = class extends Error {
  constructor(problems) {
    super(problems.length === 1 ? problems[0] : `${problems.length} problems:
${problems.map((p) => `• ${p}`).join("\n")}`);
    this.problems = problems;
    this.name = "PackageError";
  }
};
var JUNK = /(^|\/)(__MACOSX|\.git|\.DS_Store|Thumbs\.db|desktop\.ini)(\/|$)/i;
function decode(bytes) {
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\uFEFF/, "");
}
function readPluginZip(bytes) {
  if (bytes.length > MAX_ZIP_BYTES) throw new PackageError(["The zip is larger than 50 MB."]);
  if (bytes[0] !== 80 || bytes[1] !== 75) throw new PackageError(["This isn't a zip file."]);
  let raw;
  let total = 0;
  let count = 0;
  try {
    raw = unzipSync(bytes, {
      filter: (f) => {
        if (f.name.endsWith("/") || JUNK.test(f.name.replace(/\\/g, "/"))) return false;
        total += f.originalSize;
        if (++count > MAX_ENTRIES) throw new PackageError([`The zip has more than ${MAX_ENTRIES} files.`]);
        if (f.originalSize > MAX_PLUGIN_FILE) throw new PackageError([`${f.name} is larger than 25 MB. Download big files with an install step instead of shipping them.`]);
        if (total > MAX_PLUGIN_TOTAL) throw new PackageError(["The zip unpacks to more than 100 MB."]);
        return true;
      }
    });
  } catch (e) {
    if (e instanceof PackageError) throw e;
    throw new PackageError([`The zip is damaged or uses an unsupported format (${e?.message ?? e}).`]);
  }
  const all = {};
  for (const [name, data] of Object.entries(raw)) all[name.replace(/\\/g, "/").replace(/^\.\//, "")] = data;
  for (const name of Object.keys(all)) {
    if (name.startsWith("/") || /^[a-zA-Z]:/.test(name) || name.split("/").includes("..")) throw new PackageError([`The zip contains an unsafe path: ${name}`]);
  }
  const manifests = Object.keys(all).filter((n) => n === PLUGIN_MANIFEST_FILE || n.endsWith("/" + PLUGIN_MANIFEST_FILE));
  if (!manifests.length) throw new PackageError([`${PLUGIN_MANIFEST_FILE} is missing. It must be at the top of the zip or inside its only folder.`]);
  const depth = (n) => n.split("/").length;
  const top = Math.min(...manifests.map(depth));
  const best = manifests.filter((n) => depth(n) === top);
  if (best.length > 1) throw new PackageError([`The zip holds more than one app (${best.map((n) => n.split("/").slice(-2)[0]).join(", ")}). Zip one app at a time.`]);
  const prefix = best[0].slice(0, -PLUGIN_MANIFEST_FILE.length);
  const files = {};
  for (const [name, data] of Object.entries(all)) if (name.startsWith(prefix)) files[name.slice(prefix.length)] = data;
  return readPluginFiles(files);
}
function readPluginFiles(all) {
  const source = all[PLUGIN_MANIFEST_FILE];
  if (!source) throw new PackageError([`${PLUGIN_MANIFEST_FILE} is missing.`]);
  if (source.length > 256 * 1024) throw new PackageError([`${PLUGIN_MANIFEST_FILE} is larger than 256 KB.`]);
  let text;
  let json;
  try {
    text = decode(source);
    json = JSON.parse(text);
  } catch (e) {
    throw new PackageError([`${PLUGIN_MANIFEST_FILE} isn't valid JSON: ${e?.message ?? e}. Comments and trailing commas aren't allowed.`]);
  }
  const { errors, warnings } = checkPlugin(json, all);
  if (errors.length) throw new PackageError(errors);
  const manifest = json;
  const files = {};
  for (const f of manifest.files) files[f] = all[f];
  return { manifest, manifestText: text, files, warnings };
}
function makePluginZip(all) {
  const pkg = readPluginFiles(all);
  const zip = zipSync({ [PLUGIN_MANIFEST_FILE]: all[PLUGIN_MANIFEST_FILE], ...pkg.files }, { level: 9 });
  if (zip.length > MAX_ZIP_BYTES) throw new PackageError(["The zip is larger than 50 MB."]);
  return zip;
}
function iconDataUrl(name, bytes) {
  const mime = ICON_TYPES[name.split(".").pop()?.toLowerCase() ?? ""];
  if (!mime || bytes.length > MAX_ICON) return null;
  let bin = "";
  for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return `data:${mime};base64,${btoa(bin)}`;
}
var strings = { list: "string" };
var platform = { enum: PLATFORMS };
var perPlatform = (map) => ({ map, keys: PLATFORMS });
var command = { command: "string", args: strings, env: { map: "string" } };
var runShape = { obj: { ...command, cwd: "string", stop: { obj: { ...command, timeoutSec: "number" }, need: ["command"] } }, need: ["command"] };
var folder = { label: "string", root: "string", description: "string", accept: strings, maxFileMB: "number", download: "boolean" };
var MANIFEST = {
  need: ["schema", "id", "name", "version", "developer", "description", "category", "icon", "platforms", "files", "run"],
  obj: {
    schema: { enum: [1] },
    id: "string",
    name: "string",
    version: "string",
    developer: "string",
    subtitle: "string",
    description: "string",
    category: { enum: Object.keys(CATEGORIES) },
    icon: "string",
    platforms: { list: platform },
    files: strings,
    requires: {
      list: {
        need: ["id", "label", "candidates"],
        obj: {
          id: "string",
          label: "string",
          candidates: perPlatform({ list: { obj: { path: "string", vars: { map: "string" } }, need: ["path"] } }),
          install: perPlatform({ list: { or: ["string", { obj: command, need: ["command"] }] } }),
          hint: "string",
          refresh: "boolean"
        }
      }
    },
    settings: {
      list: {
        need: ["key", "label", "type", "default"],
        obj: {
          key: "string",
          label: "string",
          type: { enum: SETTING_TYPES },
          default: "any",
          description: "string",
          placeholder: "string",
          group: "string",
          options: { list: { obj: { label: "string", value: "string" }, need: ["label", "value"] } },
          min: "number",
          max: "number",
          step: "number",
          unit: "string",
          rows: "number",
          pattern: "string",
          patternHint: "string",
          required: "boolean",
          maxItems: "number",
          accept: strings,
          maxFileMB: "number",
          visibleIf: { obj: { key: "string", equals: { or: ["string", "number", "boolean"] } }, need: ["key", "equals"] },
          restart: "boolean"
        }
      }
    },
    templates: { list: { obj: { src: "string", dest: "string", into: { enum: ["runtime", "data"] } }, need: ["src", "dest"] } },
    seed: { list: { obj: { src: "string", dest: "string" }, need: ["src", "dest"] } },
    run: runShape,
    platformRun: perPlatform(runShape),
    health: { obj: { type: { enum: ["http", "tcp"] }, target: "string", intervalSec: "number" }, need: ["type", "target"] },
    logs: { list: { obj: { id: "string", label: "string", path: "string" }, need: ["id", "label", "path"] } },
    links: { list: { obj: { label: "string", url: "string" }, need: ["label", "url"] } },
    actions: {
      list: {
        need: ["id", "label", "command"],
        obj: {
          ...command,
          id: "string",
          label: "string",
          description: "string",
          platforms: { list: platform },
          background: "boolean",
          timeoutSec: "number",
          confirm: "string",
          destructive: "boolean"
        }
      }
    },
    folders: { list: { obj: { id: "string", ...folder }, need: ["id", "label", "root"] } },
    content: { obj: folder, need: ["label", "root"] }
  }
};
var kind = (v) => v === null ? "null" : Array.isArray(v) ? "a list" : typeof v === "object" ? "an object" : `a ${typeof v}`;
var article = (s) => `a ${s}`;
function checkShape(v, s, at, errors, warnings) {
  const where = at || "the manifest";
  if (s === "any") return;
  if (typeof s === "string") {
    if (typeof v !== s || s === "number" && !Number.isFinite(v)) errors.push(`${where} must be ${article(s)}, not ${kind(v)}`);
    return;
  }
  if ("enum" in s) {
    if (!s.enum.includes(v)) errors.push(`${where} must be ${s.enum.length === 1 ? "" : "one of "}${s.enum.join(", ")}, not ${JSON.stringify(v)}`);
    return;
  }
  if ("or" in s) {
    const tries = s.or.map((o) => {
      const e = [];
      const w = [];
      checkShape(v, o, at, e, w);
      return { e, w };
    });
    const hit = tries.find((t) => !t.e.length);
    if (hit) warnings.push(...hit.w);
    else errors.push(...tries[v && typeof v === "object" ? tries.length - 1 : 0].e);
    return;
  }
  if ("list" in s) {
    if (!Array.isArray(v)) return void errors.push(`${where} must be a list [ … ], not ${kind(v)}`);
    v.forEach((x, i) => checkShape(x, s.list, `${at}[${i}]`, errors, warnings));
    return;
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return void errors.push(`${where} must be an object { … }, not ${kind(v)}`);
  if ("map" in s) {
    for (const [k, x] of Object.entries(v)) {
      if (s.keys && !s.keys.includes(k)) errors.push(`${where}.${k} isn't a platform; use ${s.keys.join(", ")}`);
      else checkShape(x, s.map, `${at}.${k}`, errors, warnings);
    }
    return;
  }
  for (const k of s.need ?? []) if (v[k] === void 0) errors.push(`${at ? at + "." : ""}${k} is missing`);
  for (const [k, x] of Object.entries(v)) {
    const path6 = at ? `${at}.${k}` : k;
    if (!Object.prototype.hasOwnProperty.call(s.obj, k)) warnings.push(`${path6} isn't a known key and is ignored`);
    else if (x !== void 0) checkShape(x, s.obj[k], path6, errors, warnings);
  }
}
var FILTERS = ["json", "lines", "space", "quote"];
var SCALARS = ["pluginDir", "runtimeDir", "dataDir", "logsDir", "platform", "arch", "isWin", "isMac", "isLinux", "isArm", "isX64", "host", "hostname", "home"];
function checkTemplate(text, at, scope, errors) {
  const stack = [];
  const variable = (name, filter) => {
    const [root, ...rest] = name.split(".");
    const key = rest.join(".");
    const bad = (why) => void errors.push(`${at}: {{${name}}} ${why}`);
    if (root === "else") return bad("isn't supported; use {{#unless …}}…{{/unless}} for the other case");
    if (root === "this") return stack.some((x) => x.tag === "each") ? void 0 : bad("only works inside {{#each …}}");
    if (scope.only && !scope.only.includes(root)) return bad(`isn't available here; only ${scope.only.join(", ")} are`);
    if (scope.extra?.includes(root) && !key) return;
    if (SCALARS.includes(root)) return key ? bad(`has no part named "${key}"`) : void 0;
    if (root === "env") return key ? void 0 : bad("needs a variable name, e.g. {{env.PATH}}");
    if ((root === "settings" || root === "files" || root === "bin") && !key) return filter === "json" ? void 0 : bad(`needs a name, e.g. {{${root}.name}}`);
    if (root === "settings") return scope.settings.has(key) ? void 0 : bad('has no matching entry in "settings"');
    if (root === "files") return scope.settings.get(key)?.type === "file" ? void 0 : bad('has no matching setting of type "file"');
    if (root === "bin") return scope.bins.has(key) ? void 0 : bad('has no matching entry in "requires" (a requirement can only use ones listed before it)');
    if (root === "req") {
      const vars = scope.bins.get(rest[0]);
      if (!vars) return bad('has no matching entry in "requires"');
      return rest.length === 2 && vars.has(rest[1]) ? void 0 : bad(`isn't defined in "vars" of any candidate of "${rest[0]}"`);
    }
    bad("isn't a known variable");
  };
  for (const m of text.matchAll(/\{\{([^{}]*)\}\}/g)) {
    const inner = m[1];
    const open2 = inner.match(/^#(if|unless)\s+([\w.]+)(?:=([\w.:-]+))?$/) ?? inner.match(/^#(each)\s+([\w.]+)$/);
    const close = inner.match(/^\/(if|unless|each)$/);
    const value = inner.match(/^\s*([\w.]+)\s*(?:\|\s*(\w+))?\s*$/);
    if (open2) {
      variable(open2[2]);
      if (open2[1] === "each") {
        const type = open2[2].startsWith("settings.") ? scope.settings.get(open2[2].slice(9))?.type : void 0;
        if (type !== "list" && type !== "multiselect") errors.push(`${at}: {{#each ${open2[2]}}} needs a setting of type "list" or "multiselect"`);
      }
      stack.push({ tag: open2[1] });
    } else if (close) {
      const last = stack.pop();
      if (last?.tag !== close[1]) {
        errors.push(`${at}: {{/${close[1]}}} doesn't match ${last ? `the open {{#${last.tag}}}` : "any open block"}`);
        return;
      }
    } else if (value) {
      variable(value[1], value[2]);
      if (value[2] && !FILTERS.includes(value[2])) errors.push(`${at}: filter "|${value[2]}" doesn't exist; use ${FILTERS.join(", ")}`);
    } else if (!scope.file || /^\s*[#/]\s*(if|unless|each|else)\b/.test(inner)) {
      errors.push(`${at}: {{${inner}}} isn't valid template syntax`);
    }
  }
  for (const s of stack) errors.push(`${at}: {{#${s.tag} …}} is never closed with {{/${s.tag}}}`);
}
var NODE_MODULES = "assert async_hooks buffer child_process cluster console constants crypto dgram diagnostics_channel dns domain events fs http http2 https inspector module net os path perf_hooks process punycode querystring readline repl stream string_decoder sys timers tls trace_events tty url util v8 vm wasi worker_threads zlib".split(
  " "
);
function checkScript(file, all, listed, seen, errors, warnings) {
  if (seen.has(file)) return;
  seen.add(file);
  let src;
  try {
    src = decode(all[file]);
  } catch {
    return void errors.push(`${file} isn't UTF-8 text`);
  }
  const specs = /* @__PURE__ */ new Set();
  for (const m of src.matchAll(/^[ \t]*(?:import|export)\b[^;'"]*?\bfrom\s*['"]([^'"\n]+)['"]/gm)) specs.add(m[1]);
  for (const m of src.matchAll(/^[ \t]*import\s*['"]([^'"\n]+)['"]/gm)) specs.add(m[1]);
  for (const s of specs) {
    if (s.startsWith("./") || s.startsWith("../")) {
      const parts = file.split("/").slice(0, -1);
      for (const seg of s.split("/")) {
        if (seg === "..") parts.pop();
        else if (seg !== ".") parts.push(seg);
      }
      const target = parts.join("/");
      if (!listed.has(target)) errors.push(`${file} imports "${s}", but ${target} isn't listed in "files"`);
      else if (all[target] && /\.(mjs|js)$/.test(target)) checkScript(target, all, listed, seen, errors, warnings);
    } else if (!NODE_MODULES.includes(s.replace(/^node:/, "").split("/")[0])) {
      errors.push(`${file} imports "${s}". Scripts can only import Node's built-in modules and files shipped with the app`);
    }
  }
  if (/\brequire\s*\(/.test(src) && !/createRequire/.test(src)) warnings.push(`${file} calls require(), which doesn't exist in .mjs files; use import`);
}
var SCRIPT_REF = /^\{\{(pluginDir|runtimeDir|dataDir)\}\}\/([^{}]+)$/;
function checkPlugin(m, all) {
  const errors = [];
  const warnings = [];
  checkShape(m, MANIFEST, "", errors, warnings);
  if (errors.length) return { errors, warnings };
  const base = validateManifest(m);
  if (!base.ok) errors.push(...base.errors);
  const man = m;
  const listed = new Set(man.files);
  for (const f of listed) if (!all[f]) errors.push(`"files" lists ${f}, but it isn't in the zip`);
  for (const f of Object.keys(all)) {
    if (f !== PLUGIN_MANIFEST_FILE && !listed.has(f) && !/(^|\/)(README|LICENSE|CHANGELOG)[^/]*$/i.test(f)) warnings.push(`${f} isn't listed in "files", so it won't be installed`);
  }
  const ext = man.icon.split(".").pop()?.toLowerCase() ?? "";
  if (!ICON_TYPES[ext]) errors.push("icon must be an .svg, .png, .jpg or .webp file");
  else if (all[man.icon]?.length > MAX_ICON) errors.push("icon must be smaller than 256 KB");
  const unique = (list, name) => {
    const seen = /* @__PURE__ */ new Set();
    for (const x of list ?? []) {
      if (seen.has(x.id)) errors.push(`${name} has two entries with the id "${x.id}"`);
      seen.add(x.id);
    }
  };
  unique(man.requires, "requires");
  unique(man.actions, "actions");
  unique(man.folders, "folders");
  unique(man.logs, "logs");
  for (const l of man.logs ?? []) {
    if (["process", "install", "actions"].includes(l.id)) errors.push(`logs id "${l.id}" is reserved; EasyServer already shows that log`);
    if (!l.path.startsWith("{{")) errors.push(`logs.${l.id}.path must start with {{logsDir}}, {{dataDir}} or {{runtimeDir}}`);
  }
  const settings = new Map((man.settings ?? []).map((s) => [s.key, s]));
  for (const s of settings.values()) {
    const want = s.type === "boolean" ? "boolean" : ["number", "port", "slider"].includes(s.type) ? "number" : ["list", "multiselect"].includes(s.type) ? "list" : "string";
    const got = Array.isArray(s.default) ? "list" : typeof s.default;
    if (got !== want) {
      errors.push(`settings.${s.key}.default must be a ${want} for type "${s.type}", not ${kind(s.default)}`);
      continue;
    }
    if (s.type === "file" && s.default !== "") errors.push(`settings.${s.key}.default must be "" for type "file"; people upload the file`);
    for (const x of s.accept ?? []) if (!x.startsWith(".")) errors.push(`settings.${s.key}.accept: "${x}" must start with a dot, e.g. ".pem"`);
    try {
      const v = sanitizeSettings({ ...man, settings: [{ ...s, required: false, visibleIf: void 0 }] }, {})[s.key];
      if (want === "number" && v !== s.default) warnings.push(`settings.${s.key}.default ${s.default} becomes ${v}, because values snap to multiples of step (${s.step})`);
    } catch (e) {
      errors.push(`settings.${s.key}.default isn't valid: ${e.message}`);
    }
    if (s.type === "port" && Number(s.default) < 1024) warnings.push(`settings.${s.key}.default ${s.default} is below 1024 and needs admin rights on macOS and Linux`);
    if (s.visibleIf) {
      const other = settings.get(s.visibleIf.key);
      if (other && typeof s.visibleIf.equals !== typeof other.default) errors.push(`settings.${s.key}.visibleIf.equals must be a ${typeof other.default}, like the value of "${other.key}"`);
    }
  }
  for (const f of [...man.folders ?? [], ...man.content ? [{ id: "content", ...man.content }] : []]) {
    if (f.id.startsWith("setting.")) errors.push(`folders id "${f.id}" is reserved`);
    for (const x of f.accept ?? []) if (!x.startsWith(".")) errors.push(`folders.${f.id}.accept: "${x}" must start with a dot, e.g. ".html"`);
    if (/^\{\{\w+\}\}\/?$/.test(f.root)) errors.push(`folders.${f.id}.root must be a folder inside ${f.root.replace(/\/$/, "")}, e.g. ${f.root.replace(/\/$/, "")}/${f.id}`);
  }
  const bins = /* @__PURE__ */ new Map();
  const tpl = (text, at, extra = {}) => text !== void 0 && checkTemplate(text, at, { settings, bins, ...extra }, errors);
  const scripts = /* @__PURE__ */ new Set();
  const cmd = (c, at) => {
    tpl(c.command, `${at}.command`);
    (c.args ?? []).forEach((a, i) => tpl(a, `${at}.args[${i}]`));
    for (const [k, v] of Object.entries(c.env ?? {})) tpl(v, `${at}.env.${k}`);
    if (c.command === "@node") {
      const ref = c.args?.[0]?.match(SCRIPT_REF);
      if (!c.args?.length) errors.push(`${at}: "@node" needs a script as its first argument, e.g. "{{pluginDir}}/scripts/main.mjs"`);
      else if (!ref) warnings.push(`${at}: couldn't check which script "@node" runs (${c.args[0]})`);
      else if (ref[1] === "pluginDir") {
        if (!listed.has(ref[2])) errors.push(`${at} runs ${ref[2]}, but it isn't listed in "files"`);
        else if (!/\.mjs$/.test(ref[2])) errors.push(`${at} runs ${ref[2]}; scripts must be ES modules named .mjs`);
        else if (all[ref[2]]) checkScript(ref[2], all, listed, scripts, errors, warnings);
      }
    } else if (/\s/.test(c.command.replace(/\{\{[^{}]*\}\}/g, "")) && !/[\\/]/.test(c.command)) {
      errors.push(`${at}.command "${c.command}" must be one program; put its arguments in "args"`);
    } else if (!c.command.includes("{{") && !/[\\/]/.test(c.command)) {
      warnings.push(`${at}.command "${c.command}" is only found if it's on the server's PATH; add it to "requires" and use {{bin.<id>}}`);
    }
  };
  for (const r of man.requires ?? []) {
    const at = `requires.${r.id}`;
    for (const p of man.platforms) if (!r.candidates[p]?.length) errors.push(`${at}.candidates.${p} is missing, so the app can't start on ${p}. Add it, or remove ${p} from "platforms"`);
    const vars = /* @__PURE__ */ new Set();
    for (const [p, list] of Object.entries(r.candidates)) {
      list.forEach((c, i) => {
        tpl(c.path, `${at}.candidates.${p}[${i}].path`);
        if (c.path.startsWith("~")) errors.push(`${at}.candidates.${p}[${i}].path can't use "~"; use {{home}}`);
        else if (!/^(\{\{|\/|[a-zA-Z]:|@path:)/.test(c.path)) errors.push(`${at}.candidates.${p}[${i}].path "${c.path}" must be a full path, or "@path:${c.path}" to search PATH`);
        for (const [k, v] of Object.entries(c.vars ?? {})) {
          vars.add(k);
          tpl(v, `${at}.candidates.${p}[${i}].vars.${k}`, { extra: ["match", "matchDir"] });
        }
      });
    }
    for (const [p, list] of Object.entries(r.install ?? {})) {
      list.forEach((s, i) => typeof s === "string" ? tpl(s, `${at}.install.${p}[${i}]`) : cmd(s, `${at}.install.${p}[${i}]`));
    }
    bins.set(r.id, vars);
  }
  const run = (r, at) => {
    cmd(r, at);
    tpl(r.cwd, `${at}.cwd`);
    if (r.cwd && !/^\{\{(runtimeDir|dataDir|logsDir|pluginDir)\}\}/.test(r.cwd)) errors.push(`${at}.cwd must start with {{runtimeDir}}, {{dataDir}}, {{logsDir}} or {{pluginDir}}`);
    if (r.stop) cmd(r.stop, `${at}.stop`);
  };
  run(man.run, "run");
  for (const [p, r] of Object.entries(man.platformRun ?? {})) run(r, `platformRun.${p}`);
  for (const a of man.actions ?? []) {
    cmd(a, `actions.${a.id}`);
    if (!a.background && (a.timeoutSec ?? 0) > 600) warnings.push(`actions.${a.id}.timeoutSec is capped at 600 unless "background" is true`);
    if (a.destructive && !a.confirm) warnings.push(`actions.${a.id} is destructive but has no "confirm" text`);
  }
  if (man.health) {
    const { type, target } = man.health;
    tpl(target, "health.target");
    if (type === "http" && !/^https?:\/\//.test(target)) errors.push('health.target must start with http:// for type "http"');
    if (type === "tcp" && (/\/\//.test(target) || !/:[^:]+$/.test(target))) errors.push('health.target must look like 127.0.0.1:{{settings.port}} for type "tcp"');
  }
  for (const l of man.logs ?? []) tpl(l.path, `logs.${l.id}.path`);
  for (const l of man.links ?? []) {
    tpl(l.url, `links "${l.label}"`, { only: ["host", "hostname", "settings"] });
    if (/\/\/(localhost|127\.0\.0\.1)\b/.test(l.url)) warnings.push(`links "${l.label}" points at localhost, which only opens on the server itself; use {{host}}`);
  }
  for (const f of man.folders ?? []) tpl(f.root, `folders.${f.id}.root`);
  if (man.content) tpl(man.content.root, "content.root");
  for (const t of man.templates ?? []) {
    if (!all[t.src]) continue;
    try {
      tpl(decode(all[t.src]), t.src, { file: true });
    } catch {
      errors.push(`${t.src} is a template, so it must be UTF-8 text`);
    }
  }
  const walk = (v) => {
    if (typeof v === "string") {
      for (const x of v.matchAll(/\{\{pluginDir\}\}\/([\w./-]+)/g)) {
        const p = x[1].replace(/\/$/, "");
        if (!listed.has(p) && ![...listed].some((f) => f.startsWith(p + "/"))) errors.push(`{{pluginDir}}/${p} isn't listed in "files"`);
      }
    } else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(m);
  return { errors: [...new Set(errors)], warnings: [...new Set(warnings)] };
}

// packages/core/src/github.ts
function parseGithubUrl(input) {
  const url = new URL(input.trim());
  const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  const strip = (segs) => {
    if (segs.length && segs[segs.length - 1] === MANIFEST_FILE) segs = segs.slice(0, -1);
    return segs.join("/");
  };
  if (url.hostname === "raw.githubusercontent.com") {
    if (parts.length < 3) throw new Error("Incomplete raw.githubusercontent.com URL");
    const [owner2, repo2, ref2, ...rest2] = parts;
    return { owner: owner2, repo: repo2, ref: ref2, dir: strip(rest2) };
  }
  if (url.hostname !== "github.com" && url.hostname !== "www.github.com") throw new Error("Only GitHub URLs are supported");
  if (parts.length < 2) throw new Error("GitHub URL must include owner and repository");
  const [owner, rawRepo, kind2, ref, ...rest] = parts;
  const repo = rawRepo.replace(/\.git$/, "");
  if (!kind2) return { owner, repo, ref: "HEAD", dir: "" };
  if ((kind2 === "tree" || kind2 === "blob") && ref) return { owner, repo, ref, dir: strip(rest) };
  throw new Error("Unrecognised GitHub URL");
}
var SAFE = /^[A-Za-z0-9._\-/]+$/;
function rawUrl(loc, file) {
  if (!SAFE.test(file) || file.split("/").includes("..")) throw new Error(`Unsafe file path: ${file}`);
  const enc = (s) => s.split("/").map(encodeURIComponent).join("/");
  const path6 = [loc.dir, file].filter(Boolean).join("/");
  return `https://raw.githubusercontent.com/${enc(loc.owner)}/${enc(loc.repo)}/${enc(loc.ref)}/${enc(path6)}`;
}
var manifestUrl = (loc) => rawUrl(loc, MANIFEST_FILE);

// packages/core/src/crypto.ts
var subtle = () => {
  const c = globalThis.crypto;
  if (!c?.subtle) throw new Error("WebCrypto is not available");
  return c.subtle;
};
var ECDH = { name: "ECDH", namedCurve: "P-256" };
var INFO = new TextEncoder().encode("easyserver-transfer-v1");
var buf = (u) => u;
async function deriveAesKey(priv, pub, salt, usage) {
  const bits2 = await subtle().deriveBits({ name: "ECDH", public: pub }, priv, 256);
  const hk = await subtle().importKey("raw", bits2, "HKDF", false, ["deriveKey"]);
  return subtle().deriveKey({ name: "HKDF", hash: "SHA-256", salt: buf(salt), info: buf(INFO) }, hk, { name: "AES-GCM", length: 256 }, false, [usage]);
}
var aad = (serverId, path6) => new TextEncoder().encode(`${serverId}
${path6}`);
function toB64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(s);
}
function fromB64(b64) {
  const s = atob(b64);
  const out2 = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out2[i] = s.charCodeAt(i);
  return out2;
}
async function sha256Hex(data) {
  const h = new Uint8Array(await subtle().digest("SHA-256", buf(data)));
  return Array.from(h, (b) => b.toString(16).padStart(2, "0")).join("");
}
async function seal(serverPublicJwk, serverId, path6, plain) {
  const c = globalThis.crypto;
  const serverPub = await subtle().importKey("jwk", serverPublicJwk, ECDH, false, []);
  const eph = await subtle().generateKey(ECDH, true, ["deriveBits"]);
  const iv = c.getRandomValues(new Uint8Array(12));
  const salt = c.getRandomValues(new Uint8Array(16));
  const key = await deriveAesKey(eph.privateKey, serverPub, salt, "encrypt");
  const ct = await subtle().encrypt({ name: "AES-GCM", iv: buf(iv), additionalData: buf(aad(serverId, path6)) }, key, buf(plain));
  return {
    epk: await subtle().exportKey("jwk", eph.publicKey),
    iv: toB64(iv),
    salt: toB64(salt),
    sha256: await sha256Hex(plain),
    ciphertext: new Uint8Array(ct)
  };
}
async function open(serverPrivateJwk, serverId, path6, sealed, ciphertext) {
  const priv = await subtle().importKey("jwk", serverPrivateJwk, ECDH, false, ["deriveBits"]);
  const epk = await subtle().importKey("jwk", sealed.epk, ECDH, false, []);
  const key = await deriveAesKey(priv, epk, fromB64(sealed.salt), "decrypt");
  const plain = new Uint8Array(
    await subtle().decrypt({ name: "AES-GCM", iv: buf(fromB64(sealed.iv)), additionalData: buf(aad(serverId, path6)) }, key, buf(ciphertext))
  );
  if (await sha256Hex(plain) !== sealed.sha256) throw new Error("Checksum mismatch");
  return plain;
}

// packages/core/src/updates.ts
var UPDATE_MODES = [
  { value: "startup", label: "When It Opens", ms: 0 },
  { value: "1h", label: "Every Hour", ms: 36e5 },
  { value: "6h", label: "Every 6 Hours", ms: 6 * 36e5 },
  { value: "24h", label: "Every Day", ms: 24 * 36e5 },
  { value: "off", label: "Never", ms: 0 }
];

// packages/agent/src/plugins.ts
import fs4 from "node:fs";
import os2 from "node:os";
import path4 from "node:path";
import net from "node:net";
import { spawn, execFile } from "node:child_process";

// packages/agent/src/util.ts
import fs from "node:fs";
import path from "node:path";
function ensureDir(dir, mode = 448) {
  fs.mkdirSync(dir, { recursive: true, mode });
  return dir;
}
function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}
function writeJson(file, value) {
  ensureDir(path.dirname(file));
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 384 });
  fs.renameSync(tmp, file);
}
function safeJoin(root, rel) {
  const clean = rel.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!clean || clean.split("/").some((s) => s === ".." || s === "")) throw new Error(`Invalid path: ${rel}`);
  const full = path.resolve(root, clean);
  const base = path.resolve(root);
  if (full !== base && !full.startsWith(base + path.sep)) throw new Error(`Path escapes its folder: ${rel}`);
  return full;
}
function tailFile(file, lines, maxBytes = 256 * 1024) {
  if (!fs.existsSync(file)) return [];
  const { size } = fs.statSync(file);
  const start = Math.max(0, size - maxBytes);
  const fd2 = fs.openSync(file, "r");
  try {
    const buf2 = Buffer.alloc(size - start);
    fs.readSync(fd2, buf2, 0, buf2.length, start);
    const all = buf2.toString("utf8").split(/\r?\n/);
    if (start > 0) all.shift();
    if (all.length && all[all.length - 1] === "") all.pop();
    return all.slice(-lines);
  } finally {
    fs.closeSync(fd2);
  }
}
function render(tpl, ctx) {
  const get = (c, key) => key.split(".").reduce((o, k) => o == null ? void 0 : o[k], c);
  const truthy = (v) => Array.isArray(v) ? v.length > 0 : !!v;
  const each = /\{\{#each\s+([\w.]+)\}\}((?:(?!\{\{#each\s)[\s\S])*?)\{\{\/each\}\}/;
  const block = /\{\{#(if|unless)\s+([\w.]+)(?:=([\w.:-]+))?\}\}((?:(?!\{\{#(?:if|unless)\s)[\s\S])*?)\{\{\/\1\}\}/;
  const values = (text, c) => text.replace(/\{\{\s*([\w.]+)\s*(?:\|\s*(\w+))?\s*\}\}/g, (_, k, f) => {
    const v = get(c, k);
    if (f === "json") return JSON.stringify(v ?? null);
    const list = Array.isArray(v) ? v.map(String) : v == null || v === "" ? [] : [String(v)];
    if (f === "lines") return list.join("\n");
    if (f === "space") return list.join(" ");
    if (f === "quote") return list.map((x) => `"${x.replace(/(["\\])/g, "\\$1")}"`).join(" ");
    return v == null ? "" : Array.isArray(v) ? v.join(",") : String(v);
  });
  const pass = (text, c) => {
    let out2 = text;
    for (let guard = 0; guard < 1e3; guard++) {
      const m = out2.match(each);
      if (!m) break;
      const list = get(c, m[1]);
      const body = (Array.isArray(list) ? list : []).map((item) => pass(m[2], { ...c, this: item })).join("");
      out2 = out2.slice(0, m.index) + body + out2.slice(m.index + m[0].length);
    }
    for (let guard = 0; guard < 1e3; guard++) {
      const m = out2.match(block);
      if (!m) break;
      const v = get(c, m[2]);
      const yes = m[3] !== void 0 ? String(v) === m[3] : truthy(v);
      const keep = m[1] === "if" ? yes : !yes;
      out2 = out2.slice(0, m.index) + (keep ? m[4] : "") + out2.slice(m.index + m[0].length);
    }
    return values(out2, c);
  };
  return pass(tpl, ctx);
}
function errMsg(e) {
  if (e instanceof Error) return e.message;
  if (e && typeof e === "object" && "message" in e) return String(e.message);
  return String(e);
}

// packages/agent/src/metrics.ts
import os from "node:os";
var prev = cpuTimes();
function cpuTimes() {
  let idle = 0;
  let total = 0;
  for (const c of os.cpus()) {
    const t = c.times;
    idle += t.idle;
    total += t.user + t.nice + t.sys + t.irq + t.idle;
  }
  return { idle, total };
}
function lanAddress() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list ?? []) if (a.family === "IPv4" && !a.internal) return a.address;
  }
  return "127.0.0.1";
}

// packages/agent/src/update.ts
import crypto from "node:crypto";
import fs2 from "node:fs";
import path2 from "node:path";
var SHIPPED = ".easyserver-files.json";
var MANIFEST2 = "easyserver.plugin.json";
var KEEP = /(^|\/)\.env(\.[^/]*)?$|\.(json|ya?ml|toml|ini|cfg|conf|config|env|properties|xml|plist|txt|csv|pem|key|crt|(db|sqlite3?)(-wal|-shm|-journal)?)$/i;
var NEVER_KEEP = /(^|\/)(package(-lock)?\.json|requirements\.txt|easyserver\.plugin\.json|\.easyserver-files\.json)$/i;
var SKIP_DIRS = /^(node_modules|\.?venv|__pycache__|\.git)$/i;
var sha256 = (file) => crypto.createHash("sha256").update(fs2.readFileSync(file)).digest("hex");
function recordShipped(pkg, files) {
  fs2.writeFileSync(path2.join(pkg, SHIPPED), JSON.stringify(Object.fromEntries(files.map((f) => [f, sha256(path2.join(pkg, f))]))));
}
function carryFiles(oldPkg, newPkg, oldFiles) {
  if (!fs2.existsSync(oldPkg)) return [];
  const shipped = readJson(path2.join(oldPkg, SHIPPED), null);
  const manifest = path2.join(oldPkg, MANIFEST2);
  const installedAt = fs2.existsSync(manifest) ? fs2.statSync(manifest).mtimeMs : 0;
  const untouched = (rel, full) => {
    if (!oldFiles.includes(rel)) return false;
    return shipped?.[rel] ? shipped[rel] === sha256(full) : fs2.statSync(full).mtimeMs <= installedAt + 2e3;
  };
  const kept = [];
  const walk = (dir) => {
    for (const e of fs2.readdirSync(path2.join(oldPkg, dir), { withFileTypes: true })) {
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!SKIP_DIRS.test(e.name)) walk(rel);
        continue;
      }
      const full = path2.join(oldPkg, rel);
      if (!e.isFile() || !KEEP.test(rel) || NEVER_KEEP.test(rel) || untouched(rel, full)) continue;
      const dest = path2.join(newPkg, rel);
      ensureDir(path2.dirname(dest));
      fs2.copyFileSync(full, dest);
      kept.push(rel);
    }
  };
  walk("");
  return kept;
}
function installKey(r, plat, pkg) {
  const steps = JSON.stringify(r?.install?.[plat] ?? null);
  const scripts = [...new Set([...steps.matchAll(/\{\{\s*pluginDir\s*\}\}\/([^"'\s\\{}]+)/g)].map((m) => m[1]))];
  return steps + scripts.map((f) => fs2.existsSync(path2.join(pkg, f)) ? sha256(path2.join(pkg, f)) : "").join();
}
async function moveDir(from, to, ms = 1e4) {
  const until = Date.now() + ms;
  for (; ; ) {
    try {
      return fs2.renameSync(from, to);
    } catch (e) {
      if (!["EBUSY", "EPERM", "EACCES", "ENOTEMPTY"].includes(e?.code)) throw e;
      if (Date.now() > until) throw new Error("Its files are in use by another program. Close it, then try again.");
      await new Promise((r) => setTimeout(r, 250));
    }
  }
}
var removeDir = (dir) => fs2.promises.rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });

// packages/agent/src/runtime.ts
import fs3 from "node:fs";
import path3 from "node:path";
function nodeRuntime() {
  const exe = process.execPath;
  if (process.versions.electron) return { command: exe, prefix: [], env: { ELECTRON_RUN_AS_NODE: "1" } };
  const base = path3.basename(exe).toLowerCase();
  if (process.versions.bun && !/^bun(\.exe)?$/.test(base)) return { command: exe, prefix: ["__run-script"], env: {} };
  return { command: exe, prefix: [], env: {} };
}
function buildCommand(spec, ctx, extraEnv = {}) {
  let command2 = render(spec.command, ctx);
  let args = (spec.args ?? []).map((a) => render(a, ctx)).filter((a) => a !== "");
  const env2 = { ...process.env, ...extraEnv };
  for (const [k, v] of Object.entries(spec.env ?? {})) {
    const val = render(v, ctx);
    if (val !== "") env2[k] = val;
  }
  if (command2 === "@node") {
    const rt = nodeRuntime();
    command2 = rt.command;
    args = [...rt.prefix, ...args];
    Object.assign(env2, rt.env);
  }
  return { command: command2, args, env: env2 };
}
function scriptEnv(ctx) {
  return {
    ES_PLUGIN_DIR: ctx.pluginDir,
    ES_DATA_DIR: ctx.dataDir,
    ES_RUNTIME_DIR: ctx.runtimeDir,
    ES_LOGS_DIR: ctx.logsDir,
    ES_SETTINGS: JSON.stringify(ctx.settings ?? {}),
    ES_FILES: JSON.stringify(ctx.files ?? {}),
    ES_BIN: JSON.stringify(ctx.bin ?? {}),
    ES_HOST: String(ctx.host ?? "")
  };
}
function which(name) {
  const exts = process.platform === "win32" ? (process.env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";").map((e) => e.toLowerCase()) : [""];
  for (const dir of (process.env.PATH ?? "").split(path3.delimiter)) {
    if (!dir) continue;
    for (const ext of ["", ...exts]) {
      const p = path3.join(dir, name + ext);
      try {
        if (fs3.statSync(p).isFile()) return p;
      } catch {
      }
    }
  }
  return null;
}
function resolveCandidate(pattern, ctx) {
  const rendered = render(pattern, ctx).replace(/\\/g, "/");
  if (!rendered) return null;
  if (rendered.startsWith("@path:")) return which(rendered.slice(6))?.replace(/\\/g, "/") ?? null;
  if (!rendered.includes("*")) return fs3.existsSync(rendered) ? rendered : null;
  const parts = rendered.split("/");
  let bases = [parts[0] === "" ? "/" : parts[0] + "/"];
  for (let i = 1; i < parts.length; i++) {
    const seg = parts[i];
    if (!seg) continue;
    const next = [];
    for (const b of bases) {
      if (!seg.includes("*")) {
        const p = path3.posix.join(b, seg);
        if (fs3.existsSync(p)) next.push(p);
        continue;
      }
      const re = new RegExp("^" + seg.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$", "i");
      let names = [];
      try {
        names = fs3.readdirSync(b);
      } catch {
      }
      for (const n of names) if (re.test(n)) next.push(path3.posix.join(b, n));
    }
    bases = next.sort((a, z) => z.localeCompare(a, void 0, { numeric: true }));
    if (!bases.length) return null;
  }
  return bases[0] ?? null;
}

// packages/agent/src/plugins.ts
var PluginManager = class {
  constructor(host) {
    this.host = host;
    this.records = readJson(this.indexFile, {});
    for (const id of Object.keys(this.records)) {
      this.status.set(id, { status: "stopped", detail: null });
      const { pkg } = this.dirs(id);
      if (!fs4.existsSync(pkg + ".old")) continue;
      try {
        const installed = readJson(path4.join(pkg, "easyserver.plugin.json"), null);
        if (installed?.version === this.records[id].manifest.version) fs4.rmSync(pkg + ".old", { recursive: true, force: true });
        else {
          fs4.rmSync(pkg, { recursive: true, force: true });
          fs4.renameSync(pkg + ".old", pkg);
        }
      } catch (e) {
        host.log("warn", `[${id}] couldn't finish an interrupted update: ${errMsg(e)}`);
      }
    }
  }
  records;
  status = /* @__PURE__ */ new Map();
  procs = /* @__PURE__ */ new Map();
  stopping = /* @__PURE__ */ new Set();
  resolved = /* @__PURE__ */ new Map();
  icons = /* @__PURE__ */ new Map();
  healthTimers = /* @__PURE__ */ new Map();
  get indexFile() {
    return path4.join(this.host.home, "plugins.json");
  }
  save() {
    writeJson(this.indexFile, this.records);
  }
  dirs(id) {
    const root = path4.join(this.host.home, "plugins", id);
    return {
      root,
      pkg: path4.join(root, "package"),
      runtime: path4.join(root, "runtime"),
      data: path4.join(root, "data"),
      logs: path4.join(root, "logs")
    };
  }
  list() {
    return Object.entries(this.records).map(([id, record]) => ({ id, record, ...this.status.get(id) }));
  }
  get(id) {
    const record = this.records[id];
    if (!record) throw new Error(`Plugin ${id} is not installed`);
    return { id, record, ...this.status.get(id) };
  }
  setStatus(id, status, detail = null) {
    this.status.set(id, { status, detail });
    this.host.onChange(id);
  }
  // ───────────── Install / uninstall ─────────────
  async install(sourceUrl) {
    if (!await this.host.isApprovedSource(sourceUrl)) throw new Error("This plugin is not listed in the plugin store.");
    const loc = parseGithubUrl(sourceUrl);
    const res = await fetch(manifestUrl(loc), { cache: "no-store" });
    if (!res.ok) throw new Error(`Couldn't download the plugin manifest (HTTP ${res.status}).`);
    const text = await res.text();
    if (text.length > 256 * 1024) throw new Error("Manifest is too large.");
    const v = validateManifest(JSON.parse(text));
    if (!v.ok) throw new Error(`Invalid manifest: ${v.errors.join("; ")}`);
    const m = v.manifest;
    return this.installFiles(m, text, sourceUrl, async (write) => {
      for (const [i, file] of m.files.entries()) {
        this.setStatus(m.id, "installing", `Downloading files ${i + 1}/${m.files.length}`);
        const r = await fetch(rawUrl(loc, file), { cache: "no-store" });
        if (!r.ok) throw new Error(`Couldn't download ${file} (HTTP ${r.status}).`);
        write(file, new Uint8Array(await r.arrayBuffer()));
      }
    });
  }
  /** Installs or updates from a plugin .zip that didn't come from the store. */
  async installZip(bytes) {
    const pkg = readPluginZip(bytes);
    return this.installFiles(pkg.manifest, pkg.manifestText, "", async (write) => {
      for (const [file, data] of Object.entries(pkg.files)) write(file, data);
    });
  }
  /** A client's encrypted .zip upload. */
  async receiveZip(ref) {
    if (!ref?.object?.startsWith(`${this.host.serverId()}/`)) throw new Error("Transfer belongs to another server");
    const cipher = await this.host.takeTransfer(ref.object);
    if (cipher.length > MAX_ZIP_BYTES + 64) throw new Error("The zip is larger than 50 MB.");
    return this.installZip(await open(this.host.privateKey(), this.host.serverId(), ref.path, ref, cipher));
  }
  async installFiles(m, manifestText, sourceUrl, fetchAll) {
    if (!m.platforms.includes(process.platform)) throw new Error(`${m.name} doesn't support ${process.platform}.`);
    if (this.status.get(m.id)?.status === "installing") throw new Error(`${m.name} is already being installed.`);
    const existing = this.records[m.id];
    const before = this.status.get(m.id);
    const d = this.dirs(m.id);
    const staging = d.pkg + ".new";
    const previous = d.pkg + ".old";
    this.status.set(m.id, { status: "installing", detail: "Copying files" });
    if (!existing) {
      this.records[m.id] = { manifest: m, settings: defaultSettings(m), sourceUrl, desired: "stopped", installedAt: (/* @__PURE__ */ new Date()).toISOString() };
    }
    this.host.onChange(m.id);
    let stopped = false;
    let swapped = false;
    try {
      await removeDir(staging);
      ensureDir(staging);
      let total = 0;
      await fetchAll((file, data) => {
        total += data.length;
        if (data.length > MAX_PLUGIN_FILE || total > MAX_PLUGIN_TOTAL) throw new Error("Plugin files are too large.");
        const dest = safeJoin(staging, file);
        ensureDir(path4.dirname(dest));
        fs4.writeFileSync(dest, data);
      });
      fs4.writeFileSync(path4.join(staging, "easyserver.plugin.json"), manifestText);
      recordShipped(staging, m.files);
      const outdated = /* @__PURE__ */ new Set();
      if (existing) {
        stopped = true;
        await this.stop(m.id, false);
        this.setStatus(m.id, "installing", "Replacing the old version");
        const kept = carryFiles(d.pkg, staging, existing.manifest.files);
        if (kept.length) this.host.log("info", `[${m.id}] kept ${kept.join(", ")}`);
        const plat = process.platform;
        for (const r of m.requires ?? []) {
          const old = existing.manifest.requires?.find((x) => x.id === r.id);
          if (r.refresh || installKey(old, plat, d.pkg) !== installKey(r, plat, staging)) outdated.add(r.id);
        }
        await removeDir(previous);
        if (fs4.existsSync(d.pkg)) await moveDir(d.pkg, previous);
        swapped = true;
      }
      await moveDir(staging, d.pkg);
      [d.runtime, d.data, d.logs].forEach((p) => ensureDir(p));
      this.records[m.id] = {
        manifest: m,
        settings: existing ? carrySettings(m, existing.settings) : defaultSettings(m),
        sourceUrl,
        // Read now: Start or Stop may have been pressed while files were downloading.
        desired: existing?.desired ?? "stopped",
        installedAt: existing?.installedAt ?? (/* @__PURE__ */ new Date()).toISOString()
      };
      this.icons.delete(m.id);
      this.resolved.delete(m.id);
      this.setStatus(m.id, "installing", "Checking requirements");
      await this.resolveRequirements(m.id, true, outdated);
      for (const s of m.seed ?? []) {
        const dest = safeJoin(d.data, s.dest);
        if (!fs4.existsSync(dest)) {
          ensureDir(path4.dirname(dest));
          fs4.cpSync(safeJoin(d.pkg, s.src), dest, { recursive: true });
        }
      }
      this.save();
    } catch (e) {
      await removeDir(staging).catch(() => {
      });
      if (!existing) {
        delete this.records[m.id];
        this.save();
        this.status.delete(m.id);
        fs4.rmSync(d.root, { recursive: true, force: true });
        this.host.onChange(m.id, true);
        throw e;
      }
      if (swapped) {
        await removeDir(d.pkg);
        if (fs4.existsSync(previous)) await moveDir(previous, d.pkg);
        this.records[m.id] = existing;
        this.icons.delete(m.id);
        this.resolved.delete(m.id);
      }
      if (stopped) {
        this.setStatus(m.id, "stopped");
        if (existing.desired === "running") this.start(m.id, false).catch((err2) => this.host.log("error", `[${m.id}] ${errMsg(err2)}`));
      } else {
        this.setStatus(m.id, before?.status ?? "stopped", before?.detail ?? null);
      }
      throw new Error(`The update failed, so version ${existing.manifest.version} is still installed. ${errMsg(e)}`);
    }
    await removeDir(previous).catch(() => {
    });
    this.setStatus(m.id, "stopped");
    this.host.log("info", `${existing ? `Updated ${m.name} from ${existing.manifest.version} to` : `Installed ${m.name}`} ${m.version}`);
    if (this.records[m.id].desired === "running") await this.start(m.id);
    return this.get(m.id);
  }
  /** data: URL of the icon for plugins installed from a zip; the store has icons for the rest. */
  iconData(id) {
    const rec = this.records[id];
    if (!rec || rec.sourceUrl) return void 0;
    if (!this.icons.has(id)) {
      try {
        this.icons.set(id, iconDataUrl(rec.manifest.icon, fs4.readFileSync(safeJoin(this.dirs(id).pkg, rec.manifest.icon))));
      } catch {
        return void 0;
      }
    }
    return this.icons.get(id) ?? void 0;
  }
  async uninstall(id, keepData = false) {
    this.get(id);
    await this.stop(id);
    const d = this.dirs(id);
    if (keepData) {
      for (const p of [d.pkg, d.runtime, d.logs]) fs4.rmSync(p, { recursive: true, force: true });
    } else {
      fs4.rmSync(d.root, { recursive: true, force: true });
    }
    delete this.records[id];
    this.status.delete(id);
    this.resolved.delete(id);
    this.icons.delete(id);
    this.save();
    this.host.onChange(id, true);
  }
  // ───────────── Requirements & templates ─────────────
  /** Context without resolved binaries: used to find and install requirements. */
  baseContext(id) {
    const rec = this.records[id];
    const d = this.dirs(id);
    const fwd = (p) => p.replace(/\\/g, "/");
    return {
      pluginDir: fwd(d.pkg),
      runtimeDir: fwd(d.runtime),
      dataDir: fwd(d.data),
      logsDir: fwd(d.logs),
      platform: process.platform,
      arch: process.arch,
      isWin: process.platform === "win32",
      isMac: process.platform === "darwin",
      isLinux: process.platform === "linux",
      isArm: process.arch === "arm64",
      isX64: process.arch === "x64",
      host: lanAddress(),
      hostname: os2.hostname(),
      home: os2.homedir().replace(/\\/g, "/"),
      settings: rec.settings,
      files: this.settingFiles(id),
      env: process.env
    };
  }
  /** `outdated`: requirements whose install steps run again if the app keeps its own copy of the program. */
  async resolveRequirements(id, allowInstall, outdated = /* @__PURE__ */ new Set()) {
    const { manifest: m } = this.records[id];
    const plat = process.platform;
    const out2 = { bin: {}, req: {} };
    for (const r of m.requires ?? []) {
      const ctx = { ...this.baseContext(id), bin: out2.bin, req: out2.req };
      const find = () => {
        for (const c of r.candidates[plat] ?? []) {
          const p = resolveCandidate(c.path, ctx);
          if (p) {
            const vars = {};
            for (const [k, v] of Object.entries(c.vars ?? {})) vars[k] = render(v, { ...ctx, match: p, matchDir: path4.posix.dirname(p) });
            return { path: p, vars };
          }
        }
        return null;
      };
      let hit = find();
      let installLog = "";
      const own = !!hit && path4.resolve(hit.path).startsWith(path4.resolve(this.dirs(id).root) + path4.sep);
      const refresh = own && outdated.has(r.id);
      if ((!hit || refresh) && allowInstall && this.host.installRequirements !== false && r.install?.[plat]?.length) {
        this.setStatus(id, "installing", `${refresh ? "Updating" : "Installing"} ${r.label}`);
        const logFile = path4.join(this.dirs(id).logs, "install.log");
        for (const step of r.install[plat]) {
          const code = await runInstallStep(step, ctx, logFile);
          this.host.log("info", `[${id}] install step exited ${code}`);
          if (code !== 0) {
            if (refresh) throw new Error(`${r.label} couldn't be updated. ${r.hint ?? ""} Installer said: ${tailFile(logFile, 4).join(" ").trim().slice(-400)}`);
            break;
          }
        }
        hit = find();
        if (!hit) installLog = tailFile(logFile, 4).join(" ").trim().slice(-400);
      }
      if (!hit) throw new Error(`${r.label} was not found. ${r.hint ?? ""}${installLog ? ` Installer said: ${installLog}` : ""}`.trim());
      out2.bin[r.id] = hit.path;
      out2.req[r.id] = hit.vars;
    }
    this.resolved.set(id, out2);
    return out2;
  }
  /** Re-runs requirement installs (for an "Update" action or after changing a version setting). */
  async reinstallRequirements(id) {
    this.resolved.delete(id);
    return this.resolveRequirements(id, true);
  }
  async context(id) {
    const res = this.resolved.get(id) ?? await this.resolveRequirements(id, false);
    return { ...this.baseContext(id), bin: res.bin, req: res.req };
  }
  async renderTemplates(id) {
    const { manifest: m } = this.records[id];
    const d = this.dirs(id);
    const ctx = await this.context(id);
    for (const t of m.templates ?? []) {
      const src = fs4.readFileSync(safeJoin(d.pkg, t.src), "utf8");
      const dest = safeJoin(t.into === "data" ? d.data : d.runtime, t.dest);
      ensureDir(path4.dirname(dest));
      fs4.writeFileSync(dest, render(src, ctx));
    }
    return ctx;
  }
  // ───────────── Process lifecycle ─────────────
  async start(id, persist = true) {
    const rec = this.get(id).record;
    if (this.procs.has(id)) return;
    if (persist) {
      rec.desired = "running";
      this.save();
    }
    this.setStatus(id, "starting");
    try {
      const ctx = await this.renderTemplates(id);
      const d = this.dirs(id);
      ensureDir(d.logs);
      const spec = this.runSpec(id);
      const { command: command2, args, env: env2 } = buildCommand(spec, ctx, scriptEnv(ctx));
      const cwd = spec.cwd ? this.insidePlugin(id, render(spec.cwd, ctx)) : d.runtime;
      ensureDir(cwd);
      const out2 = fs4.openSync(path4.join(d.logs, "process.log"), "a");
      const child = spawn(command2, args, {
        cwd,
        env: env2,
        stdio: ["ignore", out2, out2],
        windowsHide: true
      });
      fs4.closeSync(out2);
      this.procs.set(id, child);
      this.host.log("info", `[${id}] started (pid ${child.pid})`);
      child.on("error", (e) => {
        this.procs.delete(id);
        this.setStatus(id, "error", errMsg(e));
      });
      child.on("exit", (code, signal) => {
        this.procs.delete(id);
        this.clearHealth(id);
        if (this.stopping.has(id)) return;
        const tail = tailFile(path4.join(d.logs, "process.log"), 3).join(" ").slice(-300);
        this.host.log("warn", `[${id}] exited (${signal ?? code})`);
        this.setStatus(id, "error", `Stopped unexpectedly (${signal ?? `exit ${code}`}). ${tail}`.trim());
      });
      const ok = await this.waitHealthy(id, 15e3);
      if (!this.procs.has(id)) throw new Error(this.status.get(id)?.detail ?? "Process exited during start");
      this.setStatus(id, "running", ok ? null : "Running, but not answering health checks yet");
      this.scheduleHealth(id);
    } catch (e) {
      const child = this.procs.get(id);
      if (child) await this.kill(id, child);
      this.setStatus(id, "error", errMsg(e));
      throw e;
    }
  }
  async stop(id, persist = true) {
    const rec = this.records[id];
    if (!rec) return;
    if (persist) {
      rec.desired = "stopped";
      this.save();
    }
    const child = this.procs.get(id);
    if (!child) {
      if (this.status.get(id)?.status !== "installing") this.setStatus(id, "stopped");
      return;
    }
    this.setStatus(id, "stopping");
    const spec = this.runSpec(id);
    this.stopping.add(id);
    if (spec.stop) {
      try {
        const ctx = await this.context(id);
        const { command: command2, args, env: env2 } = buildCommand(spec.stop, ctx, scriptEnv(ctx));
        await runLogged(command2, args, env2, this.dirs(id).runtime, path4.join(this.dirs(id).logs, "process.log"), (spec.stop.timeoutSec ?? 60) * 1e3);
      } catch (e) {
        this.host.log("warn", `[${id}] stop command failed: ${errMsg(e)}`);
      }
    }
    if (this.procs.has(id)) await this.kill(id, child);
    else this.stopping.delete(id);
    this.setStatus(id, "stopped");
  }
  /** The run spec for this platform (platformRun overrides run). */
  runSpec(id) {
    const m = this.records[id].manifest;
    return m.platformRun?.[process.platform] ?? m.run;
  }
  /** Resolves a path that must stay inside this plugin's folders. */
  insidePlugin(id, p) {
    const full = path4.resolve(p);
    if (!full.startsWith(path4.resolve(this.dirs(id).root) + path4.sep)) throw new Error(`${p} must be inside the plugin folder`);
    return full;
  }
  async restart(id) {
    await this.stop(id, false);
    await this.start(id);
  }
  async kill(id, child) {
    this.stopping.add(id);
    this.clearHealth(id);
    const exited = new Promise((r) => child.exitCode !== null ? r() : child.once("exit", () => r()));
    if (process.platform === "win32" && child.pid) {
      execFile("taskkill", ["/pid", String(child.pid), "/T", "/F"], () => {
      });
    } else {
      child.kill("SIGTERM");
    }
    const timeout = setTimeout(() => child.kill("SIGKILL"), 1e4);
    await exited;
    clearTimeout(timeout);
    this.procs.delete(id);
    this.stopping.delete(id);
  }
  async stopAll() {
    await Promise.all([...this.procs.keys()].map((id) => this.stop(id, false).catch(() => {
    })));
  }
  /** Ids of plugins whose process is running right now. */
  runningIds() {
    return [...this.procs.keys()];
  }
  /** Starts specific plugins (used to resume after an update). */
  async resume(ids) {
    for (const id of ids) {
      if (this.records[id] && !this.procs.has(id)) this.start(id, false).catch((e) => this.host.log("error", `[${id}] ${errMsg(e)}`));
    }
  }
  async autostart() {
    for (const [id, rec] of Object.entries(this.records)) {
      if (rec.desired === "running") this.start(id, false).catch((e) => this.host.log("error", `[${id}] ${errMsg(e)}`));
    }
  }
  async probe(id) {
    const h = this.records[id]?.manifest.health;
    if (!h) return true;
    const target = render(h.target, await this.context(id));
    try {
      if (h.type === "http") {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 3e3);
        const r = await fetch(target, { signal: ctrl.signal }).finally(() => clearTimeout(t));
        return r.status < 500;
      }
      const [hostPart, port] = target.split(":");
      return await new Promise((res) => {
        const s = net.connect({ host: hostPart || "127.0.0.1", port: Number(port), timeout: 3e3 }, () => {
          s.destroy();
          res(true);
        });
        s.on("error", () => res(false));
        s.on("timeout", () => (s.destroy(), res(false)));
      });
    } catch {
      return false;
    }
  }
  async waitHealthy(id, ms) {
    const until = Date.now() + ms;
    while (Date.now() < until && this.procs.has(id)) {
      if (await this.probe(id)) return true;
      await new Promise((r) => setTimeout(r, 500));
    }
    return false;
  }
  scheduleHealth(id) {
    const h = this.records[id]?.manifest.health;
    if (!h) return;
    const timer = setInterval(async () => {
      if (!this.procs.has(id)) return this.clearHealth(id);
      const ok = await this.probe(id);
      const cur = this.status.get(id);
      const detail = ok ? null : "Not answering health checks";
      if (cur?.status === "running" && cur.detail !== detail) this.setStatus(id, "running", detail);
    }, (h.intervalSec ?? 30) * 1e3);
    this.healthTimers.set(id, timer);
  }
  clearHealth(id) {
    clearInterval(this.healthTimers.get(id));
    this.healthTimers.delete(id);
  }
  // ───────────── Settings, actions, logs ─────────────
  async updateSettings(id, input) {
    const rec = this.get(id).record;
    const next = sanitizeSettings(rec.manifest, { ...rec.settings, ...input });
    const changed = (rec.manifest.settings ?? []).filter((s) => JSON.stringify(next[s.key]) !== JSON.stringify(rec.settings[s.key]));
    rec.settings = next;
    this.save();
    this.host.onChange(id);
    if (this.procs.has(id) && changed.some((s) => s.restart !== false)) await this.restart(id);
    return next;
  }
  async runAction(id, actionId) {
    const rec = this.get(id).record;
    const a = rec.manifest.actions?.find((x) => x.id === actionId);
    if (!a) throw new Error("Unknown action");
    if (a.platforms && !a.platforms.includes(process.platform)) throw new Error(`${a.label} isn't available on this server's platform`);
    const ctx = await this.renderTemplates(id);
    const run = this.runSpec(id);
    const { command: command2, args, env: env2 } = buildCommand({ command: a.command, args: a.args, env: { ...run.env ?? {}, ...a.env ?? {} } }, ctx, scriptEnv(ctx));
    const d = this.dirs(id);
    const log = path4.join(d.logs, "actions.log");
    ensureDir(d.logs);
    fs4.appendFileSync(log, `
── ${(/* @__PURE__ */ new Date()).toISOString()}  ${a.label}
`);
    if (a.background) {
      runLogged(command2, args, env2, d.runtime, log, (a.timeoutSec ?? 6 * 3600) * 1e3).then((code) => fs4.appendFileSync(log, `── ${a.label} finished (exit ${code})
`)).catch((e) => fs4.appendFileSync(log, `── ${a.label} failed: ${errMsg(e)}
`));
      return { code: 0, output: `${a.label} started. Follow it in Logs › Actions.` };
    }
    return await new Promise((res) => {
      execFile(command2, args, { cwd: d.runtime, env: env2, timeout: Math.min(a.timeoutSec ?? 120, 600) * 1e3, maxBuffer: 4 * 1024 * 1024, windowsHide: true }, (err2, so, se) => {
        const output = `${so ?? ""}${se ?? ""}`.trim();
        fs4.appendFileSync(log, output + "\n");
        res({ code: err2 ? err2.code ?? 1 : 0, output: output.slice(-8e3) || (err2 ? errMsg(err2) : "Done.") });
      });
    });
  }
  async logs(id, logId, lines = 200) {
    const rec = this.get(id).record;
    const d = this.dirs(id);
    const builtIn = {
      process: path4.join(d.logs, "process.log"),
      install: path4.join(d.logs, "install.log"),
      actions: path4.join(d.logs, "actions.log")
    };
    let file = builtIn[logId];
    if (!file) {
      const l = rec.manifest.logs?.find((x) => x.id === logId);
      if (!l) throw new Error("Unknown log");
      const p = path4.resolve(render(l.path, await this.context(id)));
      if (!p.startsWith(path4.resolve(d.root) + path4.sep)) throw new Error("Log path must be inside the plugin folder");
      file = p;
    }
    return { lines: tailFile(file, Math.min(Math.max(lines, 1), 2e3)) };
  }
  // ───────────── File transfer folders (every plugin has at least one) ─────────────
  /** Absolute paths of uploaded `file` settings, exposed to templates as {{files.<key>}}. */
  settingFiles(id) {
    const rec = this.records[id];
    const out2 = {};
    for (const f of rec.manifest.settings ?? []) {
      if (f.type === "file" && rec.settings[f.key]) {
        out2[f.key] = path4.join(this.dirs(id).data, "settings", f.key, String(rec.settings[f.key])).replace(/\\/g, "/");
      }
    }
    return out2;
  }
  async folder(id, folderId) {
    const m = this.get(id).record.manifest;
    let spec;
    let single = false;
    if (folderId?.startsWith("setting.")) {
      const f = m.settings?.find((x) => x.type === "file" && settingFolderId(x.key) === folderId);
      if (!f) throw new Error("Unknown file setting");
      spec = { id: folderId, label: f.label, root: `{{dataDir}}/settings/${f.key}`, accept: f.accept, maxFileMB: f.maxFileMB ?? 10 };
      single = true;
    } else {
      const all = pluginFolders(m);
      spec = folderId ? all.find((f) => f.id === folderId) : all[0];
      if (!spec) throw new Error("Unknown folder");
    }
    const root = path4.resolve(render(spec.root, await this.context(id)));
    if (!root.startsWith(path4.resolve(this.dirs(id).root) + path4.sep)) throw new Error("Folder must be inside the plugin folder");
    ensureDir(root, 493);
    return { root, spec, single };
  }
  checkFile(spec, rel, size) {
    const ext = path4.extname(rel).toLowerCase();
    if (spec.accept?.length && !spec.accept.map((a) => a.toLowerCase()).includes(ext)) throw new Error(`${rel}: ${ext || "this"} file type isn't allowed here`);
    const max2 = (spec.maxFileMB ?? 50) * 1024 * 1024;
    if (size > max2 + 64) throw new Error(`${rel} is larger than ${spec.maxFileMB ?? 50} MB`);
  }
  async listFiles(id, folderId) {
    const { root } = await this.folder(id, folderId);
    const files = [];
    const walk = (dir) => {
      for (const ent of fs4.readdirSync(dir, { withFileTypes: true })) {
        if (files.length >= 5e3) return;
        const full = path4.join(dir, ent.name);
        if (ent.isDirectory()) walk(full);
        else if (ent.isFile() && !ent.name.endsWith(".part")) {
          const st = fs4.statSync(full);
          files.push({ path: path4.relative(root, full).replace(/\\/g, "/"), size: st.size, modified: st.mtime.toISOString() });
        }
      }
    };
    walk(root);
    files.sort((a, b) => a.path.localeCompare(b.path));
    return { root, files };
  }
  write(root, rel, data, single) {
    if (single) for (const f of fs4.readdirSync(root)) fs4.rmSync(path4.join(root, f), { recursive: true, force: true });
    const dest = safeJoin(root, rel);
    ensureDir(path4.dirname(dest), 493);
    const tmp = dest + ".part";
    fs4.writeFileSync(tmp, data, { mode: 420 });
    fs4.renameSync(tmp, dest);
  }
  /** Encrypted uploads from a remote client. */
  async receiveFiles(id, refs, folderId) {
    const { root, spec, single } = await this.folder(id, folderId);
    const written = [];
    for (const ref of refs) {
      safeJoin(root, ref.path);
      this.checkFile(spec, ref.path, ref.size);
      if (!ref.object.startsWith(`${this.host.serverId()}/`)) throw new Error("Transfer belongs to another server");
      const cipher = await this.host.takeTransfer(ref.object);
      this.checkFile(spec, ref.path, cipher.length - 16);
      const plain = await open(this.host.privateKey(), this.host.serverId(), ref.path, ref, cipher);
      this.write(root, ref.path, plain, single);
      written.push(ref.path);
    }
    this.host.log("info", `[${id}] received ${written.length} file(s)`);
    return { written };
  }
  /** Local writes from the desktop server app (same machine, so no encryption hop). */
  async writeLocalFiles(id, files, folderId) {
    const { root, spec, single } = await this.folder(id, folderId);
    for (const f of files) {
      safeJoin(root, f.path);
      this.checkFile(spec, f.path, f.data.length);
      this.write(root, f.path, f.data, single);
    }
    return { written: files.map((f) => f.path) };
  }
  /** Reads a file for the desktop server app's Download button. */
  async readFile(id, rel, folderId) {
    const { root, spec } = await this.folder(id, folderId);
    if (spec.download === false) throw new Error("Downloads are turned off for this folder");
    const full = safeJoin(root, rel);
    if (fs4.statSync(full).size > 100 * 1024 * 1024) throw new Error("Files over 100 MB can’t be downloaded from the app");
    return new Uint8Array(fs4.readFileSync(full));
  }
  /** Encrypts a file to the requesting client's one-time key and stages it for download. */
  async sendFile(id, rel, clientKey, folderId) {
    const plain = await this.readFile(id, rel, folderId);
    const sealed = await seal(clientKey, this.host.serverId(), rel, plain);
    const object = await this.host.putTransfer(sealed.ciphertext);
    return { object, size: plain.length, epk: sealed.epk, iv: sealed.iv, salt: sealed.salt, sha256: sealed.sha256, path: rel };
  }
  async deleteFile(id, rel, folderId) {
    const { root } = await this.folder(id, folderId);
    const target = safeJoin(root, rel);
    fs4.rmSync(target, { force: true });
    let dir = path4.dirname(target);
    while (dir !== root && dir.startsWith(root) && fs4.readdirSync(dir).length === 0) {
      fs4.rmdirSync(dir);
      dir = path4.dirname(dir);
    }
    return { deleted: rel };
  }
};
function runLogged(command2, args, env2, cwd, logFile, timeoutMs) {
  ensureDir(path4.dirname(logFile));
  const out2 = fs4.openSync(logFile, "a");
  const child = spawn(command2, args, { cwd, env: env2, stdio: ["ignore", out2, out2], windowsHide: true });
  fs4.closeSync(out2);
  return new Promise((res) => {
    const t = setTimeout(() => {
      if (process.platform === "win32" && child.pid) execFile("taskkill", ["/pid", String(child.pid), "/T", "/F"], () => {
      });
      else child.kill("SIGKILL");
    }, timeoutMs);
    child.on("exit", (code) => (clearTimeout(t), res(code ?? 1)));
    child.on("error", (e) => {
      clearTimeout(t);
      fs4.appendFileSync(logFile, `${errMsg(e)}
`);
      res(1);
    });
  });
}
function runInstallStep(step, ctx, logFile) {
  ensureDir(path4.dirname(logFile));
  if (typeof step === "string") {
    const cmd = render(step, ctx);
    fs4.appendFileSync(logFile, `
$ ${cmd}
`);
    return process.platform === "win32" ? runLogged("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", cmd], process.env, ctx.runtimeDir, logFile, 30 * 6e4) : runLogged("/bin/sh", ["-c", cmd], process.env, ctx.runtimeDir, logFile, 30 * 6e4);
  }
  const { command: command2, args, env: env2 } = buildCommand(step, ctx, scriptEnv(ctx));
  fs4.appendFileSync(logFile, `
$ ${step.command} ${args.join(" ")}
`);
  ensureDir(ctx.runtimeDir);
  return runLogged(command2, args, env2, ctx.runtimeDir, logFile, 30 * 6e4);
}

// scripts/plugin-tool.ts
var HELP = `Checks, packs and tests EasyServer apps. Needs Node 20 or newer; nothing to install.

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
var out = (s = "") => console.log(s);
var Failed = class extends Error {
};
function readFolder(dir) {
  const all = {};
  const walk = (d) => {
    for (const e of fs5.readdirSync(d, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name === ".git" || e.name === ".DS_Store" || e.name.endsWith(".zip")) continue;
      const full = path5.join(d, e.name);
      const rel = path5.relative(dir, full).replace(/\\/g, "/");
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) {
        if (fs5.statSync(full).size > MAX_PLUGIN_FILE) throw new PackageError([`${rel} is larger than 25 MB. Download big files with an install step instead of shipping them.`]);
        all[rel] = new Uint8Array(fs5.readFileSync(full));
      }
    }
  };
  walk(dir);
  if (!all[PLUGIN_MANIFEST_FILE]) throw new PackageError([`${PLUGIN_MANIFEST_FILE} isn't in ${dir}.`]);
  return all;
}
function load(target) {
  if (!target) throw new Failed(HELP);
  if (!fs5.existsSync(target)) throw new Failed(`${target} doesn't exist.`);
  if (fs5.statSync(target).isDirectory()) {
    const all = readFolder(path5.resolve(target));
    return { pkg: readPluginFiles(all), zip: makePluginZip(all) };
  }
  const zip = new Uint8Array(fs5.readFileSync(target));
  return { pkg: readPluginZip(zip), zip };
}
function report(pkg) {
  const m = pkg.manifest;
  out(`OK  ${m.name} ${m.version} (${m.id}) · ${m.files.length} files · ${m.platforms.join(", ")}`);
  for (const w of pkg.warnings) out(`warning  ${w}`);
}
async function test(target, args) {
  const { pkg, zip } = load(target);
  report(pkg);
  const m = pkg.manifest;
  const seconds = Number(args[args.indexOf("--seconds") + 1]) || 5;
  const home = fs5.mkdtempSync(path5.join(os3.tmpdir(), "easyserver-test-"));
  const pm = new PluginManager({
    home,
    log: () => {
    },
    onChange: () => {
    },
    isApprovedSource: async () => false,
    takeTransfer: async () => new Uint8Array(),
    putTransfer: async () => "",
    serverId: () => "test",
    privateKey: () => ({}),
    installRequirements: args.includes("--install")
  });
  const id = m.id;
  const step = (s) => out(`ok  ${s}`);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const running = async (when) => {
    let s = pm.get(id);
    for (let i = 0; i < 60 && s.status === "running" && s.detail; i++) {
      if (await healthy(pm, id)) return out(`warning  ${when}: took more than 15 seconds to answer its health check`);
      await wait(500);
      s = pm.get(id);
    }
    if (s.status !== "running") throw new Failed(`${when}: ${s.status}. ${s.detail ?? ""}`);
    if (s.detail) throw new Failed(`${when}: ${s.detail} (health: ${m.health?.type} ${m.health?.target})`);
  };
  try {
    await pm.installZip(zip).catch((e) => {
      throw new Failed(`Install failed: ${errMsg(e)}${args.includes("--install") ? "" : "\nIf a program is missing, --install runs the app’s own install steps."}`);
    });
    step("installs");
    const settings = {};
    args.forEach((a, i) => {
      if (a !== "--set") return;
      const [k, ...v] = (args[i + 1] ?? "").split("=");
      if (!m.settings?.some((s) => s.key === k)) throw new Failed(`--set: there's no setting called "${k}"`);
      const raw = v.join("=");
      settings[k] = raw.startsWith("[") ? JSON.parse(raw) : raw;
    });
    if (Object.keys(settings).length) await pm.updateSettings(id, settings);
    await pm.start(id);
    await running("After starting");
    step(m.health ? `starts and answers its ${m.health.type} health check` : 'starts (add "health" so EasyServer can tell when it is ready)');
    await wait(seconds * 1e3);
    await running(`After ${seconds} seconds`);
    step(`still running after ${seconds} s`);
    for (const f of pluginFolders(m)) await pm.listFiles(id, f.id);
    step(`folders open: ${pluginFolders(m).map((f) => f.label).join(", ")}`);
    for (const l of m.logs ?? []) await pm.logs(id, l.id);
    for (const a of m.actions ?? []) {
      const why = !args.includes("--actions") ? "use --actions to run it" : a.destructive ? "destructive" : a.platforms && !a.platforms.includes(process.platform) ? "not for this OS" : "";
      if (why) {
        out(`--  action "${a.label}" skipped (${why})`);
        continue;
      }
      const r = await pm.runAction(id, a.id);
      if (r.code !== 0) throw new Failed(`Action "${a.label}" exited with code ${r.code}:
${r.output}`);
      step(`action "${a.label}"`);
    }
    await pm.restart(id);
    await running("After restarting");
    step("restarts");
    await pm.stop(id);
    if (m.health && await healthy(pm, id)) throw new Failed("Stopping left something running: the health check still answers. Forward SIGTERM to child processes, or add run.stop.");
    step("stops cleanly");
    await pm.uninstall(id);
    out(`
PASS  ${m.name} works on ${process.platform}.`);
  } catch (e) {
    for (const log of ["install.log", "process.log", "actions.log"]) {
      const lines = tailFile(path5.join(home, "plugins", id, "logs", log), 30);
      if (lines.length) out(`
── ${log}
${lines.join("\n")}`);
    }
    throw e;
  } finally {
    await pm.stopAll();
    fs5.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
var healthy = (pm, id) => pm.probe(id);
async function main() {
  const [cmd, target, ...rest] = process.argv.slice(2);
  switch (cmd) {
    case "check":
      return report(load(target).pkg);
    case "pack": {
      const { pkg, zip } = load(target);
      report(pkg);
      const file = rest[0] ?? `${pkg.manifest.id}-${pkg.manifest.version}.zip`;
      fs5.writeFileSync(file, zip);
      return out(`Wrote ${file} (${(zip.length / 1024).toFixed(0)} KB). Install it in EasyServer with Plugins › Install from Zip…`);
    }
    case "test":
      return test(target, rest);
    default:
      out(HELP);
      if (cmd && cmd !== "help" && cmd !== "--help") process.exitCode = 1;
  }
}
main().then(
  () => process.exit(process.exitCode ?? 0),
  (e) => {
    if (e instanceof PackageError) {
      console.error(`${e.problems.length} problem${e.problems.length === 1 ? "" : "s"}:`);
      for (const p of e.problems) console.error(`error  ${p}`);
    } else console.error(`FAIL  ${errMsg(e)}`);
    process.exit(1);
  }
);
