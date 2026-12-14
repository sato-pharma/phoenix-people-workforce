// "Can this call change anything?" — shared by plan-mode-auto-approve.mjs and pharos-sql-guard.mjs
// (14 Dec 2026, Claude-setup audit items 2 and 8).
//
// Every test here errs toward NO. A call these tests cannot PROVE read-only is reported "not read-only",
// and that never runs anything by itself: plan mode then hands the call to the normal auto-mode safety
// check, and the PHAROS guard refuses it. So a gap in these lists costs a little speed, never safety.
// Known limit, by design: a SELECT that calls a database function with side effects (an RPC that writes)
// reads as read-only — no text test can see inside a function.

// ─────────────────────────────────────────────────────────────────────────────────────────── SQL
const SQL_START = /^(select|with|explain|show|table|values)\b/i;
// A write hidden INSIDE a read-shaped statement: a data-modifying CTE, SELECT INTO, a locking read,
// or a function that changes state. Statements that START with a write fail SQL_START already.
const SQL_WRITE =
  /\b(insert|update|delete|merge|into|nextval|setval|set_config|pg_terminate_backend|pg_cancel_backend|pg_reload_conf|pg_rotate_logfile|pg_switch_wal|pg_create_restore_point|pg_advisory_\w*|pg_notify|lo_import|lo_export|lo_unlink|lo_create|lo_from_bytea|dblink\w*)\b/i;

/** SQL with comments, string literals and quoted identifiers blanked, so only keywords remain. */
export function stripSql(sql) {
  let out = '';
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i];
    const n = sql[i + 1];
    if (c === '-' && n === '-') { while (i < sql.length && sql[i] !== '\n') i++; out += ' '; continue; }
    if (c === '/' && n === '*') { i += 2; while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) i++; i++; out += ' '; continue; }
    if (c === "'") { // '' is an escaped quote; E'..' backslash escapes are treated the same way, conservatively
      i++;
      while (i < sql.length) {
        if (sql[i] === '\\') { i += 2; continue; }
        if (sql[i] === "'" && sql[i + 1] === "'") { i += 2; continue; }
        if (sql[i] === "'") break;
        i++;
      }
      out += " '' ";
      continue;
    }
    if (c === '"') { i++; while (i < sql.length && sql[i] !== '"') i++; out += ' q '; continue; }
    if (c === '$') {
      const tag = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i));
      if (tag) {
        const end = sql.indexOf(tag[0], i + tag[0].length);
        i = end === -1 ? sql.length : end + tag[0].length - 1;
        out += " '' ";
        continue;
      }
    }
    out += c;
  }
  return out;
}

/** True only for SQL made solely of reads: every statement starts as a read, and no write hides inside. */
export function isReadOnlySql(sql) {
  const text = stripSql(String(sql ?? ''));
  const statements = text.split(';').map((s) => s.trim()).filter(Boolean);
  if (!statements.length) return false;
  if (!statements.every((s) => SQL_START.test(s))) return false;
  return !SQL_WRITE.test(text);
}

// ───────────────────────────────────────────────────────────────────────────────────────── Bash
const BASH_READ = new Set([
  'ls', 'cat', 'head', 'tail', 'wc', 'grep', 'egrep', 'fgrep', 'du', 'df', 'stat', 'file', 'pwd', 'echo', 'printf',
  'which', 'type', 'basename', 'dirname', 'realpath', 'readlink', 'cut', 'tr', 'column', 'jq', 'diff', 'cmp', 'od',
  'hexdump', 'md5sum', 'sha1sum', 'sha256sum', 'sha512sum', 'cksum', 'true', 'false', 'test', '[', 'cd', 'pushd',
  'popd', 'nproc', 'uname', 'free', 'ps', 'tasklist', 'sleep', 'nl', 'comm', 'paste', 'fold', 'rev', 'tac',
  'strings', 'base64', 'id', 'printenv', 'seq', 'whoami',
]);

