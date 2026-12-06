import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE,
} from '@modelcontextprotocol/ext-apps/server';
import { Codex } from '@openai/codex-sdk';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { mkdir, open as fsOpen, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, delimiter, dirname, extname, join, relative, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { z } from 'zod';

const execFileAsync = promisify(execFile);

const APP_URI = 'ui://agy-codex/app.html';
const SERVER_VERSION = '0.5.1';

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp']);
const IGNORED_WALK_DIRS = new Set([
  '.git',
  'node_modules',
  'target',
  'dist',
  'build',
  '.next',
  '.nuxt',
  '.turbo',
  '.cache',
  '.venv',
  'venv',
  '__pycache__',
  'coverage',
]);

function isImagePath(filePath) {
  return IMAGE_EXTS.has(extname(String(filePath || '')).toLowerCase());
}

function parseArg(flag) {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    if (args[i] === flag && args[i + 1]) return args[i + 1];
    if (args[i].startsWith(flag + '=')) return args[i].slice(flag.length + 1);
  }
  return undefined;
}

const serverDir = typeof __dirname !== 'undefined' ? __dirname : dirname(process.argv[1]);
const pluginRoot = resolve(serverDir, '..');
const HTML_PATH = parseArg('--html') || process.env.AGY_CODEX_APP_HTML || join(pluginRoot, 'ui', 'app.html');
const DATA_DIR = parseArg('--data-dir') || process.env.AGY_CODEX_DATA_DIR || join(homedir(), '.gemini', 'antigravity', 'plugin_data', 'agy-codex');
const STATE_PATH = join(DATA_DIR, 'state.json');

function detectTargetPlatform() {
  const { platform, arch } = process;
  if (platform === 'darwin' && arch === 'arm64') return ['@openai/codex-darwin-arm64', 'aarch64-apple-darwin', 'codex'];
  if (platform === 'darwin' && arch === 'x64') return ['@openai/codex-darwin-x64', 'x86_64-apple-darwin', 'codex'];
  if (platform === 'linux' && arch === 'x64') return ['@openai/codex-linux-x64', 'x86_64-unknown-linux-musl', 'codex'];
  if (platform === 'linux' && arch === 'arm64') return ['@openai/codex-linux-arm64', 'aarch64-unknown-linux-musl', 'codex'];
  if (platform === 'win32' && arch === 'x64') return ['@openai/codex-win32-x64', 'x86_64-pc-windows-msvc', 'codex.exe'];
  if (platform === 'win32' && arch === 'arm64') return ['@openai/codex-win32-arm64', 'aarch64-pc-windows-msvc', 'codex.exe'];
  return [null, null, platform === 'win32' ? 'codex.exe' : 'codex'];
}

function resolveCodexBinary() {
  const [pkg, triple, exeName] = detectTargetPlatform();
  const candidates = [
    parseArg('--codex-bin'),
    process.env.AGY_CODEX_BIN,
    join(pluginRoot, 'bin', exeName),
    pkg && triple ? join(pluginRoot, 'node_modules', ...pkg.split('/'), 'vendor', triple, 'bin', exeName) : null,
    process.platform === 'win32'
      ? process.env.APPDATA
        ? join(process.env.APPDATA, 'npm', 'codex.cmd')
        : null
      : '/opt/homebrew/bin/codex',
    process.platform === 'win32' ? null : '/usr/local/bin/codex',
    process.platform === 'win32' ? null : join(homedir(), '.local', 'bin', 'codex'),
  ].filter(Boolean);
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return exeName;
}

const CODEX_BIN = resolveCodexBinary();

function codexEnv() {
  const env = { ...process.env };
  const extraDirs = [
    dirname(CODEX_BIN),
    resolve(dirname(CODEX_BIN), '..', 'codex-path'),
    ...(process.platform === 'win32' ? [] : ['/opt/homebrew/bin', '/usr/local/bin']),
  ].filter((d) => d && d !== '.' && existsSync(d));
  const curPath = env.PATH || env.Path || '';
  env.PATH = [...new Set([...extraDirs, ...curPath.split(delimiter).filter(Boolean)])].join(delimiter);
  return env;
}

// Persistent official `codex app-server --stdio` JSON-RPC client
class CodexAppServer {
  constructor() {
    this.proc = null;
    this.rl = null;
    this.readyPromise = null;
    this.nextId = 0;
    this.pending = new Map();
    this.loginEvents = new Map(); // loginId -> { success, error, completedAt }
  }

  async ensureStarted() {
    if (this.readyPromise && this.proc && !this.proc.killed && this.proc.exitCode === null) {
      return this.readyPromise;
    }
    this.readyPromise = this._start();
    try {
      await this.readyPromise;
    } catch (err) {
      this.readyPromise = null;
      throw err;
    }
  }

