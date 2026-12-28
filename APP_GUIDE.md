# EasyServer app development guide

> **For people:** give this whole file to an AI agent and add one line at the end, such as
> *"Build me an app that …"*. It returns a `.zip`. In EasyServer open **Plugins › Install from Zip…**,
> pick the file, press **Install**, then **Start**. If the zip has problems, EasyServer lists them:
> press **Copy Problems** and paste them back to the AI.

Everything below is written for the agent that builds the app. It is the complete specification.
Nothing outside this file is needed.

**Contents**

1. [What you are building](#1-what-you-are-building)
2. [What you must deliver](#2-what-you-must-deliver)
3. [How EasyServer runs an app](#3-how-easyserver-runs-an-app)
4. [Zip format](#4-zip-format)
5. [Manifest reference](#5-manifest-reference)
6. [Settings reference](#6-settings-reference)
7. [Template language](#7-template-language)
8. [Scripts (`@node`)](#8-scripts-node)
9. [Programs the app needs (`requires`)](#9-programs-the-app-needs-requires)
10. [Folders and file transfer](#10-folders-and-file-transfer)
11. [Icon](#11-icon)
12. [Complete example A: a web app with no dependencies](#12-complete-example-a-a-web-app-with-no-dependencies)
13. [Complete example B: wrapping an existing program](#13-complete-example-b-wrapping-an-existing-program)
14. [Recipes](#14-recipes)
15. [Check, pack and test](#15-check-pack-and-test)
16. [Error messages and fixes](#16-error-messages-and-fixes)
17. [Final checklist](#17-final-checklist)

---

## 1. What you are building

EasyServer turns a computer (macOS, Linux or Windows) into a server that people manage from another
device. An **app** (called a *plugin* in the interface and in the file names) is a folder with one
JSON file, `easyserver.plugin.json`, plus the files it lists. EasyServer reads the JSON and does the rest:

- finds or installs the programs the app needs
- draws a settings form and validates what people enter
- writes config files from templates
- starts one long-running process, watches it, and stops it
- shows its logs, links and action buttons
- gives people encrypted upload and download for the app's folders

Your code never runs inside EasyServer. EasyServer only runs the commands you declare, as the user
who runs EasyServer on that computer.

**Choose the simplest approach that works, in this order:**

1. **A JavaScript app with no dependencies.** EasyServer ships a JavaScript runtime, so an `.mjs`
   script using only Node's built-in modules runs on every server with nothing to install. Use this
   for dashboards, small web apps, APIs, bots, watchers, schedulers and converters. See example A.
2. **An existing program** (a web server, database or game server) that EasyServer finds or installs,
   with settings turned into flags or a config file. See example B.
3. **Docker**, when the program is only practical as a container. See the recipes.

## 2. What you must deliver

**If you can create files and run commands:** build the folder, run the checker, packer and test from
[section 15](#15-check-pack-and-test), fix everything they report, and deliver the `.zip`.

**If you can create files but not run commands:** build the folder, go through the
[final checklist](#17-final-checklist), and deliver the `.zip`.

**If you can only write text:** reply with every file in its own code block, each preceded by a line
in exactly this form, starting with the manifest:

    ### FILE: easyserver.plugin.json

After the files, tell the person to save them in one folder with those exact paths and zip the folder.

Always finish with short notes: which ports the app uses, anything the person must install or enter by
hand, and anything that only works on some operating systems. Say plainly what you did not test.

## 3. How EasyServer runs an app

### Folders

Every installed app gets four folders. They differ per server, so never hard-code them.

| Template variable | Environment variable | Purpose | On update | On removal |
| --- | --- | --- | --- | --- |
| `{{pluginDir}}` | `ES_PLUGIN_DIR` | The files from the zip. Read only: never write here | Replaced | Deleted |
| `{{runtimeDir}}` | `ES_RUNTIME_DIR` | Rendered templates, pid files, sockets, caches | Kept | Deleted |
| `{{dataDir}}` | `ES_DATA_DIR` | Everything worth keeping | Kept | Deleted |
| `{{logsDir}}` | `ES_LOGS_DIR` | Log files | Kept | Deleted |

All paths use forward slashes on every system, including Windows, and may contain spaces.

### Install

1. The zip is checked ([section 4](#4-zip-format)). If anything is wrong, nothing is installed.
2. The files listed in `files` are copied to `{{pluginDir}}`. They are not marked executable.
3. Each entry in `requires` is looked up, and its `install` steps run if the program is missing.
4. `seed` files are copied into `{{dataDir}}`, only where the destination doesn't exist yet.
5. The app is now **Stopped**. It does not start by itself; the person presses **Start**.

### Update

Installing a zip whose `id` is already installed is an **update**. **Keep `id` and every setting's `key`
the same between versions**; a new `id` installs a second app, and a renamed key loses its value.

1. The app stops and `{{pluginDir}}` is replaced. Files the new version doesn't ship are gone.
2. `{{dataDir}}`, `{{runtimeDir}}` and `{{logsDir}}` are kept. So are the values of settings the new
   version still has and still accepts; new settings get their default.
3. As a safety net, configuration and database files (`.json`, `.yaml`, `.toml`, `.ini`, `.conf`, `.env`,
   `.txt`, `.csv`, `.db` and similar) that were created or edited in `{{pluginDir}}` are carried over and win over the shipped
   ones. Don't rely on it: write to `{{dataDir}}`.
4. A program the app keeps in its own folders is installed again if its `install` steps, or the scripts
   they run, changed. Set `refresh` on the requirement to do it on every update, for example when it is
   compiled from files in the zip ([section 9](#9-programs-the-app-needs-requires)).
5. It starts again if it was running. If a step before that fails, the old version is put back.

New code must read data written by older versions: add missing keys to old config files instead of
replacing them, and upgrade databases in place.

### Start

1. Every `templates` entry is rendered again with the current settings.
2. `run.command` starts directly (no shell) with `run.args`, in `{{runtimeDir}}` unless `run.cwd` says
   otherwise. Standard input is closed. Standard output and error go to the **Output** log.
3. If there is a `health` check, EasyServer tries it twice a second for up to 15 seconds. The app then
   shows **Running**, with a note if the check hasn't passed yet.
4. **If the process exits for any reason, even with code 0, the app shows an error** with the last
   lines of output. EasyServer does not restart it. The process must stay in the foreground.

### Stop

1. If `run.stop` exists, that command runs first and may take up to `timeoutSec` (default 60).
2. **macOS and Linux:** the process gets `SIGTERM`, then `SIGKILL` after 10 seconds. Only that
   process gets the signal, so a wrapper must pass it on to its children.
3. **Windows:** the whole process tree is ended at once. **`SIGTERM` handlers never run on Windows.**
   Save data as it changes, or use `run.stop` for a clean shutdown.

### Settings changes

Saving settings validates them, stores them and restarts a running app if any changed setting has
`restart` other than `false`. A restart is a full stop and start.

## 4. Zip format

- A standard `.zip` (stored or deflated). No password, no zip64 or multi-part archives.
- `easyserver.plugin.json` is at the top of the zip, **or** the zip has one folder and the manifest is
  directly inside it. Both layouts work.
- One app per zip.

```
my-app.zip
├── easyserver.plugin.json      required, exactly this name
├── icon.svg                    required, any name, listed in "files"
├── scripts/main.mjs
└── templates/app.conf
```

| Limit | Value |
| --- | --- |
| Zip size | 50 MB |
| One file, unpacked | 25 MB |
| All files, unpacked | 100 MB |
| Number of files | 5,000 |
| `easyserver.plugin.json` | 256 KB |
| Icon | 256 KB |

Path rules for every file: relative, `/` as the separator, no `..`, no leading `/`, no drive letters,
no backslashes. Capitalization must match the manifest exactly. Avoid `: * ? " < > |` in names, which Windows
doesn't allow. `__MACOSX`, `.DS_Store`, `.git` and `Thumbs.db` are ignored.

**Only files listed in the manifest's `files` array are installed.** List every script, including ones
imported by other scripts, every template, every seed file and the icon. Folders and wildcards can't be listed.
Don't ship `node_modules`, large binaries or models; download those with an install step.

## 5. Manifest reference

`easyserver.plugin.json` is strict JSON in UTF-8: double quotes, no comments, no trailing commas. Unknown keys are
ignored with a warning, so check spelling. Every value must have exactly the type shown; write
`"8080"` inside `args` and `env`, never `8080`.

### Top level

| Key | Type | Required | Rules |
| --- | --- | --- | --- |
| `schema` | number | yes | Always `1` |
| `id` | string | yes | Lowercase reverse-DNS: `^[a-z0-9]+(\.[a-z0-9-]+)+$`, e.g. `dev.alex.notes`. Never changes between versions. Don't use `dev.easyserver.*` |
| `name` | string | yes | Title Case, ideally under 25 characters |
| `version` | string | yes | `MAJOR.MINOR.PATCH`. Raise it for every new zip |
| `developer` | string | yes | Author's name |
| `subtitle` | string | no | One line under 40 characters |
| `description` | string | yes | 1–4 short paragraphs separated by `\n\n` |
| `category` | string | yes | One of `web-servers`, `computing`, `storage`, `networking`, `developer-tools`, `media`, `games`, `other` |
| `icon` | string | yes | Path of the icon; must also be in `files` |
| `platforms` | string[] | yes | Any of `darwin` (macOS), `linux`, `win32` (Windows). Only list ones that really work |
| `files` | string[] | yes | Every shipped file except the manifest |
| `requires` | object[] | no | [Section 9](#9-programs-the-app-needs-requires) |
| `settings` | object[] | no | [Section 6](#6-settings-reference) |
| `templates` | object[] | no | Below |
| `seed` | object[] | no | Below |
| `run` | object | yes | Below |
| `platformRun` | object | no | Below |
| `health` | object | no | Below. Always add it when the app listens on a port |
| `logs` | object[] | no | Below |
| `links` | object[] | no | Below |
| `actions` | object[] | no | Below |
| `folders` | object[] | no | [Section 10](#10-folders-and-file-transfer) |

### `run`

```json
{
  "command": "@node",
  "args": ["{{pluginDir}}/scripts/main.mjs", "--port", "{{settings.port}}"],
  "env": { "LOG_LEVEL": "{{settings.logLevel}}" },
  "cwd": "{{dataDir}}",
  "stop": { "command": "@node", "args": ["{{pluginDir}}/scripts/stop.mjs"], "timeoutSec": 30 }
}
```

| Key | Type | Required | Rules |
| --- | --- | --- | --- |
| `command` | string | yes | **One program**, not a command line. `"@node"`, `"{{bin.<id>}}"` or a full path |
| `args` | string[] | no | One argument per item. No quoting needed; nothing is split on spaces |
| `env` | object of strings | no | Added to the server's own environment |
| `cwd` | string | no | Starts with one of the four folder variables. Created if missing. Default `{{runtimeDir}}` |
| `stop` | object | no | `command`, `args`, `env`, `timeoutSec` (number, default 60). Its `env` isn't inherited from `run` |

No shell is involved, so `|`, `>`, `&&`, `$VAR`, `~` and `*` have no meaning. An argument or
environment value that renders to an empty string is **dropped**, which is how to make a flag optional:

```json
"args": ["serve", "{{#if settings.verbose}}--verbose{{/if}}"]
```

For an optional flag that takes a value, use one argument with `=` where the program allows it
(`"{{#if settings.name}}--name={{settings.name}}{{/if}}"`), or wrap the flag and the value separately.

### `platformRun`

Replaces `run` completely on the systems listed; nothing is merged. `run` is still required.

```json
"platformRun": { "win32": { "command": "{{bin.tool}}", "args": ["--console"] } }
```

### `templates`

Text files rendered before **every** start and before every action.

| Key | Type | Required | Rules |
| --- | --- | --- | --- |
| `src` | string | yes | Path in the zip; must be in `files`. UTF-8 text only |
| `dest` | string | yes | Relative path to write |
| `into` | string | no | `"runtime"` (default, `{{runtimeDir}}`) or `"data"` (`{{dataDir}}`) |

People's edits to a rendered file are overwritten at the next start. For files people edit, use `seed`.

### `seed`

`[{ "src": "defaults/index.html", "dest": "site/index.html" }]`: copies a shipped file to
`{{dataDir}}/<dest>` at install, once, and never overwrites. No templates are rendered inside it.
Both keys are required strings and `src` must be in `files`.

### `health`

| Key | Type | Required | Rules |
| --- | --- | --- | --- |
| `type` | string | yes | `"http"` or `"tcp"` |
| `target` | string | yes | http: a full URL, `http://127.0.0.1:{{settings.port}}/`. tcp: `127.0.0.1:{{settings.port}}` |
| `intervalSec` | number | no | Seconds between checks while running. Default 30 |

An http check passes on any status below 500 within 3 seconds. Use `127.0.0.1`, and make sure the app
listens there: an app bound only to a LAN address fails its check. Point it at a cheap page.

### `logs`

`[{ "id": "access", "label": "Access Log", "path": "{{logsDir}}/access.log" }]`. All three keys are
required strings. The path must be inside one of the app's folders. `process`, `install` and `actions` are reserved ids: EasyServer
always shows **Output** (everything the process prints), **Actions** and **Install**. If your app just
prints, you need no `logs` at all.

### `links`

`[{ "label": "Open Dashboard", "url": "http://{{host}}:{{settings.port}}/" }]`. Buttons that open in
the person's browser, enabled while the app runs. **Only `{{host}}`, `{{hostname}}` and
`{{settings.<key>}}` work here.** Use `{{host}}` (the server's LAN address), never `localhost`: the
person is usually on another device.

### `actions`

Buttons that run one command.

| Key | Type | Required | Rules |
| --- | --- | --- | --- |
| `id` | string | yes | Starts with a letter; letters, digits, `_`, `-` |
| `label` | string | yes | Button text in Title Case, starting with a verb |
| `command` | string | yes | As in `run` |
| `args` | string[] | no | As in `run` |
| `env` | object | no | Added to `run.env`, which actions inherit |
| `platforms` | string[] | no | Only offer the button on these systems |
| `background` | boolean | no | `true`: the button returns at once and output goes to the **Actions** log |
| `timeoutSec` | number | no | Default 120, maximum 600. Background actions: default 6 hours |
| `confirm` | string | no | Asks this question first |
| `destructive` | boolean | no | Red button. Always add `confirm` too |
| `description` | string | no | For documentation; not shown |

Actions run in `{{runtimeDir}}`, whether or not the app is running. The last 8,000 characters printed are
shown to the person. Exit with code 0 on success and anything else on failure. Print a sentence
saying what happened; an action that prints nothing shows "Done."

## 6. Settings reference

Each entry draws one control. Values reach the app as `{{settings.<key>}}` in templates and commands and as
`ES_SETTINGS` in scripts.

### Keys every type accepts

| Key | Type | Required | Rules |
| --- | --- | --- | --- |
| `key` | string | yes | `^[a-zA-Z][a-zA-Z0-9_]*$`, camelCase, unique |
| `label` | string | yes | Title Case |
| `type` | string | yes | From the table below |
| `default` | see below | yes | **Must match the type exactly** and pass the field's own rules |
| `description` | string | no | One sentence of help |
| `placeholder` | string | no | Grey example text |
| `group` | string | no | Section heading. Put fields of one group next to each other |
| `required` | boolean | no | Saving is refused while empty |
| `visibleIf` | object | no | `{ "key": "otherKey", "equals": value }`; the value has the other setting's type |
| `restart` | boolean | no | Default `true`. `false` if the app picks the change up by itself |

### Types

| `type` | Control | `default` | Value in `ES_SETTINGS` | Extra keys |
| --- | --- | --- | --- | --- |
| `string` | One-line field | `"text"` or `""` | string | `pattern`, `patternHint` |
| `text` | Multi-line field | `"a\nb"` or `""` | string, up to 64,000 characters | `rows`, `pattern`, `patternHint` |
| `password` | Hidden field | `""` | string | `pattern`, `patternHint` |
| `number` | Number field | `10` | number | `min`, `max`, `step`, `unit` |
| `port` | Number field | `8080` | whole number, 1–65535 | `min`, `max` |
| `slider` | Slider | `5` | number | **`min` and `max` required**, `step`, `unit` |
| `boolean` | Switch | `true` / `false` | boolean | |
| `select` | One choice | one option's `value` | string | **`options` required** |
| `multiselect` | Several choices | `["a"]` or `[]` | string[] | **`options` required**, `maxItems` |
| `list` | Editable list | `["a", "b"]` or `[]` | string[] | `pattern` (each item), `patternHint`, `maxItems` |
| `email` | Email field | `""` | string | |
| `url` | Address field | `""` | string starting `http://` or `https://`, or `""` | |
| `path` | Path on the server | `""` | string | `pattern`, `patternHint` |
| `color` | Color picker | `"#3366FF"` | `#RRGGBB`, never empty | |
| `file` | File upload | `""` always | file name, or `""` | `accept`, `maxFileMB` (default 10) |

Details that matter:

- `options` is `[{ "label": "Shown", "value": "stored" }]`. **Values are strings**, even for numbers: `"30"`.
- `step` snaps to multiples counted **from zero**, not from `min`. With `step: 5`, use `min: 5`, not `min: 1`.
- Only `text` can contain line breaks.
- `accept` is a list of extensions with the dot: `[".pem", ".crt"]`.
- For a `file` setting, the uploaded file's full path is `{{files.<key>}}` (and in `ES_FILES`). It is
  empty until someone uploads a file, so guard it with `{{#if files.<key>}}`.
- `pattern` is a JavaScript regular expression. Anchor it with `^…$` and escape backslashes for JSON: `"^\\d+$"`.
- Hidden settings (`visibleIf`) still have values.
- `required` doesn't block the first start. If the app can't work without the value, print what to do
  and exit with code 1; the message is shown to the person.
- Passwords are hidden on screen but stored as plain text and readable by paired devices.

### Example with every type

```json
[
  { "key": "title", "label": "Title", "type": "string", "default": "My Server", "group": "General", "pattern": "^.{1,60}$", "patternHint": "must be 1 to 60 characters" },
  { "key": "welcome", "label": "Welcome Message", "type": "text", "default": "Hello!\nCome in.", "rows": 4, "group": "General" },
  { "key": "accent", "label": "Accent Color", "type": "color", "default": "#3366FF", "group": "General", "restart": false },
  { "key": "port", "label": "Port", "type": "port", "default": 8420, "min": 1024, "group": "Network" },
  { "key": "allowed", "label": "Allowed Hosts", "type": "list", "default": ["example.com"], "pattern": "^[a-z0-9.-]+$", "patternHint": "must be a host name", "maxItems": 50, "group": "Network" },
  { "key": "security", "label": "Sign-In", "type": "select", "default": "off", "options": [{ "label": "Off", "value": "off" }, { "label": "Password", "value": "password" }], "group": "Security" },
  { "key": "password", "label": "Password", "type": "password", "default": "", "required": true, "visibleIf": { "key": "security", "equals": "password" }, "group": "Security" },
  { "key": "certificate", "label": "Certificate", "type": "file", "default": "", "accept": [".pem", ".crt"], "maxFileMB": 1, "group": "Security" },
  { "key": "memory", "label": "Memory Limit", "type": "slider", "default": 512, "min": 128, "max": 4096, "step": 128, "unit": "MB", "group": "Limits" },
  { "key": "timeout", "label": "Timeout", "type": "number", "default": 30, "min": 1, "max": 600, "unit": "seconds", "group": "Limits" },
  { "key": "features", "label": "Features", "type": "multiselect", "default": ["search"], "options": [{ "label": "Search", "value": "search" }, { "label": "Uploads", "value": "uploads" }], "group": "Limits" },
  { "key": "alerts", "label": "Email Alerts To", "type": "email", "default": "", "placeholder": "you@example.com", "group": "Alerts" },
  { "key": "webhook", "label": "Webhook", "type": "url", "default": "", "placeholder": "https://", "group": "Alerts" },
  { "key": "archive", "label": "Archive Folder", "type": "path", "default": "", "description": "Leave empty to use the app's own folder.", "group": "Alerts" },
  { "key": "debug", "label": "Verbose Logging", "type": "boolean", "default": false, "group": "Alerts" }
]
```

## 7. Template language

Used in the manifest strings listed below and inside files named in `templates`. There is no code execution.

| Syntax | Result |
| --- | --- |
| `{{name}}` | The value. Missing values become an empty string. Lists are joined with commas |
| `{{#if name}}…{{/if}}` | Kept when the value is not empty, `false`, `0` or an empty list |
| `{{#unless name}}…{{/unless}}` | The opposite |
| `{{#if name=value}}…{{/if}}` | Kept when the value, as text, equals `value` |
| `{{#each settings.list}}…{{this}}…{{/each}}` | Repeats for each item of a `list` or `multiselect` setting |

A value can have one of four filters, written with a single vertical bar:

```
{{settings.tags|space}}    items joined with spaces
{{settings.tags|lines}}    one item per line
{{settings.tags|quote}}    each item in double quotes, separated by spaces
{{settings.title|json}}    JSON: "text", 5, true, ["a","b"]
```

- **There is no `{{else}}`.** Write `{{#if x}}A{{/if}}{{#unless x}}B{{/unless}}`.
- The value after `=` has no quotes or spaces and only letters, digits, `_`, `.`, `:` and `-`.
- Don't put spaces inside block tags: `{{#if x}}`, not `{{ #if x }}`. Blocks can be nested.
- In JSON or YAML files use `|json`, which adds quotes and escapes them: `"title": {{settings.title|json}}`.
- Other tools' double braces that contain a plain word, such as `{{ name }}`, would be replaced. Don't put
  such files in `templates`; list them only in `files`.

### Variables

| Variable | Value |
| --- | --- |
| `{{pluginDir}}` `{{runtimeDir}}` `{{dataDir}}` `{{logsDir}}` | The app's folders |
| `{{settings.<key>}}` | A setting |
| `{{files.<key>}}` | Full path of a `file` setting's upload, or empty |
| `{{bin.<id>}}` | Path of a program from `requires` |
| `{{req.<id>.<name>}}` | An extra value from that program's `vars` |
| `{{host}}` | The server's LAN IP address |
| `{{hostname}}` | The server's computer name |
| `{{platform}}` | `darwin`, `linux` or `win32` |
| `{{arch}}` | `arm64` or `x64` |
| `{{isMac}}` `{{isLinux}}` `{{isWin}}` `{{isArm}}` `{{isX64}}` | `true` or `false`, for `{{#if}}` |
| `{{home}}` | The user's home folder |
| `{{env.NAME}}` | An environment variable of the server. Letters, digits and `_` only |

### Where templates work

| Place | Variables available |
| --- | --- |
| `run`, `platformRun`, `stop`, `actions`: `command`, `args`, `env`; and `cwd` | All |
| Files in `templates` | All |
| `health.target`, `logs[].path`, `folders[].root` | All |
| `requires[].candidates[].path`, `install` steps | All, but `bin` and `req` only for entries **earlier** in `requires` |
| `requires[].candidates[].vars` | The same, plus `{{match}}` (the program's path) and `{{matchDir}}` (its folder) |
| `links[].url` | Only `host`, `hostname`, `settings` |
| Labels, names, descriptions, `seed` files | None |

## 8. Scripts (`@node`)

`"command": "@node"` runs a script from the zip with EasyServer's built-in JavaScript runtime. The first argument is the
script: `"{{pluginDir}}/scripts/main.mjs"`. Further arguments arrive in `process.argv.slice(2)`.
It works in `run`, `stop`, `actions` and `requires[].install`.

**Rules**

- The file is an ES module and **its name ends in `.mjs`**. Use `import`, not `require`.
- Import only Node's built-in modules (`node:fs`, `node:http`, …) and your own files with a relative
  path and extension (`./lib.mjs`). **No npm packages.**
- The runtime is Node 20 in the desktop app and Bun in the command-line version. Use only what both have:
  global `fetch`, `AbortSignal.timeout`, `structuredClone`, `crypto.randomUUID`. Avoid the global
  `WebSocket`, `node:sqlite`, `node:test`, `navigator` and anything starting with `Bun.`.
- Use plain JavaScript, not TypeScript or JSX.
- Print progress with `console.log`. Never print passwords or tokens.

**Environment variables every process, action and script gets**

| Variable | Value |
| --- | --- |
| `ES_SETTINGS` | JSON object of all settings |
| `ES_FILES` | JSON object: key of each uploaded `file` setting → full path |
| `ES_BIN` | JSON object: id of each `requires` entry → program path |
| `ES_PLUGIN_DIR` `ES_RUNTIME_DIR` `ES_DATA_DIR` `ES_LOGS_DIR` | The app's folders |
| `ES_HOST` | The server's LAN IP address |

**A script that starts another program** must keep running while it does, pass stop signals on, and exit
when it exits. Use this exactly:

```js
import { spawn } from 'node:child_process';

const child = spawn(program, args, { stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true });
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => child.kill(sig));
child.on('error', (e) => { console.error(`Couldn't start ${program}: ${e.message}`); process.exit(1); });
child.on('exit', (code) => process.exit(code ?? 0));
```

Don't start `node` or `process.execPath` as a child to run another of your scripts; import it instead.

**Web servers**

- Listen on `0.0.0.0` when other devices should reach the app; that is almost always the case. Offer
  a setting for `127.0.0.1` if limiting it to the server makes sense.
- Handle the port being taken: `server.on('error', …)`, print a clear message, `process.exit(1)`.
- Anyone on the network can open the page. Add a password setting if the app can change files, run
  commands or show private data. Escape everything people type before putting it into HTML.

**Data**

- Store files in `ES_DATA_DIR`. Create folders with `fs.mkdirSync(dir, { recursive: true })`.
- Write to a temporary file and rename it, so a sudden stop can't leave half a file.

## 9. Programs the app needs (`requires`)

Leave this out if the app only uses `@node`.

```json
{
  "id": "ffmpeg",
  "label": "FFmpeg",
  "candidates": {
    "darwin": [{ "path": "/opt/homebrew/bin/ffmpeg" }, { "path": "/usr/local/bin/ffmpeg" }, { "path": "@path:ffmpeg" }],
    "linux": [{ "path": "/usr/bin/ffmpeg" }, { "path": "@path:ffmpeg" }],
    "win32": [{ "path": "{{env.LOCALAPPDATA}}/Microsoft/WinGet/Links/ffmpeg.exe" }, { "path": "@path:ffmpeg" }]
  },
  "install": {
    "darwin": ["brew install ffmpeg"],
    "linux": ["if command -v apt-get >/dev/null; then sudo -n apt-get install -y ffmpeg; elif command -v dnf >/dev/null; then sudo -n dnf install -y ffmpeg; elif command -v pacman >/dev/null; then sudo -n pacman -S --noconfirm ffmpeg; else exit 1; fi"],
    "win32": ["winget install --id Gyan.FFmpeg -e --silent --accept-package-agreements --accept-source-agreements --disable-interactivity"]
  },
  "hint": "Install FFmpeg (macOS: brew install ffmpeg, Linux: sudo apt install ffmpeg, Windows: winget install Gyan.FFmpeg)."
}
```

| Key | Type | Required | Rules |
| --- | --- | --- | --- |
| `id` | string | yes | `^[a-zA-Z][a-zA-Z0-9_]*$`; used as `{{bin.<id>}}` |
| `label` | string | yes | The program's name |
| `candidates` | object | yes | For **every** platform in `platforms`, at least one `{ "path", "vars" }`. The first path that exists wins |
| `install` | object | no | Per platform, steps to run in order when no candidate exists |
| `hint` | string | no | What to do by hand. Shown when the program still isn't found. Always write one |
| `refresh` | boolean | no | `true` runs the install steps again on every update. Only for a program kept in the app's own folders, e.g. one compiled from files in the zip. The steps must replace the old copy |

**Candidate paths**

- A full path, or one starting with a template variable. `~` doesn't work; use `{{home}}`.
- `*` matches within one folder or file name, and the highest version wins:
  `C:/Program Files/Java/jdk-*/bin/java.exe`.
- `@path:name` searches the server's `PATH`. Put it last. Leave out `.exe`.
- List both Homebrew locations: `/opt/homebrew` (Apple silicon) and `/usr/local` (Intel).
- `{{env.ProgramFiles}}` works on Windows; `ProgramFiles(x86)` can't be written because of the brackets,
  so use `C:/Program Files (x86)/…`.
- `vars` holds extra strings per candidate: `{ "path": "…/bin/tool", "vars": { "share": "{{matchDir}}/../share" } }`
  gives `{{req.tool.share}}`.

**Install steps** are either a string, run by `/bin/sh -c` on macOS and Linux and by Windows
PowerShell 5.1 on Windows, or an object `{ "command", "args", "env" }` run directly like `run`.

- They run without a person present: never prompt. Use `sudo -n`, which fails instead of asking.
- The first step that fails stops the rest. Each step may take 30 minutes. Output goes to the Install log.
- Put quotes around paths: `"{{dataDir}}/bin"` may contain spaces.
- PowerShell 5.1 has no `&&` or `||`; use `;` and `if ($?) { … }`.
- After the steps, the candidates are searched again. If you download a program yourself, save it in
  `{{dataDir}}/bin` and make that path the first candidate. See the recipes.

## 10. Folders and file transfer

Each folder gives people **Upload Files**, **Upload Folder**, **Download** and **Delete**, encrypted end to end.

```json
{ "id": "inbox", "label": "Inbox", "root": "{{dataDir}}/inbox", "description": "Files put here are converted.", "accept": [".jpg", ".png"], "maxFileMB": 50, "download": true }
```

| Key | Type | Required | Rules |
| --- | --- | --- | --- |
| `id` | string | yes | Starts with a letter; letters, digits, `_`, `-` |
| `label` | string | yes | Heading in Title Case |
| `root` | string | yes | A folder **inside** `{{dataDir}}`, `{{runtimeDir}}` or `{{logsDir}}`, never the folder itself |
| `description` | string | no | One sentence under the heading |
| `accept` | string[] | no | Extensions with the dot. Leave out to allow everything |
| `maxFileMB` | number | no | Default 50, which is also the most that can be transferred |
| `download` | boolean | no | `false` hides Download |

Folders are created when needed. An app without `folders` gets one called **Files** at `{{dataDir}}/files`.
Uploads appear whole, never half-written, but they can arrive at any time, so check the
folder regularly instead of only at start. Ignore names ending in `.part`.

## 11. Icon

An SVG (preferred) or PNG, square, listed in `files`. EasyServer rounds the corners.

- Use `viewBox="0 0 256 256"` and fill the whole square with a background, ideally a soft vertical gradient.
- Draw one clear, detailed object that says what the app does. No text.
- Everything is inline: no external images, fonts, scripts or `<foreignObject>`.
- Don't copy another product's logo.

## 12. Complete example A: a web app with no dependencies

A shared notes page. It shows settings, a web server, stored data, a folder, a normal action, a
destructive action and a health check, and it runs on all three systems. Start from this for most apps.

<!-- example:notes -->
### FILE: easyserver.plugin.json
```json
{
  "schema": 1,
  "id": "dev.example.notes",
  "name": "Shared Notes",
  "version": "1.0.0",
  "developer": "Example",
  "subtitle": "A notes page for your network",
  "description": "A simple page where everyone on your network can leave notes.\n\nChoose the title, color and how many notes to keep. Back up all notes to a file you can download.",
  "category": "web-servers",
  "icon": "icon.svg",
  "platforms": ["darwin", "linux", "win32"],
  "files": ["icon.svg", "scripts/server.mjs", "scripts/backup.mjs", "scripts/clear.mjs", "scripts/lib.mjs"],
  "settings": [
    { "key": "title", "label": "Title", "type": "string", "default": "Shared Notes", "required": true, "group": "Page" },
    { "key": "accent", "label": "Accent Color", "type": "color", "default": "#3366FF", "group": "Page" },
    { "key": "limit", "label": "Notes to Keep", "type": "slider", "default": 100, "min": 10, "max": 500, "step": 10, "group": "Page" },
    { "key": "port", "label": "Port", "type": "port", "default": 8420, "min": 1024, "group": "Network" },
    { "key": "bind", "label": "Who Can Connect", "type": "select", "default": "0.0.0.0", "group": "Network",
      "options": [{ "label": "Anyone on My Network", "value": "0.0.0.0" }, { "label": "Only This Computer", "value": "127.0.0.1" }] }
  ],
  "run": { "command": "@node", "args": ["{{pluginDir}}/scripts/server.mjs"] },
  "health": { "type": "http", "target": "http://127.0.0.1:{{settings.port}}/health" },
  "links": [{ "label": "Open Notes", "url": "http://{{host}}:{{settings.port}}/" }],
  "actions": [
    { "id": "backup", "label": "Back Up Notes", "command": "@node", "args": ["{{pluginDir}}/scripts/backup.mjs"] },
    { "id": "clear", "label": "Delete All Notes", "command": "@node", "args": ["{{pluginDir}}/scripts/clear.mjs"],
      "confirm": "Every note is deleted. Backups are kept.", "destructive": true }
  ],
  "folders": [{ "id": "backups", "label": "Backups", "root": "{{dataDir}}/backups", "description": "Created by Back Up Notes.", "accept": [".json"] }]
}
```

### FILE: scripts/lib.mjs
```js
import fs from 'node:fs';
import path from 'node:path';

export const settings = JSON.parse(process.env.ES_SETTINGS || '{}');
export const dataDir = process.env.ES_DATA_DIR;
const file = path.join(dataDir, 'notes.json');

export function loadNotes() {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return []; // first run
  }
}

/** Writes a temporary file and renames it, so a sudden stop can't leave half a file. */
export function saveNotes(notes) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(file + '.tmp', JSON.stringify(notes, null, 2));
  fs.renameSync(file + '.tmp', file);
}
```

### FILE: scripts/server.mjs
```js
import http from 'node:http';
import { loadNotes, saveNotes, settings } from './lib.mjs';

const escape = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function page() {
  const notes = loadNotes()
    .map((n) => `<li><p>${escape(n.text)}</p><time>${escape(new Date(n.at).toLocaleString())}</time></li>`)
    .join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${escape(settings.title)}</title><style>
:root{color-scheme:light dark}body{font:16px/1.5 system-ui,sans-serif;max-width:640px;margin:40px auto;padding:0 16px}
form{display:flex;gap:8px}input{flex:1;font:inherit;padding:8px 10px}
button{font:inherit;padding:8px 16px;border:0;border-radius:8px;background:${settings.accent};color:#fff}
ul{list-style:none;padding:0}li{border-bottom:1px solid #8884;padding:12px 0}p{margin:0;overflow-wrap:anywhere}time{font-size:13px;opacity:.65}
</style></head><body><h1>${escape(settings.title)}</h1>
<form method="post" action="/notes"><input name="text" aria-label="Note" maxlength="2000" required autofocus><button>Add</button></form>
<ul>${notes || '<li>No notes yet.</li>'}</ul></body></html>`;
}

const server = http.createServer((req, res) => {
  if (req.url === '/health') return res.end('ok');
  if (req.method === 'POST' && req.url === '/notes') {
    let body = '';
    req.on('data', (d) => {
      body += d;
      if (body.length > 20_000) req.destroy();
    });
    req.on('end', () => {
      const text = (new URLSearchParams(body).get('text') ?? '').trim();
      if (text) {
        saveNotes([{ text, at: Date.now() }, ...loadNotes()].slice(0, settings.limit));
        console.log(`Note added (${text.length} characters)`);
      }
      res.writeHead(303, { Location: '/' }).end();
    });
    return;
  }
  if (req.url !== '/') return res.writeHead(404).end('Not found');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(page());
});

server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${settings.port} is already in use. Choose another port in Settings.` : e.message);
  process.exit(1);
});
server.listen(settings.port, settings.bind, () => console.log(`Listening on ${settings.bind}:${settings.port}`));

for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => process.exit(0));
```

### FILE: scripts/backup.mjs
```js
import fs from 'node:fs';
import path from 'node:path';
import { dataDir, loadNotes } from './lib.mjs';

const notes = loadNotes();
const dir = path.join(dataDir, 'backups');
const name = `notes-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, name), JSON.stringify(notes, null, 2));
console.log(`Saved ${notes.length} notes to ${name}. Download it from Backups.`);
```

### FILE: scripts/clear.mjs
```js
import { loadNotes, saveNotes } from './lib.mjs';

const count = loadNotes().length;
saveNotes([]);
console.log(`Deleted ${count} notes.`);
```

### FILE: icon.svg
```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFD54A"/><stop offset="1" stop-color="#F5A300"/></linearGradient><linearGradient id="paper" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#F1F1F4"/></linearGradient></defs><rect width="256" height="256" fill="url(#bg)"/><rect x="62" y="54" width="140" height="160" rx="12" fill="#000" opacity=".14"/><path d="M70 46h116a12 12 0 0 1 12 12v106l-40 42H70a12 12 0 0 1-12-12V58a12 12 0 0 1 12-12z" fill="url(#paper)"/><path d="M198 164l-40 42v-30a12 12 0 0 1 12-12z" fill="#D5D6DC"/><g stroke="#A9ABB5" stroke-width="9" stroke-linecap="round"><path d="M82 82h92M82 108h92M82 134h92M82 160h48"/></g></svg>
```
<!-- /example -->

## 13. Complete example B: wrapping an existing program

Publishes a folder with Python. It shows `requires`, `seed`, an uploadable folder, a script in another
language and an action that calls the program directly.

<!-- example:static-site -->
### FILE: easyserver.plugin.json
```json
{
  "schema": 1,
  "id": "dev.example.static-site",
  "name": "Static Site",
  "version": "1.0.0",
  "developer": "Example",
  "subtitle": "Publish a folder as a website",
  "description": "Serves the files in Website Files on your network.\n\nUpload a folder with an index.html and open the link.",
  "category": "web-servers",
  "icon": "icon.svg",
  "platforms": ["darwin", "linux", "win32"],
  "files": ["icon.svg", "scripts/serve.py", "site/index.html"],
  "requires": [
    {
      "id": "python",
      "label": "Python 3",
      "candidates": {
        "darwin": [{ "path": "/opt/homebrew/bin/python3" }, { "path": "/usr/local/bin/python3" }, { "path": "@path:python3" }],
        "linux": [{ "path": "/usr/bin/python3" }, { "path": "@path:python3" }],
        "win32": [{ "path": "{{env.LOCALAPPDATA}}/Programs/Python/Python3*/python.exe" }, { "path": "C:/Program Files/Python3*/python.exe" }, { "path": "@path:python" }]
      },
      "install": {
        "darwin": ["brew install python"],
        "linux": ["if command -v apt-get >/dev/null; then sudo -n apt-get install -y python3; elif command -v dnf >/dev/null; then sudo -n dnf install -y python3; else exit 1; fi"],
        "win32": ["winget install --id Python.Python.3.13 -e --silent --accept-package-agreements --accept-source-agreements --disable-interactivity"]
      },
      "hint": "Install Python 3 from python.org, then install this app again."
    }
  ],
  "settings": [
    { "key": "port", "label": "Port", "type": "port", "default": 8430, "min": 1024, "group": "Network" }
  ],
  "seed": [{ "src": "site/index.html", "dest": "site/index.html" }],
  "run": {
    "command": "{{bin.python}}",
    "args": ["-u", "{{pluginDir}}/scripts/serve.py", "{{settings.port}}", "{{dataDir}}/site"]
  },
  "health": { "type": "tcp", "target": "127.0.0.1:{{settings.port}}" },
  "links": [{ "label": "Open Website", "url": "http://{{host}}:{{settings.port}}/" }],
  "actions": [{ "id": "version", "label": "Show Python Version", "command": "{{bin.python}}", "args": ["--version"] }],
  "folders": [{ "id": "site", "label": "Website Files", "root": "{{dataDir}}/site", "description": "Everything here is published." }]
}
```

### FILE: scripts/serve.py
```python
import functools
import http.server
import os
import socketserver
import sys

port, folder = int(sys.argv[1]), sys.argv[2]


# "python -m http.server" looks up this computer's own name before it listens, which can take
# more than 15 seconds on a Mac. A plain threading server starts at once.
class Server(socketserver.ThreadingTCPServer):
    daemon_threads = True
    allow_reuse_address = os.name != "nt"


handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=folder)
try:
    server = Server(("0.0.0.0", port), handler)
except OSError as error:
    sys.exit(f"Couldn't use port {port}: {error}. Choose another port in Settings.")
print(f"Publishing {folder} on port {port}")
server.serve_forever()
```

### FILE: site/index.html
```html
<!doctype html><html lang="en"><head><meta charset="utf-8"><title>It works</title></head><body><h1>It works.</h1><p>Upload your own files to Website Files.</p></body></html>
```

### FILE: icon.svg
```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#43D17A"/><stop offset="1" stop-color="#16874A"/></linearGradient></defs><rect width="256" height="256" fill="url(#bg)"/><rect x="44" y="66" width="168" height="132" rx="16" fill="#000" opacity=".16"/><rect x="44" y="58" width="168" height="132" rx="16" fill="#fff"/><path d="M44 74a16 16 0 0 1 16-16h136a16 16 0 0 1 16 16v14H44z" fill="#E3E6EA"/><circle cx="62" cy="73" r="5" fill="#FF5F57"/><circle cx="78" cy="73" r="5" fill="#FEBC2E"/><circle cx="94" cy="73" r="5" fill="#28C840"/><rect x="60" y="104" width="64" height="70" rx="6" fill="#CDEBDA"/><g stroke="#A7B0B8" stroke-width="8" stroke-linecap="round"><path d="M140 110h54M140 130h54M140 150h54M140 170h30"/></g></svg>
```
<!-- /example -->

## 14. Recipes

### A program with a config file

Ship the config as a template and point the program at the rendered copy.

```json
"templates": [{ "src": "templates/app.conf", "dest": "app.conf" }],
"run": { "command": "{{bin.tool}}", "args": ["--config", "{{runtimeDir}}/app.conf"] }
```

`templates/app.conf`:

```
listen = 0.0.0.0:{{settings.port}}
data_dir = "{{dataDir}}/db"
log_file = "{{logsDir}}/app.log"
{{#each settings.allowed}}
allow = {{this}}
{{/each}}
{{#if settings.security=password}}
password = {{settings.password|json}}
{{/if}}
```

Keep every path the program writes (data, cache, pid, socket, log) inside the app's folders, and turn off
"daemon", "detach" or "background" modes.

### A background worker with no web page

Leave out `health` and `links`. Keep the process alive with a timer and catch errors, because an exit is
shown as a failure.

```js
const settings = JSON.parse(process.env.ES_SETTINGS || '{}');

async function work() {
  console.log('Checking…');
}

for (;;) {
  try {
    await work();
  } catch (e) {
    console.error(`Failed, will try again: ${e.message}`);
  }
  await new Promise((r) => setTimeout(r, settings.minutes * 60_000));
}
```

### Downloading a program during install

Make the downloaded file the first candidate, and an `@node` script the install step.

```json
{
  "id": "tool",
  "label": "Tool",
  "candidates": {
    "darwin": [{ "path": "{{dataDir}}/bin/tool" }],
    "linux": [{ "path": "{{dataDir}}/bin/tool" }],
    "win32": [{ "path": "{{dataDir}}/bin/tool.exe" }]
  },
  "install": {
    "darwin": [{ "command": "@node", "args": ["{{pluginDir}}/scripts/download.mjs"] }],
    "linux": [{ "command": "@node", "args": ["{{pluginDir}}/scripts/download.mjs"] }],
    "win32": [{ "command": "@node", "args": ["{{pluginDir}}/scripts/download.mjs"] }]
  },
  "hint": "Check the server's internet connection, then install again."
}
```

`scripts/download.mjs` (fill in the project's real release addresses; never guess a URL):

```js
import fs from 'node:fs';
import path from 'node:path';

const urls = {
  'darwin-arm64': 'https://example.com/tool-macos-arm64',
  'darwin-x64': 'https://example.com/tool-macos-x64',
  'linux-arm64': 'https://example.com/tool-linux-arm64',
  'linux-x64': 'https://example.com/tool-linux-x64',
  'win32-x64': 'https://example.com/tool-windows-x64.exe',
};
const url = urls[`${process.platform}-${process.arch}`];
if (!url) {
  console.error(`There's no build for ${process.platform} ${process.arch}.`);
  process.exit(1);
}
const dest = path.join(process.env.ES_DATA_DIR, 'bin', process.platform === 'win32' ? 'tool.exe' : 'tool');
const res = await fetch(url);
if (!res.ok) {
  console.error(`Download failed (HTTP ${res.status}): ${url}`);
  process.exit(1);
}
fs.mkdirSync(path.dirname(dest), { recursive: true });
fs.writeFileSync(dest + '.part', Buffer.from(await res.arrayBuffer()));
fs.renameSync(dest + '.part', dest);
fs.chmodSync(dest, 0o755);
console.log(`Saved ${dest}`);
```

To unpack archives, run the system's `tar` with `spawnSync`: it reads `.tar.gz` everywhere, and `.zip`
on macOS and Windows (`C:/Windows/System32/tar.exe`).

### A Python app

Add the `requires` entry from example B, ship the `.py` file, and create a virtual environment with an
install step only if you need packages. Always pass `-u`, or output won't appear in the log.

```json
"run": { "command": "{{bin.python}}", "args": ["-u", "{{pluginDir}}/app/main.py"], "env": { "PORT": "{{settings.port}}" } }
```

Read settings with `json.loads(os.environ["ES_SETTINGS"])`.

### A Docker container

Run in the foreground (no `-d`) with a fixed name, remove leftovers first, and stop it with `run.stop`,
because ending the `docker` client doesn't end the container on Windows.

```json
"run": {
  "command": "@node",
  "args": ["{{pluginDir}}/scripts/container.mjs"],
  "stop": { "command": "{{bin.docker}}", "args": ["stop", "--time", "20", "es-myapp"], "timeoutSec": 40 }
}
```

`scripts/container.mjs`:

```js
import { spawn, spawnSync } from 'node:child_process';

const settings = JSON.parse(process.env.ES_SETTINGS || '{}');
const { docker } = JSON.parse(process.env.ES_BIN || '{}');
spawnSync(docker, ['rm', '-f', 'es-myapp'], { stdio: 'ignore', windowsHide: true });
const child = spawn(
  docker,
  ['run', '--rm', '--name', 'es-myapp', '-p', `${settings.port}:80`, '-v', `${process.env.ES_DATA_DIR}/www:/usr/share/nginx/html:ro`, 'nginx:alpine'],
  { stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true },
);
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => child.kill(sig));
child.on('error', (e) => { console.error(`Couldn't start Docker: ${e.message}`); process.exit(1); });
child.on('exit', (code) => process.exit(code ?? 0));
```

Docker candidates: `/usr/local/bin/docker`, `/opt/homebrew/bin/docker` (macOS), `/usr/bin/docker` (Linux),
`C:/Program Files/Docker/Docker/resources/bin/docker.exe` (Windows), then `@path:docker`. A first start
downloads the image and can take longer than the health check waits; that only shows a temporary note.

### Watching a folder

Don't rely on `fs.watch`, which misses events on some systems. List the folder every few seconds, skip `.part`
files, and move each file out of the inbox when it is done so it isn't processed twice.

## 15. Check, pack and test

`easyserver-plugin.mjs` is one file with no dependencies. It needs Node 20 or newer and uses the same code
as EasyServer, so an app that passes `check` is accepted, and `test` runs it the way a server does.

Get it (it is also in the EasyServer repository at `tools/easyserver-plugin.mjs`):

```bash
curl -fsSLO https://raw.githubusercontent.com/school497/easyserver/main/tools/easyserver-plugin.mjs
```

1. **Check.** Lists every problem at once. Fix all errors, and read the warnings.

   ```bash
   node easyserver-plugin.mjs check ./my-app
   ```

2. **Test.** Installs the app in a temporary folder, starts it, waits for the health check, opens its folders and logs, restarts
   it, stops it, confirms nothing is left running, and removes it. On failure it prints the app's output.

   ```bash
   node easyserver-plugin.mjs test ./my-app --actions
   ```

   `--actions` also runs every action that isn't destructive. `--set key=value` changes a setting first,
   for example a free port or a required value. `--install` lets the app install missing programs on the
   computer running the test, so ask the person before using it.

3. **Pack.** Writes the `.zip` with exactly the files listed in the manifest.

   ```bash
   node easyserver-plugin.mjs pack ./my-app my-app.zip
   ```

`PASS` covers the operating system the test ran on. Also open the app's page or use its feature yourself: the
test can't tell whether the app does the right thing.

**Without the tool**, zip the folder so the manifest is at the top or inside one folder:

```bash
cd my-app && zip -r ../my-app.zip . -x '.*'
```

```powershell
Compress-Archive -Path my-app\* -DestinationPath my-app.zip -Force
```

## 16. Error messages and fixes

| Message | Cause and fix |
| --- | --- |
| `easyserver.plugin.json is missing` | Wrong name, or nested more than one folder deep |
| `isn't valid JSON` | A comment, trailing comma, single quote or unescaped line break |
| `… must be a string, not a number` | Write numbers in `args`, `env` and `options[].value` as strings |
| `"files" lists X, but it isn't in the zip` | Typo or different capitalization, or the file wasn't added |
| `X imports "./y.mjs", but … isn't listed in "files"` | Add the imported file to `files` |
| `X imports "express"` | npm packages aren't available. Use built-in modules |
| `{{…}} has no matching entry in "settings"` | Misspelled key, or the setting doesn't exist |
| `{{…}} isn't available here` | `links` only knows `host`, `hostname` and `settings` |
| `must be one program; put its arguments in "args"` | Split the command line |
| `candidates.linux is missing` | Add a path for that system or remove it from `platforms` |
| `settings.X.default must be …` | The default's type doesn't match the setting's type |
| `<Program> was not found` | No candidate exists and the install steps failed. Read the text after "Installer said" |
| `Stopped unexpectedly (exit 0)` | The program went into the background or finished. Run it in the foreground |
| `Stopped unexpectedly (exit 1)` | Read the Output log. Often a taken port, a missing file or a required setting |
| `Running, but not answering health checks yet` | Slow start (fine if it clears by itself), wrong port or path in `health.target`, or not listening on `127.0.0.1` |
| `Stopping left something running` (test tool) | The script doesn't pass `SIGTERM` to its child, or the program needs `run.stop` |
| Works on the server but not from another device | Listening on `127.0.0.1`, or the server's firewall blocks the port |

## 17. Final checklist

Go through every line before delivering.

- [ ] `easyserver.plugin.json` parses as strict JSON and has all eleven required keys: `schema`, `id`, `name`,
      `version`, `developer`, `description`, `category`, `icon`, `platforms`, `files`, `run`
- [ ] Every file that is used is in `files` and in the zip, with identical spelling
- [ ] `run.command` is one program that stays in the foreground
- [ ] Scripts end in `.mjs` and import only built-in modules and shipped files
- [ ] Every `{{settings.x}}`, `{{bin.x}}`, `{{files.x}}` and `{{req.x.y}}` is defined; no `{{else}}`
- [ ] Every default matches its type; `select` defaults are one of the options
- [ ] Ports are settings of type `port`, 1024 or higher, and used in `run`, `health` and `links`
- [ ] The app listens on `0.0.0.0` unless it should stay private, and `links` use `{{host}}`
- [ ] Nothing is written outside `{{dataDir}}`, `{{runtimeDir}}` and `{{logsDir}}`
- [ ] Every platform in `platforms` has candidates for every requirement
- [ ] Data survives a sudden stop, because Windows ends processes without warning
- [ ] A taken port, a missing setting and a failed download each print a clear message
- [ ] Pages that can change things or show private data ask for a password
- [ ] Actions that delete something have `destructive` and `confirm`
- [ ] No passwords, tokens, personal data or made-up download addresses are in the files
- [ ] `check` reports no errors and `test` ends in `PASS`, or you say clearly that you couldn't run them

---

## The app to build

*(Describe it here.)*