/** Splits a bash command into simple commands; `unsafe` is set by anything that can write or run more. */
function splitBash(command) {
  const text = command
    .replace(/(^|\s)(?:\d?>>?|&>>?)\s*\/dev\/null(?=\s|$|;|\||&)/g, '$1')
    .replace(/(^|\s)\d?>&\d(?=\s|$|;|\|)/g, '$1');
  const segs = [];
  let cur = '';
  let quote = null;
  let unsafe = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const n = text[i + 1];
    if (quote === "'") { cur += c; if (c === "'") quote = null; continue; }
    if (c === '\\') { cur += c + (n ?? ''); i++; continue; }
    if (quote === '"') {
      if (c === '"') quote = null;
      else if (c === '`' || (c === '$' && n === '(')) unsafe = true; // command substitution runs inside "..."
      cur += c;
      continue;
    }
    if (c === "'" || c === '"') { quote = c; cur += c; continue; }
    if (c === '`' || (c === '$' && n === '(') || ((c === '<' || c === '>') && n === '(')) { unsafe = true; cur += c; continue; }
    if (c === '>') { unsafe = true; cur += c; continue; } // a write redirect (the harmless ones were removed above)
    if (c === '&' && n !== '&') { unsafe = true; cur += c; continue; } // a background job
    if (c === '\n' || c === ';' || c === '|' || c === '&') {
      segs.push(cur);
      cur = '';
      if ((c === '|' && n === '|') || (c === '&' && n === '&')) i++;
      continue;
    }
    cur += c;
  }
  if (quote) unsafe = true;
  segs.push(cur);
  return { segs: segs.map((s) => s.trim()).filter(Boolean), unsafe };
}

/** Shell words with quotes removed. */
function shellWords(seg) {
  const out = [];
  let cur = '';
  let quote = null;
  let started = false;
  for (let i = 0; i < seg.length; i++) {
    const c = seg[i];
    if (quote) {
      if (c === quote) quote = null;
      else if (c === '\\' && quote === '"' && i + 1 < seg.length) cur += seg[++i];
      else cur += c;
      continue;
    }
    if (c === "'" || c === '"') { quote = c; started = true; continue; }
    if (c === '\\' && i + 1 < seg.length) { cur += seg[++i]; started = true; continue; }
    if (/\s/.test(c)) { if (started) out.push(cur); cur = ''; started = false; continue; }
    cur += c;
    started = true;
  }
  if (started) out.push(cur);
  return out;
}

const GIT_READ = new Set([
  'status', 'log', 'diff', 'show', 'grep', 'rev-parse', 'rev-list', 'ls-files', 'ls-tree', 'ls-remote', 'blame',
  'annotate', 'describe', 'cat-file', 'merge-base', 'shortlog', 'for-each-ref', 'name-rev', 'count-objects',
  'check-ignore', 'check-attr', 'var', 'version', 'help', 'whatchanged', 'show-ref', 'show-branch', 'cherry',
  'diff-tree', 'diff-files', 'diff-index', 'range-diff',
]);

export function gitReadOnly(args) {
  let i = 0;
  while (i < args.length && args[i].startsWith('-')) {
    const a = args[i];
    if (a === '-C' || a === '--git-dir' || a === '--work-tree' || a === '--namespace') { i += 2; continue; }
    if (/^--(git-dir|work-tree|namespace)=/.test(a) || ['--no-pager', '-P', '--no-replace-objects', '--literal-pathspecs', '--no-optional-locks'].includes(a)) { i++; continue; }
    return false; // `-c key=value` can name a program to run; anything unknown is not proven
  }
  const sub = args[i];
  const rest = args.slice(i + 1);
  if (rest.some((a) => /^--(output|ext-diff|open-files-in-pager|upload-pack|receive-pack|exec)\b|^-O/.test(a))) return false;
  if (GIT_READ.has(sub)) return true;
  const positional = rest.filter((a) => !a.startsWith('-'));
  switch (sub) {
    case 'branch':
      if (rest.some((a) => /^(-d|-D|-m|-M|-c|-C|-f|-u|-t|--delete|--move|--copy|--force|--set-upstream-to|--unset-upstream|--edit-description|--track|--no-track|--create-reflog)(=|$)/.test(a))) return false;
      return !positional.length || rest.some((a) => /^(--list|-l|-a|--all|-r|--remotes|--contains|--no-contains|--merged|--no-merged|--points-at)(=|$)/.test(a));
    case 'tag':
      if (rest.some((a) => /^(-d|-a|-s|-u|-f|-m|-F|--delete|--annotate|--sign|--local-user|--force|--message|--file)(=|$)/.test(a))) return false;
      return !positional.length || rest.some((a) => a === '-l' || a === '--list');
    case 'fetch': return !rest.some((a) => /^-u/.test(a)); // -u is --upload-pack
    case 'worktree': return rest[0] === 'list';
    case 'remote': return !rest.length || ['-v', '--verbose', 'show', 'get-url'].includes(rest[0]);
    case 'config':
      return rest.some((a) => /^(--get|--get-all|--get-regexp|--list|-l)$/.test(a)) && !rest.some((a) => /^(--add|--unset|--unset-all|--replace-all|--rename-section|--remove-section|--edit|-e)$/.test(a));
    case 'stash': return ['list', 'show'].includes(rest[0]);
    case 'reflog': return !rest.length || rest[0] === 'show' || rest[0].startsWith('-');
    case 'notes': return ['list', 'show'].includes(rest[0]);
    case 'submodule': return rest[0] === 'status';
    default: return false;
  }
}