  async _start() {
    const proc = spawn(CODEX_BIN, ['app-server', '--stdio'], {
      stdio: ['pipe', 'pipe', 'ignore'],
      env: codexEnv(),
      windowsHide: true,
    });
    this.proc = proc;
    this.rl = createInterface({ input: proc.stdout, crlfDelay: Infinity });

    const failAll = (reason) => {
      for (const { reject } of this.pending.values()) {
        reject(new Error(reason));
      }
      this.pending.clear();
      if (this.proc === proc) {
        this.proc = null;
        this.readyPromise = null;
      }
    };

    proc.on('error', (err) => failAll(`Không khởi động được Codex CLI: ${err.message}`));
    proc.on('exit', (code) => failAll(`Codex app-server đã thoát (mã ${code ?? 'signal'})`));

    this.rl.on('line', (line) => {
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        return;
      }
      if (msg.id !== undefined && msg.method === undefined) {
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.error) {
          entry.reject(new Error(msg.error.message || `Codex RPC error ${msg.error.code}`));
        } else {
          entry.resolve(msg.result);
        }
      } else if (msg.method === 'account/login/completed' && msg.params) {
        const p = msg.params;
        if (p.loginId) {
          this.loginEvents.set(p.loginId, {
            success: Boolean(p.success),
            error: p.error || null,
            completedAt: Date.now(),
          });
        }
      }
    });

    await this._rawRequest('initialize', {
      clientInfo: { name: 'antigravity-codex-plugin', version: SERVER_VERSION },
    });
    proc.stdin.write(JSON.stringify({ method: 'initialized' }) + '\n');
  }

  _rawRequest(method, params, timeoutMs = 30_000) {
    return new Promise((resolve, reject) => {
      if (!this.proc || !this.proc.stdin || this.proc.stdin.destroyed) {
        reject(new Error('Codex app-server chưa sẵn sàng.'));
        return;
      }
      const id = ++this.nextId;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Codex RPC ${method} quá thời gian chờ.`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      const payload = params === undefined ? { id, method } : { id, method, params };
      this.proc.stdin.write(JSON.stringify(payload) + '\n');
    });
  }

  async request(method, params, timeoutMs = 30_000) {
    await this.ensureStarted();
    return this._rawRequest(method, params, timeoutMs);
  }

  consumeLoginEvent(loginId) {
    return this.loginEvents.get(loginId) || null;
  }

  dispose() {
    try {
      this.rl?.close();
      this.proc?.kill();
    } catch {}
    this.proc = null;
    this.readyPromise = null;
  }
}

const appServer = new CodexAppServer();
process.on('exit', () => appServer.dispose());
process.on('SIGINT', () => {
  appServer.dispose();
  process.exit(0);
});
process.on('SIGTERM', () => {
  appServer.dispose();
  process.exit(0);
});

function normalizeFolderPath(rawInput) {
  let s = String(rawInput || '').trim();
  if (!s) return '';
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    s = s.slice(1, -1).trim();
  }
  if (s.startsWith('file://')) {
    try {
      s = fileURLToPath(s);
    } catch {}
  } else if (s.includes('\\ ') && !existsSync(s)) {
    // Handle Finder/Terminal drag-and-drop escaped spaces on macOS/Linux
    const unescaped = s.replace(/\\ /g, ' ');
    if (existsSync(unescaped) || !s.includes('\\\\')) {
      s = unescaped;
    }
  }
  if (s === '~') {
    s = homedir();
  } else if (s.startsWith('~/') || s.startsWith('~\\')) {
    s = join(homedir(), s.slice(2));
  }
  return resolve(s);
}

function defaultProjectName(folderPath) {
  const b = basename(folderPath);
  return b || folderPath;
}

function syncProjectsList(settings) {
  const byPath = new Map();
  if (Array.isArray(settings.projects)) {
    for (const p of settings.projects) {
      if (p && typeof p.path === 'string' && p.path.trim()) {
        const norm = normalizeFolderPath(p.path);
        if (norm && !byPath.has(norm)) {
          byPath.set(norm, {
            path: norm,
            name: (p.name || '').trim() || defaultProjectName(norm),
            addedAt: p.addedAt || Date.now(),
          });
        }
      }
    }
  }
  if (Array.isArray(settings.savedWorkspaces)) {
    for (const raw of settings.savedWorkspaces) {
      const norm = normalizeFolderPath(raw);
      if (norm && !byPath.has(norm)) {
        byPath.set(norm, {
          path: norm,
          name: defaultProjectName(norm),
          addedAt: Date.now(),
        });
      }
    }
  }
  if (settings.workingDirectory) {
    const norm = normalizeFolderPath(settings.workingDirectory);
    if (norm) {
      settings.workingDirectory = norm;
      if (!byPath.has(norm)) {
        byPath.set(norm, {
          path: norm,
          name: defaultProjectName(norm),
          addedAt: Date.now(),
        });
      }
    }
  }
  const list = [...byPath.values()].slice(0, 25);
  settings.projects = list;
  settings.savedWorkspaces = list.map((p) => p.path);
  return list;
}

function enrichProjects(settings) {
  const list = syncProjectsList(settings);
  return list.map((p) => {
    let exists = false;
    let isGit = false;
    try {
      const st = statSync(p.path);
      exists = st.isDirectory();
      if (exists) {
        isGit = existsSync(join(p.path, '.git'));
      }
    } catch {}
    return {
      path: p.path,
      name: p.name || defaultProjectName(p.path),
      exists,
      isGit,
    };
  });
}

function discoverCodexProjects() {
  const found = [];
  try {
    const cfgPath = join(homedir(), '.codex', 'config.toml');
    if (!existsSync(cfgPath)) return found;
    const raw = readFileSync(cfgPath, 'utf8');
    const re = /^\[projects\."([^"]+)"\]/gm;
    let m;
    while ((m = re.exec(raw)) !== null) {
      const p = m[1];
      if (p && !p.includes('/.codex/') && existsSync(p) && !found.includes(p)) {
        found.push(p);
      }
    }
  } catch {}
  return found.slice(0, 12);
}

async function detectGoogleDriveStatus(settings = {}) {
  const mounts = [];
  const seen = new Set();
  const tryAddReadableMount = async (label, rawPath) => {
    if (!rawPath) return;
    const norm = normalizeFolderPath(rawPath);
    if (!norm || seen.has(norm)) return;
    try {
      const st = statSync(norm);
      if (!st.isDirectory()) return;
      const items = await readdir(norm);
      const visible = items.filter((n) => !n.startsWith('.'));
      if (visible.length === 0 && !settings.driveFolderPath) return;
      seen.add(norm);
      mounts.push({ label, path: norm });
    } catch {}
  };

  if (settings.driveFolderPath) {
    await tryAddReadableMount('Google Drive (Đã chọn)', settings.driveFolderPath);
  }

  const home = homedir();
  if (process.platform === 'darwin') {
    const cloudDir = join(home, 'Library', 'CloudStorage');
    const entries = await readdir(cloudDir).catch(() => []);
    for (const name of entries) {
      if (!name.startsWith('GoogleDrive')) continue;
      const root = join(cloudDir, name);
      // Skip disconnected/archived FileProvider backup stubs
      if (existsSync(join(root, '.drive_fs_ignore_preserved_domain'))) continue;
      if (/\(\d{1,2}:\d{2}\s+\d{1,2}-\d{1,2}-\d{2}\)$/.test(name)) continue;

      const subEntries = await readdir(root).catch(() => null);
      if (!subEntries) continue;

      const accountSuffix = name.replace(/^GoogleDrive-?/, '');
      const labelBase = accountSuffix ? `Drive (${accountSuffix})` : 'Google Drive';
      const preferredNames = new Set(['My Drive', 'Drive của tôi', 'Bộ nhớ của tôi']);
      const matchedSub = subEntries.find((sub) => preferredNames.has(sub.normalize('NFC')));
      if (matchedSub) {
        await tryAddReadableMount(labelBase, join(root, matchedSub));
      } else {
        await tryAddReadableMount(labelBase, root);
      }
    }
  } else if (process.platform === 'win32') {
    await tryAddReadableMount('Google Drive (G:)', 'G:\\My Drive');
    await tryAddReadableMount('Google Drive (G:)', 'G:\\');
  }

  await tryAddReadableMount('Google Drive', join(home, 'Google Drive'));
  await tryAddReadableMount('Google Drive', join(home, 'google-drive'));

  return {
    connected: mounts.length > 0,
    mounts,
    driveFolderPath: settings.driveFolderPath || '',
  };
}

async function readContextFileSnippet(filePath, maxBytes = 24_576) {
  let st;
  try {
    st = statSync(filePath);
    if (!st.isFile()) return null;
  } catch {
    return null;
  }
  const toRead = Math.min(st.size, maxBytes);
  if (toRead === 0) {
    return { path: filePath, name: basename(filePath), size: 0, binary: false, truncated: false, content: '' };
  }
  let fh;
  try {
    fh = await fsOpen(filePath, 'r');
    const buf = Buffer.alloc(toRead);
    const { bytesRead } = await fh.read(buf, 0, toRead, 0);
    const slice = buf.subarray(0, bytesRead);
    const checkLen = Math.min(slice.length, 4096);
    let hasNul = false;
    for (let i = 0; i < checkLen; i++) {
      if (slice[i] === 0) {
        hasNul = true;
        break;
      }
    }
    if (hasNul) {
      return {
        path: filePath,
        name: basename(filePath),
        size: st.size,
        binary: true,
        truncated: false,
        content: '',
      };
    }
    return {
      path: filePath,
      name: basename(filePath),
      size: st.size,
      binary: false,
      truncated: st.size > bytesRead,
      content: slice.toString('utf8'),
    };
  } catch {
    return null;
  } finally {
    await fh?.close().catch(() => {});
  }
}

async function walkWorkspaceFiles(rootDir, query = '', maxEntries = 350, maxDepth = 4) {
  const results = [];
  const q = String(query || '').trim().toLowerCase();

  async function walk(curDir, depth) {
    if (depth > maxDepth || results.length >= maxEntries) return;
    const entries = await readdir(curDir, { withFileTypes: true }).catch(() => []);
    entries.sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const e of entries) {
      if (results.length >= maxEntries) break;
      if (e.name === '.DS_Store') continue;
      if (e.isDirectory() && IGNORED_WALK_DIRS.has(e.name)) continue;
      if (e.name.startsWith('.') && e.name !== '.env.example' && e.name !== '.gitignore' && e.name !== '.github') continue;
      const full = join(curDir, e.name);
      const rel = relative(rootDir, full).replace(/\\/g, '/');
      const isDir = e.isDirectory();
      results.push({
        path: full,
        relPath: rel,
        name: e.name,
        isDir,
        isImage: !isDir && isImagePath(e.name),
      });
      if (isDir) {
        await walk(full, depth + 1);
      }
    }
  }

  await walk(rootDir, 0);

  if (!q) return results.slice(0, 60);
  return results
    .filter((item) => item.relPath.toLowerCase().includes(q) || item.name.toLowerCase().includes(q))
    .sort((a, b) => {
      const aStarts = a.name.toLowerCase().startsWith(q) ? 0 : 1;
      const bStarts = b.name.toLowerCase().startsWith(q) ? 0 : 1;
      if (aStarts !== bStarts) return aStarts - bStarts;
      return a.relPath.length - b.relPath.length;
    })
    .slice(0, 60);
}

// Persistent state (saved threads & UI preferences) in ${PLUGIN_DATA}/state.json
function defaultState() {
  const discovered = discoverCodexProjects();
  const initialDirs = discovered.length ? discovered : [homedir()];
  const settings = {
    model: '',
    reasoningEffort: 'medium',
    sandboxMode: 'read-only',
    workingDirectory: initialDirs[0],
    savedWorkspaces: initialDirs,
    projects: initialDirs.map((p) => ({ path: p, name: defaultProjectName(p), addedAt: Date.now() })),
    favoriteModels: ['gpt-6.2-sol', 'gpt-6.2-astra'],
    webSearch: false,
    driveFolderPath: '',
  };
  syncProjectsList(settings);
  return {
    settings,
    threads: [], // [{ localId, codexThreadId, title, model, reasoningEffort, workingDirectory, sandboxMode, updatedAt, messages: [...] }]
  };
}

let cachedState = null;

async function loadState() {
  if (cachedState) return cachedState;
  const defaults = defaultState();
  try {
    const raw = await readFile(STATE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    const mergedSettings = { ...defaults.settings, ...(parsed.settings || {}) };
    if (!Array.isArray(mergedSettings.favoriteModels)) {
      mergedSettings.favoriteModels = defaults.settings.favoriteModels;
    }
    syncProjectsList(mergedSettings);
    cachedState = {
      settings: mergedSettings,
      threads: Array.isArray(parsed.threads) ? parsed.threads.slice(0, 40) : [],
    };
  } catch {
    cachedState = defaults;
  }
  return cachedState;
}

async function saveState(state) {
  cachedState = state;
  await mkdir(DATA_DIR, { recursive: true });
  const tmp = join(DATA_DIR, `.state-${randomUUID()}.tmp`);
  await writeFile(tmp, JSON.stringify(state, null, 2), 'utf8');
  await rename(tmp, STATE_PATH);
}

async function fetchModels() {
  const models = [];
  const seenCursors = new Set();
  let cursor = null;
  do {
    const page = await appServer.request('model/list', { includeHidden: false, cursor });
    if (Array.isArray(page?.data)) {
      for (const m of page.data) {
        models.push({
          id: m.model || m.id,
          displayName: m.displayName || m.model || m.id,
          description: m.description || '',
          isDefault: Boolean(m.isDefault),
          defaultEffort: m.defaultReasoningEffort || 'medium',
          efforts: Array.isArray(m.supportedReasoningEfforts)
            ? m.supportedReasoningEfforts.map((e) =>
                typeof e === 'string'
                  ? { value: e, description: '' }
                  : { value: e.reasoningEffort || e.value, description: e.description || '' },
              )
            : [{ value: 'medium', description: '' }],
        });
      }
    }
    cursor = page?.nextCursor ?? null;
    if (cursor && seenCursors.has(cursor)) break;
    if (cursor) seenCursors.add(cursor);
  } while (cursor);
  return models;
}

async function fetchAccountSnapshot() {
  const accountRes = await appServer.request('account/read', { refreshToken: false });
  const account = accountRes?.account || null;
  let models = [];
  let rateLimits = null;
  if (account) {
    const [mRes, rlRes] = await Promise.all([
      fetchModels().catch(() => []),
      appServer.request('account/rateLimits/read', {}).catch(() => null),
    ]);
    models = mRes;
    if (rlRes?.rateLimits) {
      const rl = rlRes.rateLimits;
      rateLimits = {
        planType: rl.planType || account.planType || null,
        ordinaryUsageAllowed: rlRes.ordinaryUsageAllowed ?? null,
        primary: rl.primary
          ? {
              usedPercent: rl.primary.usedPercent ?? 0,
              remainingPercent: Math.max(0, 100 - (rl.primary.usedPercent ?? 0)),
              windowMins: rl.primary.windowDurationMins ?? 300,
              resetsAt: rl.primary.resetsAt ?? null,
            }
          : null,
        secondary: rl.secondary
          ? {
              usedPercent: rl.secondary.usedPercent ?? 0,
              remainingPercent: Math.max(0, 100 - (rl.secondary.usedPercent ?? 0)),
              windowMins: rl.secondary.windowDurationMins ?? 10080,
              resetsAt: rl.secondary.resetsAt ?? null,
            }
          : null,
      };
    }
  }
  return {
    signedIn: Boolean(account),
    account,
    models,
    rateLimits,
  };
}

function summarizeItem(item) {
  if (!item || typeof item !== 'object') return null;
  switch (item.type) {
    case 'reasoning':
      return { type: 'reasoning', id: item.id, text: (item.text || '').slice(0, 2000) };
    case 'command_execution':
      return {
        type: 'command',
        id: item.id,
        command: (item.command || '').slice(0, 300),
        status: item.status,
        exitCode: item.exit_code ?? null,
        output: (item.aggregated_output || '').slice(0, 800),
      };
    case 'file_change':
      return {
        type: 'file_change',
        id: item.id,
        status: item.status,
        changes: Array.isArray(item.changes) ? item.changes.slice(0, 30) : [],
      };
    case 'web_search':
      return { type: 'web_search', id: item.id, query: item.query || '' };
    case 'todo_list':
      return { type: 'todo_list', id: item.id, items: Array.isArray(item.items) ? item.items.slice(0, 20) : [] };
    case 'error': {
      const msg = String(item.message || '');
      if (
        msg.includes('`[features].multi_agent` is deprecated') ||
        msg.includes('loading hooks from both')
      ) {
        return null;
      }
      return { type: 'error', id: item.id, message: msg };
    }
    case 'agent_message':
      return { type: 'agent_message', id: item.id, text: item.text || '' };
    default:
      return null;
  }
}

// Active streaming turns for responsive non-blocking UI polling
const activeJobs = new Map();

function pruneOldJobs() {
  const cutoff = Date.now() - 120 * 60_000;
  for (const [id, job] of activeJobs.entries()) {
    if (job.status !== 'running' && job.updatedAt < cutoff) {
      activeJobs.delete(id);
    }
  }
}

function isMissingRolloutError(err) {
  const msg = String(err?.message || err || '');
  return /no rollout found|thread\/resume failed|rollout.*not found/i.test(msg);
}

function buildPriorHistoryBlock(priorMessages) {
  const valid = (Array.isArray(priorMessages) ? priorMessages : []).filter(
    (m) => (m.role === 'user' || m.role === 'assistant') && m.text,
  );
  if (!valid.length) return '';
  const lines = valid.slice(-8).map((m) => {
    const roleTag = m.role === 'user' ? 'User' : 'Assistant';
    const body = String(m.text || '').slice(0, 2500);
    return `[${roleTag}]:\n${body}`;
  });
  return `<prior_conversation_history>\n${lines.join('\n\n')}\n</prior_conversation_history>`;
}

function getRunningJobForUi() {
  for (const job of activeJobs.values()) {
    if (job.status === 'running') {
      return serializeJob(job);
    }
  }
  return null;
}

async function createCodexInstance() {
  let accountType = 'chatgpt';
  try {
    const res = await appServer.request('account/read', { refreshToken: false });
    if (res?.account?.type) accountType = res.account.type;
  } catch {}
  const officialBaseUrl =
    accountType === 'apiKey'
      ? 'https://api.openai.com/v1'
      : 'https://chatgpt.com/backend-api/codex';
  return new Codex({
    codexPathOverride: CODEX_BIN,
    env: codexEnv(),
    config: {
      openai_base_url: officialBaseUrl,
    },
  });
}

function compactThreadsForUi(threads) {
  return threads.slice(0, 25).map((t) => ({
    localId: t.localId,
    codexThreadId: t.codexThreadId || null,
    title: t.title,
    model: t.model,
    reasoningEffort: t.reasoningEffort,
    workingDirectory: t.workingDirectory,
    sandboxMode: t.sandboxMode,
    updatedAt: t.updatedAt,
    messages: (t.messages || []).slice(-30).map((m) => ({
      ...m,
      text: typeof m.text === 'string' && m.text.length > 24_000 ? m.text.slice(0, 24_000) + '\n…[đã rút gọn]' : m.text,
    })),
  }));
}

async function startTurnJob(params) {
  pruneOldJobs();
  const state = await loadState();
  const prompt = params.prompt.trim();
  const reqCwd = params.workingDirectory ? normalizeFolderPath(params.workingDirectory) : '';
  const workingDirectory =
    reqCwd && existsSync(reqCwd)
      ? reqCwd
      : state.settings.workingDirectory && existsSync(state.settings.workingDirectory)
        ? state.settings.workingDirectory
        : homedir();
  const model = params.model || state.settings.model || undefined;
  const reasoningEffort = params.reasoningEffort || state.settings.reasoningEffort || 'medium';
  const sandboxMode = params.sandboxMode || state.settings.sandboxMode || 'read-only';

  // Save preferred settings & remember workingDirectory in projects
  state.settings = {
    ...state.settings,
    model: model || state.settings.model,
    reasoningEffort,
    sandboxMode,
    workingDirectory,
  };
  syncProjectsList(state.settings);

  let threadRec = params.localThreadId
    ? state.threads.find((t) => t.localId === params.localThreadId)
    : null;
  if (!threadRec) {
    threadRec = {
      localId: randomUUID(),
      codexThreadId: params.codexThreadId || null,
      title: prompt.slice(0, 64) + (prompt.length > 64 ? '…' : ''),
      model: model || '',
      reasoningEffort,
      workingDirectory,
      sandboxMode,
      updatedAt: Date.now(),
      messages: [],
    };
    state.threads.unshift(threadRec);
    if (state.threads.length > 35) state.threads.length = 35;
  } else {
    threadRec.model = model || threadRec.model;
    threadRec.reasoningEffort = reasoningEffort;
    threadRec.workingDirectory = workingDirectory;
    threadRec.sandboxMode = sandboxMode;
    threadRec.updatedAt = Date.now();
    // Move to top
    state.threads = [threadRec, ...state.threads.filter((t) => t.localId !== threadRec.localId)];
  }

  const rawImages = Array.isArray(params.images) ? params.images : [];
  const rawContextFiles = Array.isArray(params.contextFiles) ? params.contextFiles : [];
  const imageSet = new Set();
  const nonImageSet = new Set();

  for (const raw of rawImages) {
    const p = normalizeFolderPath(raw);
    if (p && existsSync(p)) imageSet.add(p);
  }
  for (const raw of rawContextFiles) {
    const p = normalizeFolderPath(raw);
    if (!p || !existsSync(p)) continue;
    if (isImagePath(p)) imageSet.add(p);
    else nonImageSet.add(p);
  }

  const imagePaths = [...imageSet].slice(0, 8);
  const filePaths = [...nonImageSet].slice(0, 12);

  const extraFolders = Array.isArray(params.additionalFolders)
    ? [
        ...new Set(
          params.additionalFolders
            .map(normalizeFolderPath)
            .filter((p) => {
              if (!p || p === workingDirectory) return false;
              try {
                return statSync(p).isDirectory();
              } catch {
                return false;
              }
            }),
        ),
      ].slice(0, 6)
    : [];

  const contextUrls = Array.isArray(params.contextUrls)
    ? [
        ...new Set(
          params.contextUrls
            .map((u) => String(u || '').trim())
            .filter((u) => /^https?:\/\/\S+/i.test(u)),
        ),
      ].slice(0, 8)
    : [];

  const refThreads = Array.isArray(params.mentionThreads)
    ? params.mentionThreads
        .map((id) => state.threads.find((t) => t.localId === id && t.localId !== threadRec.localId))
        .filter(Boolean)
        .slice(0, 4)
    : [];

  const useWebSearch = Boolean(params.webSearch ?? state.settings.webSearch) || contextUrls.length > 0;
  const priorMessages = [...(threadRec.messages || [])];

  threadRec.messages.push({
    id: randomUUID(),
    role: 'user',
    text: prompt,
    ...(imagePaths.length ? { images: imagePaths.map((p) => basename(p)) } : {}),
    ...(filePaths.length ? { files: filePaths.map((p) => basename(p)) } : {}),
    ...(extraFolders.length ? { folders: extraFolders.map((p) => basename(p) || p) } : {}),
    ...(contextUrls.length ? { urls: contextUrls } : {}),
    ...(refThreads.length ? { threads: refThreads.map((t) => t.title) } : {}),
    ...(useWebSearch ? { webSearch: true } : {}),
    createdAt: Date.now(),
  });
  await saveState(state);

  const jobId = randomUUID();
  const controller = new AbortController();
  const job = {
    jobId,
    localThreadId: threadRec.localId,
    codexThreadId: threadRec.codexThreadId,
    status: 'running', // 'running' | 'completed' | 'failed' | 'cancelled'
    startedAt: Date.now(),
    updatedAt: Date.now(),
    itemsById: new Map(),
    itemOrder: [],
    finalResponse: '',
    usage: null,
    error: null,
    controller,
  };
  activeJobs.set(jobId, job);

  // Run Codex SDK streaming turn asynchronously
  (async () => {
    try {
      const contextBlocks = [];

      if (extraFolders.length > 0) {
        contextBlocks.push(
          `<attached_folders>\n${extraFolders.map((d) => `- ${d}`).join('\n')}\n</attached_folders>`,
        );
      }

      if (contextUrls.length > 0) {
        contextBlocks.push(
          `<attached_urls>\n${contextUrls.map((u) => `- ${u}`).join('\n')}\n</attached_urls>`,
        );
      }

      if (refThreads.length > 0) {
        const threadSnippets = refThreads.map((t) => {
          const tail = (t.messages || [])
            .slice(-6)
            .map((m) => `[${m.role}]: ${String(m.text || '').slice(0, 1200)}`)
            .join('\n');
          return `<referenced_conversation title="${t.title}">\n${tail}\n</referenced_conversation>`;
        });
        contextBlocks.push(threadSnippets.join('\n\n'));
      }

      if (filePaths.length > 0) {
        const snippets = (await Promise.all(filePaths.map((fp) => readContextFileSnippet(fp)))).filter(Boolean);
        if (snippets.length > 0) {
          const formatted = snippets.map((s) => {
            if (s.binary) {
              return `<attached_file path="${s.path}" size_bytes="${s.size}" binary="true">\n[Binary file on disk — inspect directly via path if needed]\n</attached_file>`;
            }
            const truncNote = s.truncated ? `\n… [Truncated at 24 KB; full file (${s.size} bytes) is at ${s.path}]` : '';
            return `<attached_file path="${s.path}" size_bytes="${s.size}">\n${s.content}${truncNote}\n</attached_file>`;
          });
          contextBlocks.push(`<attached_files>\n${formatted.join('\n\n')}\n</attached_files>`);
        }
      }

      const basePrompt =
        contextBlocks.length > 0 ? `${contextBlocks.join('\n\n')}\n\n${prompt}` : prompt;
      const historyBlock = buildPriorHistoryBlock(priorMessages);

      const codex = await createCodexInstance();
      const threadOpts = {
        ...(model ? { model } : {}),
        modelReasoningEffort: reasoningEffort,
        sandboxMode,
        workingDirectory,
        ...(extraFolders.length > 0 ? { additionalDirectories: extraFolders } : {}),
        ...(useWebSearch ? { webSearchMode: 'live' } : {}),
        skipGitRepoCheck: true,
        approvalPolicy: 'never',
      };

      const executeStreamAttempt = async (resumeId) => {
        const thread = resumeId
          ? codex.resumeThread(resumeId, threadOpts)
          : codex.startThread(threadOpts);
        const promptForAttempt =
          !resumeId && historyBlock ? `${historyBlock}\n\n${basePrompt}` : basePrompt;
        const turnInput = imagePaths.length
          ? [
              { type: 'text', text: promptForAttempt },
              ...imagePaths.map((path) => ({ type: 'local_image', path })),
            ]
          : promptForAttempt;

        const { events } = await thread.runStreamed(turnInput, { signal: controller.signal });
        for await (const ev of events) {
          job.updatedAt = Date.now();
          if (ev.type === 'thread.started' && ev.thread_id) {
            job.codexThreadId = ev.thread_id;
            threadRec.codexThreadId = ev.thread_id;
          } else if (ev.type === 'item.started' || ev.type === 'item.updated' || ev.type === 'item.completed') {
            const summary = summarizeItem(ev.item);
            if (summary) {
              const key = summary.id || String(job.itemOrder.length);
              if (!job.itemsById.has(key)) job.itemOrder.push(key);
              job.itemsById.set(key, summary);
              if (summary.type === 'agent_message' && summary.text) {
                job.finalResponse = summary.text;
              }
            }
          } else if (ev.type === 'turn.completed') {
            job.usage = ev.usage || null;
          } else if (ev.type === 'turn.failed') {
            throw new Error(ev.error?.message || 'Codex turn thất bại.');
          } else if (ev.type === 'error') {
            throw new Error(ev.message || 'Lỗi từ Codex.');
          }
        }

        if (thread.id) {
          job.codexThreadId = thread.id;
          threadRec.codexThreadId = thread.id;
        }
      };

      try {
        await executeStreamAttempt(threadRec.codexThreadId);
      } catch (firstErr) {
        if (threadRec.codexThreadId && !controller.signal.aborted && isMissingRolloutError(firstErr)) {
          // Rollout session was cleared or account switched — seamlessly start a fresh thread seeded with history
          threadRec.codexThreadId = null;
          job.codexThreadId = null;
          job.itemsById.clear();
          job.itemOrder.length = 0;
          job.finalResponse = '';
          await executeStreamAttempt(null);
        } else {
          throw firstErr;
        }
      }

      const activity = job.itemOrder
        .map((k) => job.itemsById.get(k))
        .filter((it) => it && it.type !== 'agent_message');

      threadRec.messages.push({
        id: randomUUID(),
        role: 'assistant',
        text: job.finalResponse || '(Không có nội dung văn bản trả về)',
        model: model || 'default',
        reasoningEffort,
        usage: job.usage,
        activity,
        durationMs: Date.now() - job.startedAt,
        createdAt: Date.now(),
      });
      threadRec.updatedAt = Date.now();
      await saveState(state);

      job.status = 'completed';
      job.updatedAt = Date.now();
    } catch (err) {
      job.updatedAt = Date.now();
      if (controller.signal.aborted) {
        job.status = 'cancelled';
        job.error = 'Đã hủy bởi người dùng.';
      } else {
        job.status = 'failed';
        job.error = err?.message || String(err);
      }
      threadRec.messages.push({
        id: randomUUID(),
        role: 'error',
        text: job.error,
        createdAt: Date.now(),
      });
      threadRec.updatedAt = Date.now();
      await saveState(state).catch(() => {});
    }
  })();

  return {
    jobId,
    localThreadId: threadRec.localId,
    thread: compactThreadsForUi([threadRec])[0],
  };
}

function serializeJob(job) {
  const items = job.itemOrder.map((k) => job.itemsById.get(k)).filter(Boolean);
  return {
    jobId: job.jobId,
    localThreadId: job.localThreadId,
    codexThreadId: job.codexThreadId,
    status: job.status,
    elapsedMs: Date.now() - job.startedAt,
    finalResponse: job.finalResponse,
    activity: items.filter((it) => it.type !== 'agent_message'),
    usage: job.usage,
    error: job.error,
  };
}

// --- MCP Server Setup ---
const server = new McpServer({
  name: 'agy-codex',
  version: SERVER_VERSION,
});

registerAppResource(
  server,
  'Codex Workspace UI',
  APP_URI,
  {
    description: 'Official OpenAI Codex CLI & App Server workspace inside Antigravity.',
    _meta: {
      ui: {
        prefersBorder: false,
      },
    },
  },
  async () => {
    const html = await readFile(HTML_PATH, 'utf8');
    return {
      contents: [
        {
          uri: APP_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: html,
          _meta: {
            ui: {
              prefersBorder: false,
            },
          },
        },
      ],
    };
  },
);

// 1. Main UI entrypoint tool (Sidebar global + Side Pane aux_pane + inline)
registerAppTool(
  server,
  'open_codex',
  {
    title: 'Codex',
    description:
      'Open the official OpenAI Codex panel inside Antigravity to sign in with a ChatGPT/Codex account, inspect available Codex models and rate limits, and chat using Codex models.',
    inputSchema: z.object({
      workingDirectory: z.string().optional().describe('Optional default working directory for Codex tasks'),
    }),
    annotations: { readOnlyHint: true, openWorldHint: true },
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'Codex' },
          { type: 'global', title: 'Codex' },
        ],
      },
    },
  },
  async (args = {}) => {
    const [snapshot, state] = await Promise.all([fetchAccountSnapshot(), loadState()]);
    if (args.workingDirectory && existsSync(args.workingDirectory)) {
      state.settings.workingDirectory = args.workingDirectory;
      await saveState(state);
    }
    if (!state.settings.model && snapshot.models.length > 0) {
      const def = snapshot.models.find((m) => m.isDefault) || snapshot.models[0];
      state.settings.model = def.id;
      state.settings.reasoningEffort = def.defaultEffort || 'medium';
    }
    const drive = await detectGoogleDriveStatus(state.settings);
    const summaryText = snapshot.signedIn
      ? `Codex ready (${snapshot.account.type}${snapshot.account.email ? ': ' + snapshot.account.email : ''}, ${snapshot.models.length} models).`
      : 'Codex is not signed in yet. Open the Codex panel to sign in with ChatGPT/Codex or an OpenAI API key.';

    return {
      content: [{ type: 'text', text: summaryText }],
      structuredContent: {
        ...snapshot,
        settings: state.settings,
        projects: enrichProjects(state.settings),
        threads: compactThreadsForUi(state.threads),
        drive,
        activeJob: getRunningJobForUi(),
      },
    };
  },
);

// 2. Model-callable tool: delegate a prompt / code review / coding task to Codex
registerAppTool(
  server,
  'ask_codex',
  {
    title: 'Ask Codex',
    description:
      'Send a prompt or coding task to the user\'s signed-in OpenAI Codex account via the official @openai/codex-sdk. Returns Codex\'s response, threadId (for follow-up turns), and token usage. Defaults to read-only sandbox for safety.',
    inputSchema: z.object({
      prompt: z.string().min(1).describe('The task or question for Codex'),
      model: z.string().optional().describe('Optional Codex model ID (e.g. gpt-6.2-sol, gpt-6.2-astra)'),
      reasoningEffort: z
        .enum(['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'])
        .optional()
        .describe('Reasoning effort level (default: medium)'),
      workingDirectory: z.string().optional().describe('Working directory path for Codex'),
      sandboxMode: z
        .enum(['read-only', 'workspace-write'])
        .optional()
        .describe('Sandbox mode (default: read-only; set workspace-write only when user asks Codex to edit files)'),
      threadId: z.string().optional().describe('Optional existing Codex thread ID to continue a conversation'),
    }),
    annotations: { openWorldHint: true },
    _meta: {
      ui: {
        visibility: ['model', 'app'],
      },
    },
  },
  async (args) => {
    const state = await loadState();
    const workingDirectory =
      args.workingDirectory && existsSync(args.workingDirectory)
        ? args.workingDirectory
        : state.settings.workingDirectory && existsSync(state.settings.workingDirectory)
          ? state.settings.workingDirectory
          : homedir();
    const model = args.model || state.settings.model || undefined;
    const reasoningEffort = args.reasoningEffort || 'medium';
    const sandboxMode = args.sandboxMode || 'read-only';

    const codex = await createCodexInstance();
    const threadOpts = {
      ...(model ? { model } : {}),
      modelReasoningEffort: reasoningEffort,
      sandboxMode,
      workingDirectory,
      skipGitRepoCheck: true,
      approvalPolicy: 'never',
    };
    let thread = args.threadId
      ? codex.resumeThread(args.threadId, threadOpts)
      : codex.startThread(threadOpts);

    let turn;
    try {
      turn = await thread.run(args.prompt);
    } catch (err) {
      if (args.threadId && isMissingRolloutError(err)) {
        thread = codex.startThread(threadOpts);
        turn = await thread.run(args.prompt);
      } else {
        throw err;
      }
    }
    const usage = turn.usage || null;
    const header = [
      `[Codex ${model || 'default'} · effort=${reasoningEffort} · sandbox=${sandboxMode}]`,
      thread.id ? `threadId: ${thread.id}` : '',
      usage
        ? `usage: in=${usage.input_tokens ?? 0}, cached=${usage.cached_input_tokens ?? 0}, out=${usage.output_tokens ?? 0}`
        : '',
    ]
      .filter(Boolean)
      .join(' | ');

    return {
      content: [
        {
          type: 'text',
          text: `${header}\n\n${turn.finalResponse || '(No response text)'}`,
        },
      ],
      structuredContent: {
        threadId: thread.id,
        model: model || 'default',
        reasoningEffort,
        sandboxMode,
        finalResponse: turn.finalResponse,
        usage,
        activity: (turn.items || []).map(summarizeItem).filter((it) => it && it.type !== 'agent_message'),
      },
    };
  },
);

// --- App-Only Tools (UI <-> Server) ---

registerAppTool(
  server,
  'codex_status',
  {
    title: 'Refresh Codex account and models',
    description: 'Fetch signed-in Codex account info, rate limits, available models, and saved threads.',
    inputSchema: z.object({}),
    _meta: { ui: { visibility: ['app'] } },
  },
  async () => {
    const [snapshot, state] = await Promise.all([fetchAccountSnapshot(), loadState()]);
    if (!state.settings.model && snapshot.models.length > 0) {
      const def = snapshot.models.find((m) => m.isDefault) || snapshot.models[0];
      state.settings.model = def.id;
      state.settings.reasoningEffort = def.defaultEffort || 'medium';
    }
    const drive = await detectGoogleDriveStatus(state.settings);
    return {
      content: [{ type: 'text', text: snapshot.signedIn ? 'Signed in' : 'Signed out' }],
      structuredContent: {
        ...snapshot,
        settings: state.settings,
        projects: enrichProjects(state.settings),
        threads: compactThreadsForUi(state.threads),
        drive,
        activeJob: getRunningJobForUi(),
      },
    };
  },
);

registerAppTool(
  server,
  'codex_login_start',
  {
    title: 'Start official Codex sign-in',
    description: 'Initiate ChatGPT OAuth, Device Code, or API Key login via official codex app-server.',
    inputSchema: z.object({
      type: z.enum(['chatgpt', 'chatgptDeviceCode', 'apiKey']),
      apiKey: z.string().optional(),
    }),
    _meta: { ui: { visibility: ['app'] } },
  },
  async (args) => {
    const params =
      args.type === 'apiKey'
        ? { type: 'apiKey', apiKey: (args.apiKey || '').trim() }
        : { type: args.type };
    if (args.type === 'apiKey' && !params.apiKey) {
      throw new Error('Vui lòng nhập OpenAI API key.');
    }
    const res = await appServer.request('account/login/start', params);
    const snapshot = args.type === 'apiKey' ? await fetchAccountSnapshot() : null;
    return {
      content: [{ type: 'text', text: `Login started (${args.type})` }],
      structuredContent: {
        login: res,
        snapshot,
      },
    };
  },
);

registerAppTool(
  server,
  'codex_login_poll',
  {
    title: 'Check pending Codex login status',
    description: 'Poll completion of an in-flight ChatGPT OAuth login.',
    inputSchema: z.object({
      loginId: z.string(),
    }),
    _meta: { ui: { visibility: ['app'] } },
  },
  async (args) => {
    const ev = appServer.consumeLoginEvent(args.loginId);
    if (ev) {
      const snapshot = ev.success ? await fetchAccountSnapshot() : null;
      return {
        content: [{ type: 'text', text: ev.success ? 'Login succeeded' : 'Login failed' }],
        structuredContent: {
          done: true,
          success: ev.success,
          error: ev.error,
          snapshot,
        },
      };
    }
    return {
      content: [{ type: 'text', text: 'Pending' }],
      structuredContent: { done: false },
    };
  },
);

registerAppTool(
  server,
  'codex_login_cancel',
  {
    title: 'Cancel pending Codex login',
    description: 'Cancel an in-flight OAuth login attempt.',
    inputSchema: z.object({ loginId: z.string() }),
    _meta: { ui: { visibility: ['app'] } },
  },
  async (args) => {
    await appServer.request('account/login/cancel', { loginId: args.loginId }).catch(() => {});
    return {
      content: [{ type: 'text', text: 'Cancelled' }],
      structuredContent: { cancelled: true },
    };
  },
);

registerAppTool(
  server,
  'codex_logout',
  {
    title: 'Sign out of Codex',
    description: 'Sign out of the currently authenticated Codex account.',
    inputSchema: z.object({}),
    _meta: { ui: { visibility: ['app'] } },
  },
  async () => {
    await appServer.request('account/logout', undefined);
    const snapshot = await fetchAccountSnapshot();
    return {
      content: [{ type: 'text', text: 'Signed out' }],
      structuredContent: snapshot,
    };
  },
);

registerAppTool(
  server,
  'codex_turn_start',
  {
    title: 'Start a Codex turn',
    description: 'Start a non-blocking Codex SDK turn and return a jobId for live polling.',
    inputSchema: z.object({
      prompt: z.string().min(1),
      localThreadId: z.string().optional(),
      codexThreadId: z.string().optional(),
      model: z.string().optional(),
      reasoningEffort: z.enum(['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']).optional(),
      workingDirectory: z.string().optional(),
      sandboxMode: z.enum(['read-only', 'workspace-write']).optional(),
      images: z.array(z.string()).max(8).optional(),
      contextFiles: z.array(z.string()).max(12).optional(),
      additionalFolders: z.array(z.string()).max(6).optional(),
      contextUrls: z.array(z.string()).max(8).optional(),
      mentionThreads: z.array(z.string()).max(4).optional(),
      webSearch: z.boolean().optional(),
    }),
    _meta: { ui: { visibility: ['app'] } },
  },
  async (args) => {
    const started = await startTurnJob(args);
    return {
      content: [{ type: 'text', text: `Started job ${started.jobId}` }],
      structuredContent: started,
    };
  },
);

registerAppTool(
  server,
  'codex_turn_poll',
  {
    title: 'Poll an active Codex turn',
    description: 'Read live progress, reasoning, tool activity, and completion status for a Codex job.',
    inputSchema: z.object({ jobId: z.string() }),
    _meta: { ui: { visibility: ['app'] } },
  },
  async (args) => {
    const job = activeJobs.get(args.jobId);
    if (!job) {
      return {
        content: [{ type: 'text', text: 'Job not found' }],
        structuredContent: { found: false },
      };
    }
    const serialized = serializeJob(job);
    const state = job.status !== 'running' ? await loadState() : null;
    const updatedThread = state
      ? compactThreadsForUi(state.threads.filter((t) => t.localId === job.localThreadId))[0] || null
      : null;
    return {
      content: [{ type: 'text', text: serialized.status }],
      structuredContent: {
        found: true,
        job: serialized,
        thread: updatedThread,
      },
    };
  },
);

registerAppTool(
  server,
  'codex_turn_cancel',
  {
    title: 'Cancel an active Codex turn',
    description: 'Abort a running Codex turn.',
    inputSchema: z.object({ jobId: z.string() }),
    _meta: { ui: { visibility: ['app'] } },
  },
  async (args) => {
    const job = activeJobs.get(args.jobId);
    if (job && job.status === 'running') {
      job.controller.abort();
    }
    return {
      content: [{ type: 'text', text: 'Abort requested' }],
      structuredContent: { ok: true },
    };
  },
);

registerAppTool(
  server,
  'codex_thread_delete',
  {
    title: 'Delete a saved Codex thread from panel history',
    description: 'Remove a thread entry from the plugin history.',
    inputSchema: z.object({ localThreadId: z.string() }),
    _meta: { ui: { visibility: ['app'] } },
  },
  async (args) => {
    const state = await loadState();
    state.threads = state.threads.filter((t) => t.localId !== args.localThreadId);
    await saveState(state);
    return {
      content: [{ type: 'text', text: 'Deleted' }],
      structuredContent: { threads: compactThreadsForUi(state.threads) },
    };
  },
);

registerAppTool(
  server,
  'codex_thread_fork',
  {
    title: 'Branch a Codex conversation from a specific message',
    description: 'Create a branched thread copying history up to the selected message.',
    inputSchema: z.object({
      localThreadId: z.string(),
      upToMessageIndex: z.number().int().min(0),
    }),
    _meta: { ui: { visibility: ['app'] } },
  },
  async (args) => {
    const state = await loadState();
    const src = state.threads.find((t) => t.localId === args.localThreadId);
    if (!src) {
      return { content: [{ type: 'text', text: 'Not found' }], structuredContent: { ok: false } };
    }
    const sliced = (src.messages || []).slice(0, args.upToMessageIndex + 1);
    const forked = {
      localId: randomUUID(),
      codexThreadId: null,
      title: `Nhánh: ${src.title}`.slice(0, 68),
      model: src.model,
      reasoningEffort: src.reasoningEffort,
      workingDirectory: src.workingDirectory,
      sandboxMode: src.sandboxMode,
      updatedAt: Date.now(),
      messages: sliced,
    };
    state.threads.unshift(forked);
    if (state.threads.length > 35) state.threads.length = 35;
    await saveState(state);
    return {
      content: [{ type: 'text', text: 'Forked' }],
      structuredContent: {
        ok: true,
        newThreadId: forked.localId,
        threads: compactThreadsForUi(state.threads),
      },
    };
  },
);

registerAppTool(
  server,
  'codex_pick_image_dialog',
  {
    title: 'Pick an image file on macOS',
    description: 'Open macOS Finder file dialog filtered to images and return POSIX path.',
    inputSchema: z.object({}),
    _meta: { ui: { visibility: ['app'] } },
  },
  async () => {
    if (process.platform !== 'darwin') {
      return { content: [{ type: 'text', text: 'Unsupported' }], structuredContent: { ok: false } };
    }
    try {
      const { stdout } = await execFileAsync(
        '/usr/bin/osascript',
        ['-e', 'POSIX path of (choose file of type {"public.image"} with prompt "Chọn ảnh đính kèm cho Codex:")'],
        { timeout: 120_000 },
      );
      const imagePath = normalizeFolderPath(stdout);
      return {
        content: [{ type: 'text', text: imagePath }],
        structuredContent: {
          ok: Boolean(imagePath),
          imagePath,
          name: basename(imagePath),
        },
      };
    } catch {
      return { content: [{ type: 'text', text: 'Cancelled' }], structuredContent: { ok: false, cancelled: true } };
    }
  },
);

registerAppTool(
  server,
  'codex_save_settings',
  {
    title: 'Persist default Codex panel settings',
    description: 'Save selected model, reasoning effort, sandbox mode, working directory, saved workspaces, and favorite models.',
    inputSchema: z.object({
      model: z.string().optional(),
      reasoningEffort: z.string().optional(),
      sandboxMode: z.enum(['read-only', 'workspace-write']).optional(),
      workingDirectory: z.string().optional(),
      savedWorkspaces: z.array(z.string()).max(25).optional(),
      favoriteModels: z.array(z.string()).max(15).optional(),
      webSearch: z.boolean().optional(),
      driveFolderPath: z.string().optional(),
    }),
    _meta: { ui: { visibility: ['app'] } },
  },
  async (args) => {
    const state = await loadState();
    const patch = { ...args };
    if (patch.workingDirectory) {
      patch.workingDirectory = normalizeFolderPath(patch.workingDirectory);
    }
    if (typeof patch.driveFolderPath === 'string') {
      patch.driveFolderPath = patch.driveFolderPath.trim() ? normalizeFolderPath(patch.driveFolderPath) : '';
    }
    state.settings = { ...state.settings, ...patch };
    syncProjectsList(state.settings);
    await saveState(state);
    const drive = await detectGoogleDriveStatus(state.settings);
    return {
      content: [{ type: 'text', text: 'Saved' }],
      structuredContent: {
        settings: state.settings,
        projects: enrichProjects(state.settings),
        drive,
      },
    };
  },
);

registerAppTool(
  server,
  'codex_project_add',
  {
    title: 'Add a project folder by path',
    description: 'Validate, optionally create, and register a project folder path for Codex.',
    inputSchema: z.object({
      folderPath: z.string().min(1),
      name: z.string().max(80).optional(),
      createIfMissing: z.boolean().optional(),
    }),
    _meta: { ui: { visibility: ['app'] } },
  },
  async (args) => {
    const resolvedPath = normalizeFolderPath(args.folderPath);
    if (!resolvedPath) {
      return {
        content: [{ type: 'text', text: 'Empty path' }],
        structuredContent: { ok: false, code: 'EMPTY', message: 'Vui lòng nhập đường dẫn thư mục dự án.' },
      };
    }

    let exists = false;
    let isDir = false;
    try {
      const st = statSync(resolvedPath);
      exists = true;
      isDir = st.isDirectory();
    } catch {}

    if (!exists) {
      if (!args.createIfMissing) {
        return {
          content: [{ type: 'text', text: `Folder not found: ${resolvedPath}` }],
          structuredContent: {
            ok: false,
            code: 'NOT_FOUND',
            resolvedPath,
            message: `Thư mục chưa tồn tại: ${resolvedPath}`,
          },
        };
      }
      try {
        await mkdir(resolvedPath, { recursive: true });
      } catch (err) {
        return {
          content: [{ type: 'text', text: `Failed to create folder: ${err.message}` }],
          structuredContent: {
            ok: false,
            code: 'CREATE_FAILED',
            resolvedPath,
            message: `Không tạo được thư mục: ${err.message}`,
          },
        };
      }
    } else if (!isDir) {
      return {
        content: [{ type: 'text', text: `Not a directory: ${resolvedPath}` }],
        structuredContent: {
          ok: false,
          code: 'NOT_DIR',
          resolvedPath,
          parentDir: dirname(resolvedPath),
          message: 'Đường dẫn này là một file, không phải thư mục (folder).',
        },
      };
    }

    const state = await loadState();
    syncProjectsList(state.settings);
    const projectName = (args.name || '').trim() || defaultProjectName(resolvedPath);
    const others = (state.settings.projects || []).filter((p) => p.path !== resolvedPath);
    state.settings.projects = [{ path: resolvedPath, name: projectName, addedAt: Date.now() }, ...others].slice(0, 25);
    state.settings.workingDirectory = resolvedPath;
    state.settings.savedWorkspaces = state.settings.projects.map((p) => p.path);
    await saveState(state);

    return {
      content: [{ type: 'text', text: `Added project ${projectName} (${resolvedPath})` }],
      structuredContent: {
        ok: true,
        resolvedPath,
        projectName,
        settings: state.settings,
        projects: enrichProjects(state.settings),
      },
    };
  },
);

registerAppTool(
  server,
  'codex_project_remove',
  {
    title: 'Remove a project folder from saved list',
    description: 'Remove a project path from the Codex plugin saved list (does not delete files on disk).',
    inputSchema: z.object({
      folderPath: z.string().min(1),
    }),
    _meta: { ui: { visibility: ['app'] } },
  },
  async (args) => {
    const target = normalizeFolderPath(args.folderPath);
    const state = await loadState();
    syncProjectsList(state.settings);
    state.settings.projects = (state.settings.projects || []).filter((p) => p.path !== target);
    if (state.settings.projects.length === 0) {
      const fallback = homedir();
      state.settings.projects = [{ path: fallback, name: defaultProjectName(fallback), addedAt: Date.now() }];
    }
    if (state.settings.workingDirectory === target) {
      state.settings.workingDirectory = state.settings.projects[0].path;
    }
    state.settings.savedWorkspaces = state.settings.projects.map((p) => p.path);
    await saveState(state);

    return {
      content: [{ type: 'text', text: `Removed project ${target}` }],
      structuredContent: {
        ok: true,
        settings: state.settings,
        projects: enrichProjects(state.settings),
      },
    };
  },
);

registerAppTool(
  server,
  'codex_browse_dirs',
  {
    title: 'Browse subdirectories for folder selection',
    description: 'Read-only directory listing to help pick a project folder path.',
    inputSchema: z.object({
      dirPath: z.string().optional(),
    }),
    _meta: { ui: { visibility: ['app'] } },
  },
  async (args = {}) => {
    const state = await loadState();
    let candidate = args.dirPath ? normalizeFolderPath(args.dirPath) : state.settings.workingDirectory || homedir();
    while (candidate && candidate !== '/' && (!existsSync(candidate) || !statSync(candidate).isDirectory())) {
      candidate = dirname(candidate);
    }
    if (!candidate || !existsSync(candidate)) candidate = homedir();

    const entries = await readdir(candidate, { withFileTypes: true }).catch(() => []);
    const subdirs = entries
      .filter((e) => e.isDirectory() && (!e.name.startsWith('.') || e.name === '.gemini'))
      .map((e) => {
        const full = join(candidate, e.name);
        return {
          name: e.name,
          path: full,
          isGit: existsSync(join(full, '.git')),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 80);

    const home = homedir();
    const quickRoots = [
      { label: 'Home (~)', path: home },
      { label: 'Desktop', path: join(home, 'Desktop') },
      { label: 'Documents', path: join(home, 'Documents') },
      { label: 'Downloads', path: join(home, 'Downloads') },
      { label: 'Antigravity Scratch', path: join(home, '.gemini', 'antigravity', 'scratch') },
    ].filter((r) => existsSync(r.path));

    return {
      content: [{ type: 'text', text: `Browsing ${candidate}` }],
      structuredContent: {
        currentDir: candidate,
        parentDir: candidate === '/' ? null : dirname(candidate),
        subdirs,
        quickRoots,
        supportsNativePicker: process.platform === 'darwin',
      },
    };
  },
);

registerAppTool(
  server,
  'codex_pick_folder_dialog',
  {
    title: 'Open native OS folder chooser',
    description: 'Open OS folder picker dialog and return the chosen folder path.',
    inputSchema: z.object({}),
    _meta: { ui: { visibility: ['app'] } },
  },
  async () => {
    try {
      let stdout = '';
      if (process.platform === 'darwin') {
        const res = await execFileAsync(
          '/usr/bin/osascript',
          ['-e', 'POSIX path of (choose folder with prompt "Chọn thư mục cho Codex:")'],
          { timeout: 120_000 },
        );
        stdout = res.stdout;
      } else if (process.platform === 'win32') {
        const psScript =
          'Add-Type -AssemblyName System.Windows.Forms; $f = New-Object System.Windows.Forms.FolderBrowserDialog; if ($f.ShowDialog() -eq "OK") { Write-Output $f.SelectedPath }';
        const res = await execFileAsync('powershell.exe', ['-NoProfile', '-Sta', '-Command', psScript], {
          timeout: 120_000,
        });
        stdout = res.stdout;
      } else {
        const res = await execFileAsync('zenity', ['--file-selection', '--directory'], { timeout: 120_000 });
        stdout = res.stdout;
      }
      const folderPath = normalizeFolderPath(stdout);
      if (!folderPath) {
        return { content: [{ type: 'text', text: 'Cancelled' }], structuredContent: { ok: false, cancelled: true } };
      }
      return {
        content: [{ type: 'text', text: folderPath }],
        structuredContent: { ok: true, folderPath, name: basename(folderPath) || folderPath },
      };
    } catch {
      return {
        content: [{ type: 'text', text: 'Cancelled' }],
        structuredContent: { ok: false, cancelled: true },
      };
    }
  },
);

registerAppTool(
  server,
  'codex_pick_files_dialog',
  {
    title: 'Open native OS multi-file chooser',
    description: 'Open OS file picker dialog allowing multiple files of any type to attach as Codex context.',
    inputSchema: z.object({}),
    _meta: { ui: { visibility: ['app'] } },
  },
  async () => {
    try {
      let stdout = '';
      if (process.platform === 'darwin') {
        const res = await execFileAsync(
          '/usr/bin/osascript',
          [
            '-e',
            'set chosenFiles to choose file with prompt "Chọn file đính kèm cho Codex:" with multiple selections allowed',
            '-e',
            'set outLines to {}',
            '-e',
            'repeat with f in chosenFiles',
            '-e',
            'set end of outLines to POSIX path of f',
            '-e',
            'end repeat',
            '-e',
            "set AppleScript's text item delimiters to linefeed",
            '-e',
            'return outLines as text',
          ],
          { timeout: 120_000 },
        );
        stdout = res.stdout;
      } else if (process.platform === 'win32') {
        const psScript =
          'Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.OpenFileDialog; $d.Multiselect = $true; if ($d.ShowDialog() -eq "OK") { $d.FileNames | ForEach-Object { Write-Output $_ } }';
        const res = await execFileAsync('powershell.exe', ['-NoProfile', '-Sta', '-Command', psScript], {
          timeout: 120_000,
        });
        stdout = res.stdout;
      } else {
        const res = await execFileAsync('zenity', ['--file-selection', '--multiple', '--separator=\n'], {
          timeout: 120_000,
        });
        stdout = res.stdout;
      }

      const rawLines = String(stdout || '')
        .split(/\r?\n/)
        .map((l) => normalizeFolderPath(l))
        .filter((p) => p && existsSync(p));

      if (!rawLines.length) {
        return { content: [{ type: 'text', text: 'Cancelled' }], structuredContent: { ok: false, cancelled: true } };
      }

      const files = rawLines.map((p) => {
        let size = 0;
        try {
          size = statSync(p).size;
        } catch {}
        return {
          path: p,
          name: basename(p),
          isImage: isImagePath(p),
          size,
        };
      });

      return {
        content: [{ type: 'text', text: `Picked ${files.length} file(s)` }],
        structuredContent: { ok: true, files },
      };
    } catch {
      return {
        content: [{ type: 'text', text: 'Cancelled' }],
        structuredContent: { ok: false, cancelled: true },
      };
    }
  },
);

registerAppTool(
  server,
  'codex_list_workspace_files',
  {
    title: 'List workspace files and folders for @ Mentions',
    description: 'Search files and subdirectories in the current project folder for @ mention autocomplete.',
    inputSchema: z.object({
      workingDirectory: z.string().optional(),
      query: z.string().max(120).optional(),
    }),
    _meta: { ui: { visibility: ['app'] } },
  },
  async (args = {}) => {
    const state = await loadState();
    const candidate = args.workingDirectory
      ? normalizeFolderPath(args.workingDirectory)
      : state.settings.workingDirectory || homedir();
    const rootDir = candidate && existsSync(candidate) ? candidate : homedir();
    const files = await walkWorkspaceFiles(rootDir, args.query || '');
    return {
      content: [{ type: 'text', text: `${files.length} workspace items` }],
      structuredContent: {
        rootDir,
        files,
      },
    };
  },
);

registerAppTool(
  server,
  'codex_browse_entries',
  {
    title: 'Browse directories and files for Add Context / Drive',
    description: 'Read-only directory listing returning both folders and files.',
    inputSchema: z.object({
      dirPath: z.string().optional(),
    }),
    _meta: { ui: { visibility: ['app'] } },
  },
  async (args = {}) => {
    const state = await loadState();
    const drive = await detectGoogleDriveStatus(state.settings);
    let candidate = args.dirPath
      ? normalizeFolderPath(args.dirPath)
      : drive.mounts[0]?.path || state.settings.workingDirectory || homedir();
    while (candidate && candidate !== '/' && (!existsSync(candidate) || !statSync(candidate).isDirectory())) {
      candidate = dirname(candidate);
    }
    if (!candidate || !existsSync(candidate)) candidate = homedir();

    const dirents = await readdir(candidate, { withFileTypes: true }).catch(() => []);
    const entries = dirents
      .filter((e) => !e.name.startsWith('.') || e.name === '.env.example')
      .map((e) => {
        const full = join(candidate, e.name);
        const isDir = e.isDirectory();
        let size = 0;
        if (!isDir) {
          try {
            size = statSync(full).size;
          } catch {}
        }
        return {
          name: e.name,
          path: full,
          isDir,
          isImage: !isDir && isImagePath(e.name),
          size,
        };
      })
      .sort((a, b) => {
        if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
        return a.name.localeCompare(b.name);
      })
      .slice(0, 120);

    const home = homedir();
    const quickRoots = [
      ...drive.mounts.map((m) => ({ label: m.label, path: m.path, isDrive: true })),
      { label: 'Dự án hiện tại', path: state.settings.workingDirectory || home },
      { label: 'Desktop', path: join(home, 'Desktop') },
      { label: 'Documents', path: join(home, 'Documents') },
      { label: 'Downloads', path: join(home, 'Downloads') },
    ].filter((r) => r.path && existsSync(r.path));

    return {
      content: [{ type: 'text', text: `Browsing ${candidate}` }],
      structuredContent: {
        currentDir: candidate,
        parentDir: candidate === '/' ? null : dirname(candidate),
        entries,
        quickRoots,
        drive,
      },
    };
  },
);

registerAppTool(
  server,
  'codex_resolve_path',
  {
    title: 'Validate and resolve a local file or folder path',
    description: 'Check whether a pasted path is an existing file or folder for Add Context.',
    inputSchema: z.object({
      targetPath: z.string().min(1),
    }),
    _meta: { ui: { visibility: ['app'] } },
  },
  async (args) => {
    const norm = normalizeFolderPath(args.targetPath);
    if (!norm || !existsSync(norm)) {
      return {
        content: [{ type: 'text', text: 'Not found' }],
        structuredContent: {
          ok: false,
          path: norm,
          message: `Không tìm thấy đường dẫn: ${norm || args.targetPath}`,
        },
      };
    }
    try {
      const st = statSync(norm);
      const isDir = st.isDirectory();
      const isFile = st.isFile();
      return {
        content: [{ type: 'text', text: norm }],
        structuredContent: {
          ok: isDir || isFile,
          path: norm,
          name: basename(norm) || norm,
          isDir,
          isFile,
          isImage: isFile && isImagePath(norm),
          size: isFile ? st.size : 0,
        },
      };
    } catch (err) {
      return {
        content: [{ type: 'text', text: 'Error' }],
        structuredContent: { ok: false, path: norm, message: err?.message || String(err) },
      };
    }
  },
);

registerAppTool(
  server,
  'codex_drive_status',
  {
    title: 'Check Google Drive local sync mount status',
    description: 'Check whether Google Drive for Desktop or a linked Drive folder is available locally.',
    inputSchema: z.object({}),
    _meta: { ui: { visibility: ['app'] } },
  },
  async () => {
    const state = await loadState();
    const drive = await detectGoogleDriveStatus(state.settings);
    return {
      content: [{ type: 'text', text: drive.connected ? 'Drive connected' : 'Drive not connected' }],
      structuredContent: drive,
    };
  },
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('[agy-codex mcp] Fatal error:', err);
  process.exit(1);
});