const GH_READ = {
  pr: ['view', 'list', 'checks', 'diff', 'status'],
  run: ['list', 'view', 'watch'],
  issue: ['view', 'list', 'status'],
  repo: ['view'],
  release: ['view', 'list'],
  workflow: ['list', 'view'],
  auth: ['status'],
  search: ['prs', 'issues', 'repos', 'code', 'commits'],
  label: ['list'],
  cache: ['list'],
  secret: ['list'],
  variable: ['list', 'get'],
};

export function ghReadOnly(args) {
  const [group, sub] = args;
  if (group === 'api') { // a plain GET only: -f/-F/--input turn it into a POST
    const all = args.slice(1);
    for (let k = 0; k < all.length; k++) {
      const a = all[k];
      if (a === '-X' || a === '--method') { if (!/^(GET|HEAD)$/i.test(all[k + 1] ?? '')) return false; k++; continue; }
      if (/^--method=/.test(a) && !/=(GET|HEAD)$/i.test(a)) return false;
      if (/^-X./.test(a) && !/^-X(GET|HEAD)$/i.test(a)) return false;
      if (/^(-f|-F|--field|--raw-field|--input)(=|$)/.test(a)) return false;
    }
    return true;
  }
  return Boolean(GH_READ[group]?.includes(sub));
}

// Variables that pick which program runs, or that a reader hands to another program.
const RISKY_ENV = /^(PATH|LD_\w+|DYLD_\w+|BASH_ENV|ENV|IFS|SHELL|SHELLOPTS|PROMPT_COMMAND|GIT_\w+|PAGER|MANPAGER|LESS\w*|EDITOR|VISUAL|BROWSER|NODE_OPTIONS|PYTHON\w*|PERL\w*|RUBY\w*)$/;

function bashSegmentReadOnly(words) {
  let i = 0;
  while (i < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i])) { // leading NAME=value
    const [name, value] = [words[i].slice(0, words[i].indexOf('=')), words[i].slice(words[i].indexOf('=') + 1)];
    if (RISKY_ENV.test(name) && !(/^(GIT_PAGER|PAGER)$/.test(name) && /^(cat|less|more)?$/.test(value))) return false;
    i++;
  }
  if (i === words.length) return true; // a bare assignment
  const cmd = words[i].replace(/^.*[\\/]/, '').replace(/\.exe$/i, '').toLowerCase();
  const args = words.slice(i + 1);
  if (BASH_READ.has(cmd)) return true;
  switch (cmd) {
    case 'rg': return !args.some((a) => /^--pre(=|$)/.test(a));
    case 'date': return !args.some((a) => /^(-s|--set)(=|$)/.test(a));
    case 'hostname': return !args.length;
    case 'tree': return !args.some((a) => /^-o$/.test(a));
    case 'sort': return !args.some((a) => /^(-o|--output)/.test(a));
    case 'uniq': return args.filter((a) => !a.startsWith('-')).length <= 1;
    case 'find': return !args.some((a) => /^-(delete|exec|execdir|ok|okdir|fprint0?|fprintf|fls)$/.test(a));
    case 'sed':
      return args.some((a) => /^-[a-zA-Z]*n[a-zA-Z]*$/.test(a)) && !args.some((a) => /^-[a-zA-Z]*[if]|^--(in-place|file)/.test(a)) &&
        !args.some((a) => /(^|[;}\s/])[wWe](\s|$)|\/[a-zA-Z0-9]*w(\s|$)/.test(a));
    case 'awk': case 'gawk':
      return !args.some((a) => /system\s*\(|getline|>|\||^-[a-zA-Z]*[fiEl]|^--(file|include|load|exec)/.test(a));
    case 'curl': {
      for (let k = 0; k < args.length; k++) {
        const a = args[k];
        if (a === '-X' || a === '--request') { if (!/^(GET|HEAD)$/i.test(args[k + 1] ?? '')) return false; k++; continue; }
        if (/^--(data|form|upload-file|output|remote-name|config|json|cookie-jar|dump-header|trace|stderr|libcurl|etag-save|hsts|alt-svc|create-dirs|request=(?!GET|HEAD))/.test(a)) return false;
        if (/^-[^-]/.test(a) && /[oOdFTKXcD]/.test(a.slice(1))) return false;
      }
      return true;
    }
    case 'git': return gitReadOnly(args);
    case 'gh': return ghReadOnly(args);
    case 'node': return (args[0] === '--check' && args.length === 2) || (args.length === 1 && /^(-v|--version)$/.test(args[0]));
    default: return false;
  }
}

export function isReadOnlyBash(command) {
  const { segs, unsafe } = splitBash(String(command ?? ''));
  if (unsafe || !segs.length) return false;
  return segs.every((seg) => bashSegmentReadOnly(shellWords(seg)));
}

// ─────────────────────────────────────────────────────────────────────────────────── PowerShell
const PS_READ = new Set([
  'get-childitem', 'gci', 'dir', 'ls', 'get-content', 'gc', 'cat', 'type', 'get-item', 'gi', 'get-itemproperty', 'gp',
  'get-itempropertyvalue', 'get-process', 'gps', 'ps', 'get-ciminstance', 'gcim', 'get-wmiobject', 'gwmi',
  'get-scheduledtask', 'get-scheduledtaskinfo', 'export-scheduledtask', 'get-psdrive', 'gdr', 'get-volume', 'get-disk',
  'get-partition', 'get-nettcpconnection', 'get-netadapter', 'get-netipaddress', 'get-date', 'get-command', 'gcm',
  'get-filehash', 'get-location', 'gl', 'pwd', 'test-path', 'test-connection', 'resolve-path', 'rvpa', 'split-path',
  'join-path', 'select-string', 'sls', 'select-object', 'select', 'where-object', 'where', '?', 'sort-object', 'sort',
  'measure-object', 'measure', 'format-table', 'ft', 'format-list', 'fl', 'format-wide', 'fw', 'format-custom',
  'out-string', 'out-null', 'out-host', 'group-object', 'group', 'convertfrom-json', 'convertto-json',
  'convertfrom-csv', 'convertto-csv', 'convertfrom-stringdata', 'compare-object', 'compare', 'get-unique', 'gu',
  'write-output', 'echo', 'write-host', 'write-verbose', 'get-service', 'gsv', 'get-eventlog', 'get-winevent', 'get-acl',
  'get-counter', 'get-computerinfo', 'get-hotfix', 'get-module', 'gmo', 'get-help', 'help', 'get-member', 'gm',
  'get-variable', 'gv', 'get-psprovider', 'get-host', 'get-culture', 'get-random', 'get-history', 'foreach-object',
  'foreach', '%', 'set-location', 'cd', 'sl', 'push-location', 'pushd', 'pop-location', 'popd', 'get-localuser',
  'get-timezone', 'start-sleep', 'sleep', 'measure-command', 'new-timespan', 'select-xml', 'get-mpcomputerstatus',
  'get-smbshare', 'get-dnsclientserveraddress', 'get-printer',
]);
const PS_KEYWORDS = new Set(['if', 'else', 'elseif', 'for', 'foreach', 'while', 'switch', 'try', 'catch', 'finally', 'in', 'return', 'param', 'begin', 'process', 'end']);
// Methods that reach the disk, a process or the network. In-memory string and list methods (.Replace on a
// string, .Add on a list) stay allowed when called on an object; the static forms are refused.
const PS_INSTANCE_WRITE = /\.(Delete|MoveTo|CopyTo|Move|Write\w*|Create\w*|Append\w*|Kill|Start|Download\w*|Upload\w*|Save\w*|Set\w*|Encrypt|Decrypt|Invoke\w*|Send\w*)\s*\(/i;
const PS_STATIC_WRITE = /::\s*(Delete|Move|Copy\w*|Write\w*|Create\w*|Append\w*|Replace|Kill|Start|Download\w*|Upload\w*|Save\w*|Set\w*|Exit|Open\w*|Encrypt|Decrypt|Invoke\w*|Send\w*|Remove\w*|Run\w*)\b/i;

/** PowerShell with single-quoted strings blanked; a double-quoted string keeps its text only when it holds $( ) code. */
function stripPs(command) {
  let out = '';
  let unsafe = false;
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (c === "'") {
      i++;
      while (i < command.length && !(command[i] === "'" && command[i + 1] !== "'")) i += command[i] === "'" ? 2 : 1;
      if (i >= command.length) unsafe = true;
      out += " '' ";
      continue;
    }
    if (c === '"') {
      let body = '';
      i++;
      while (i < command.length && command[i] !== '"') { if (command[i] === '`') body += command[i++]; body += command[i++] ?? ''; }
      if (i >= command.length) unsafe = true;
      out += body.includes('$(') ? ` ${body} ` : " '' ";
      continue;
    }
    out += c;
  }
  return { text: out, unsafe };
}

function psPieceReadOnly(piece) {
  const p = piece.trim();
  if (!p) return true;
  const assign = /^\$[\w:.]+(\[[^\]]*\])?\s*[+\-*/]?=\s*(.*)$/s.exec(p);
  if (assign) return psPieceReadOnly(assign[2]);
  if (/^([$@['"!\d,]|-[A-Za-z]|\.[A-Za-z_])/.test(p)) return true; // an expression, a parameter, a value, a .Member (never .\script or . sourced)
  const first = p.split(/\s+/)[0].toLowerCase();
  if (PS_KEYWORDS.has(first) || PS_READ.has(first)) return true;
  const words = p.split(/\s+/);
  if (first === 'git') return gitReadOnly(words.slice(1));
  if (first === 'gh') return ghReadOnly(words.slice(1));
  return false; // an external program, a call operator, a dot-source, or a cmdlet that changes things
}

export function isReadOnlyPowerShell(command) {
  const raw = String(command ?? '');
  if (/-e(nc|ncodedcommand)?\s/i.test(raw) && /powershell|pwsh/i.test(raw)) return false;
  const cleaned = raw.replace(/\d?>&\d|\*?\d?>\s*\$null/gi, ' ');
  const { text, unsafe } = stripPs(cleaned);
  if (unsafe) return false;
  if (/>/.test(text) || /&/.test(text)) return false; // a write redirect, or the & call operator
  if (PS_INSTANCE_WRITE.test(text) || PS_STATIC_WRITE.test(text)) return false;
  for (const m of text.matchAll(/(?<![\w$.\\/:-])([A-Za-z]+-[A-Za-z]+)\b/g)) {
    if (!PS_READ.has(m[1].toLowerCase())) return false; // every Verb-Noun named anywhere must be a reader
  }
  return text.split(/[;|\n{}()]/).every(psPieceReadOnly);
}

// ────────────────────────────────────────────────────────────────────────────── Browser and tools
const BROWSER_READ_NAMES = /^(navigate|read_page|get_page_text|find|tabs_context(_mcp)?|tabs_create(_mcp)?|tabs_select|resize_window|read_console_messages|read_network_requests|preview_list|preview_logs|preview_start|list_connected_browsers|select_browser)$/;
const BROWSER_READ_ACTIONS = new Set(['screenshot', 'zoom', 'scroll', 'scroll_to', 'hover', 'wait']);

export function isReadOnlyBrowser(name, input) {
  if (BROWSER_READ_NAMES.test(name)) return true;
  if (name === 'computer') return BROWSER_READ_ACTIONS.has(input?.action);
  if (name === 'browser_batch') {
    return Array.isArray(input?.actions) && input.actions.length > 0 &&
      input.actions.every((a) => a?.name !== 'browser_batch' && isReadOnlyBrowser(String(a?.name ?? ''), a?.input ?? {}));
  }
  return false;
}

const READ_TOOLS = new Set([
  'Read', 'Grep', 'Glob', 'LS', 'NotebookRead', 'WebFetch', 'WebSearch', 'ToolSearch', 'Agent', 'Task', 'TaskOutput',
  'Skill', 'TodoWrite', 'ReadNotifications', 'FetchInboxMessage', 'ListMcpResourcesTool', 'ReadMcpResourceTool',
]);
const MCP_READ_NAME = /^(list|get|read|search|find|fetch|query_logs|describe|view|show|status|explain|session_connectors_status|update_plan|mark_chapter|close_pane|set_transcript_view)/;

/** True when the call cannot change anything — files, data, processes, messages or the outside world. */
export function isReadOnlyCall(tool, input = {}) {
  if (READ_TOOLS.has(tool)) return true;
  if (tool === 'Bash') return isReadOnlyBash(input.command);
  if (tool === 'PowerShell') return isReadOnlyPowerShell(input.command);
  if (!tool.startsWith('mcp__')) return false;
  const name = tool.split('__').pop();
  if (name === 'execute_sql') return isReadOnlySql(input.query);
  if (/^mcp__(Claude_Browser|claude-in-chrome|remote-devices__Claude_Browser)__/.test(tool)) return isReadOnlyBrowser(name, input);
  return MCP_READ_NAME.test(name);
}
