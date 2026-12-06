import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';

const app = new App({ name: 'Codex', version: '0.4.0' }, {});

const EFFORT_LABELS = {
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra',
  max: 'Max',
  ultra: 'Ultra',
};

const state = {
  loading: true,
  busy: false,
  error: null,
  sidebarOpen: window.innerWidth >= 820,
  openPopover: null, // 'model' | 'plus' | 'project' | null
  signedIn: false,
  account: null,
  models: [],
  rateLimits: null,
  settings: {
    model: '',
    reasoningEffort: 'medium',
    sandboxMode: 'read-only',
    workingDirectory: '',
    savedWorkspaces: [],
    favoriteModels: ['gpt-6.2-sol', 'gpt-6.2-astra'],
  },
  projects: [],
  threads: [],
  activeThreadId: null,
  draft: '',
  attachedImages: [], // [{ path, name }]
  showAuthModal: false,
  showProjectModal: false,
  projPathInput: '',
  projNameInput: '',
  projCreateIfMissing: false,
  projStartNewThread: true,
  projFeedback: null,
  showDirBrowser: false,
  browserData: null,
  browserBusy: false,
  apiKeyInput: '',
  pendingLogin: null,
  activeJob: null,
  canMessage: false,
  canOpenLinks: false,
};

let pollTimer = null;
let loginPollTimer = null;
let codeBlocksRegistry = [];

function esc(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function shortFolderName(pathStr) {
  if (!pathStr) return 'Chưa chọn thư mục';
  const parts = String(pathStr).replace(/\/+$/, '').split('/');
  return parts[parts.length - 1] || pathStr;
}

function folderSubLabel(pathStr) {
  if (!pathStr) return '';
  const parts = String(pathStr).replace(/\/+$/, '').split('/');
  return parts.length > 2 ? `${parts[parts.length - 2]}/${parts[parts.length - 1]}` : pathStr;
}

function activeProjectObj() {
  const cur = state.settings.workingDirectory;
  return state.projects.find((p) => p.path === cur) || { path: cur, name: shortFolderName(cur) };
}

function fmtTokens(n) {
  const v = Number(n) || 0;
  if (v >= 1e6) return (v / 1e6).toFixed(2) + 'M';
  if (v >= 1e3) return (v / 1e3).toFixed(1) + 'k';
  return String(v);
}

function fmtRelTime(ts) {
  if (!ts) return '';
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (sec < 45) return 'vừa xong';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}p trước`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}g trước`;
  const d = Math.floor(hr / 24);
  return `${d}ng trước`;
}

function fmtDurationShort(ms) {
  if (!ms) return '';
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)}s`;
  const m = Math.floor(s / 60);
  const rem = Math.round(s % 60);
  return `${m}m ${rem}s`;
}

function fmtReset(resetsAtSec) {
  if (!resetsAtSec) return '';
  const diffMs = resetsAtSec * 1000 - Date.now();
  if (diffMs <= 0) return 'sắp reset';
  const mins = Math.round(diffMs / 60000);
  if (mins < 60) return `${mins}p`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}g${mins % 60 ? (mins % 60) + 'p' : ''}`;
  return `${Math.floor(hrs / 24)}ng`;
}

// Rich Markdown renderer (headings, tables, blockquotes, lists, code blocks with copy)
function renderMarkdown(raw) {
  const text = String(raw || '');
  const segments = [];
  const codeRe = /```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g;
  let last = 0;
  let m;
  while ((m = codeRe.exec(text)) !== null) {
    if (m.index > last) segments.push({ type: 'text', content: text.slice(last, m.index) });
    segments.push({ type: 'code', lang: m[1] || 'text', content: m[2] });
    last = m.index + m[0].length;
  }
  if (last < text.length) segments.push({ type: 'text', content: text.slice(last) });

  function inlineFmt(s) {
    return esc(s)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*]+)\*/g, '<em>$1</em>');
  }

  return segments
    .map((seg) => {
      if (seg.type === 'code') {
        const idx = codeBlocksRegistry.length;
        codeBlocksRegistry.push(seg.content);
        return `
          <div class="code-wrap">
            <div class="code-hdr">
              <span>${esc(seg.lang)}</span>
              <button class="meta-act" data-copy-code="${idx}">Copy</button>
            </div>
            <pre><code>${esc(seg.content)}</code></pre>
          </div>
        `;
      }

      const lines = seg.content.split('\n');
      let out = '';
      let listTag = null;
      let i = 0;

      function closeList() {
        if (listTag) {
          out += `</${listTag}>`;
          listTag = null;
        }
      }

      while (i < lines.length) {
        const line = lines[i];
        const trimmed = line.trim();

        if (!trimmed) {
          closeList();
          i++;
          continue;
        }

        // GFM Table
        if (trimmed.startsWith('|') && i + 1 < lines.length && /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])) {
          closeList();
          const parseRow = (r) =>
            r
              .trim()
              .replace(/^\|/, '')
              .replace(/\|$/, '')
              .split('|')
              .map((c) => inlineFmt(c.trim()));
          const headers = parseRow(line);
          i += 2;
          const rows = [];
          while (i < lines.length && lines[i].trim().startsWith('|')) {
            rows.push(parseRow(lines[i]));
            i++;
          }
          out += `<table><thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows
            .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`)
            .join('')}</tbody></table>`;
          continue;
        }

        if (/^---+$/.test(trimmed)) {
          closeList();
          out += '<hr/>';
          i++;
          continue;
        }

        const hMatch = /^(#{1,4})\s+(.*)$/.exec(trimmed);
        if (hMatch) {
          closeList();
          const lvl = hMatch[1].length;
          out += `<h${lvl}>${inlineFmt(hMatch[2])}</h${lvl}>`;
          i++;
          continue;
        }

        if (trimmed.startsWith('>')) {
          closeList();
          out += `<blockquote>${inlineFmt(trimmed.replace(/^>\s?/, ''))}</blockquote>`;
          i++;
          continue;
        }

        if (/^[-*]\s+/.test(trimmed)) {
          if (listTag !== 'ul') {
            closeList();
            out += '<ul>';
            listTag = 'ul';
          }
          out += `<li>${inlineFmt(trimmed.replace(/^[-*]\s+/, ''))}</li>`;
          i++;
          continue;
        }

        if (/^\d+\.\s+/.test(trimmed)) {
          if (listTag !== 'ol') {
            closeList();
            out += '<ol>';
            listTag = 'ol';
          }
          out += `<li>${inlineFmt(trimmed.replace(/^\d+\.\s+/, ''))}</li>`;
          i++;
          continue;
        }

        closeList();
        out += `<p>${inlineFmt(trimmed)}</p>`;
        i++;
      }
      closeList();
      return out;
    })
    .join('');
}

function activeThread() {
  if (!state.activeThreadId) return null;
  return state.threads.find((t) => t.localId === state.activeThreadId) || null;
}

function selectedModelObj() {
  return state.models.find((m) => m.id === state.settings.model) || state.models[0] || null;
}

function sortedModels() {
  const favs = new Set(state.settings.favoriteModels || []);
  return [...state.models].sort((a, b) => (favs.has(a.id) ? 0 : 1) - (favs.has(b.id) ? 0 : 1));
}

function applySnapshot(sc) {
  if (!sc || typeof sc !== 'object') return;
  if (typeof sc.signedIn === 'boolean') state.signedIn = sc.signedIn;
  if ('account' in sc) state.account = sc.account;
  if (Array.isArray(sc.models)) state.models = sc.models;
  if ('rateLimits' in sc) state.rateLimits = sc.rateLimits;
  if (sc.settings) state.settings = { ...state.settings, ...sc.settings };
  if (Array.isArray(sc.projects)) state.projects = sc.projects;
  if (Array.isArray(sc.threads)) {
    state.threads = sc.threads;
    if (state.activeThreadId && !state.threads.some((t) => t.localId === state.activeThreadId)) {
      state.activeThreadId = null;
    }
  }
  if (!state.settings.model && state.models.length > 0) {
    const def = state.models.find((m) => m.isDefault) || state.models[0];
    state.settings.model = def.id;
    state.settings.reasoningEffort = def.defaultEffort || 'medium';
  }
  state.loading = false;
}

async function refreshStatus() {
  state.busy = true;
  state.error = null;
  render();
  try {
    const res = await app.callServerTool({ name: 'codex_status', arguments: {} });
    if (res?.isError) throw new Error(res.content?.[0]?.text || 'Lỗi đọc trạng thái Codex.');
    applySnapshot(res?.structuredContent);
  } catch (err) {
    state.error = err?.message || String(err);
  } finally {
    state.busy = false;
    state.loading = false;
    render();
  }
}

async function persistSettings(patch) {
  state.settings = { ...state.settings, ...patch };
  render();
  try {
    const res = await app.callServerTool({ name: 'codex_save_settings', arguments: patch });
    const sc = res?.structuredContent;
    if (sc?.settings) state.settings = { ...state.settings, ...sc.settings };
    if (Array.isArray(sc?.projects)) state.projects = sc.projects;
    render();
  } catch {}
}

function toggleFavoriteModel(modelId) {
  const cur = new Set(state.settings.favoriteModels || []);
  if (cur.has(modelId)) cur.delete(modelId);
  else cur.add(modelId);
  persistSettings({ favoriteModels: [...cur] });
}

function selectModel(modelId, effortOverride) {
  const m = state.models.find((x) => x.id === modelId);
  const nextEffort = effortOverride || m?.defaultEffort || state.settings.reasoningEffort;
  state.openPopover = null;
  persistSettings({ model: modelId, reasoningEffort: nextEffort });
}

// --- Project Manager Actions ---
async function openProjectModal() {
  state.openPopover = null;
  state.showProjectModal = true;
  state.showAuthModal = false;
  state.projFeedback = null;
  render();
  if (!state.browserData) {
    await browseDirectory(state.settings.workingDirectory || '');
  }
  document.getElementById('proj-path-input')?.focus();
}

async function browseDirectory(dirPath) {
  state.browserBusy = true;
  render();
  try {
    const res = await app.callServerTool({
      name: 'codex_browse_dirs',
      arguments: dirPath ? { dirPath } : {},
    });
    if (res?.structuredContent) state.browserData = res.structuredContent;
  } catch {}
  state.browserBusy = false;
  render();
}

async function pickFolderWithFinder() {
  state.busy = true;
  state.projFeedback = null;
  render();
  try {
    const res = await app.callServerTool({ name: 'codex_pick_folder_dialog', arguments: {} });
    const sc = res?.structuredContent;
    if (sc?.ok && sc.folderPath) {
      state.projPathInput = sc.folderPath;
      await browseDirectory(sc.folderPath);
    }
  } catch (err) {
    state.projFeedback = { kind: 'ERROR', message: err?.message || String(err) };
  } finally {
    state.busy = false;
    render();
  }
}

async function pickImageAttachment() {
  state.openPopover = null;
  render();
  try {
    const res = await app.callServerTool({ name: 'codex_pick_image_dialog', arguments: {} });
    const sc = res?.structuredContent;
    if (sc?.ok && sc.imagePath) {
      if (!state.attachedImages.some((img) => img.path === sc.imagePath)) {
        state.attachedImages.push({ path: sc.imagePath, name: sc.name || shortFolderName(sc.imagePath) });
      }
      render();
    }
  } catch {}
}

async function submitAddProject(overridePath, forceCreate = false) {
  const folderPath = (overridePath ?? state.projPathInput).trim();
  if (!folderPath) {
    state.projFeedback = { kind: 'ERROR', message: 'Vui lòng nhập hoặc dán đường dẫn thư mục dự án.' };
    render();
    return;
  }
  state.busy = true;
  state.projFeedback = null;
  render();
  try {
    const res = await app.callServerTool({
      name: 'codex_project_add',
      arguments: {
        folderPath,
        name: state.projNameInput.trim() || undefined,
        createIfMissing: forceCreate || state.projCreateIfMissing,
      },
    });
    if (res?.isError) throw new Error(res.content?.[0]?.text || 'Không thêm được dự án.');
    const sc = res?.structuredContent || {};
    if (!sc.ok) {
      state.projFeedback = {
        kind: sc.code || 'ERROR',
        message: sc.message || 'Đường dẫn không hợp lệ.',
        resolvedPath: sc.resolvedPath,
        parentDir: sc.parentDir,
      };
      return;
    }
    if (sc.settings) state.settings = { ...state.settings, ...sc.settings };
    if (Array.isArray(sc.projects)) state.projects = sc.projects;
    if (state.projStartNewThread) state.activeThreadId = null;
    state.projPathInput = '';
    state.projNameInput = '';
    state.projCreateIfMissing = false;
    state.projFeedback = null;
    state.showProjectModal = false;
  } catch (err) {
    state.projFeedback = { kind: 'ERROR', message: err?.message || String(err) };
  } finally {
    state.busy = false;
    render();
  }
}

async function removeProject(folderPath) {
  state.busy = true;
  render();
  try {
    const res = await app.callServerTool({ name: 'codex_project_remove', arguments: { folderPath } });
    const sc = res?.structuredContent;
    if (sc?.settings) state.settings = { ...state.settings, ...sc.settings };
    if (Array.isArray(sc?.projects)) state.projects = sc.projects;
  } catch {}
  state.busy = false;
  render();
}

// --- Auth Actions ---
async function startLogin(type, apiKey) {
  state.busy = true;
  state.error = null;
  render();
  try {
    const res = await app.callServerTool({
      name: 'codex_login_start',
      arguments: type === 'apiKey' ? { type, apiKey } : { type },
    });
    if (res?.isError) throw new Error(res.content?.[0]?.text || 'Không khởi tạo được đăng nhập.');
    const sc = res?.structuredContent || {};
    if (type === 'apiKey') {
      state.apiKeyInput = '';
      state.pendingLogin = null;
      state.showAuthModal = false;
      if (sc.snapshot) applySnapshot(sc.snapshot);
      else await refreshStatus();
      return;
    }
    state.pendingLogin = sc.login;
    const targetUrl = sc.login?.authUrl || sc.login?.verificationUrl;
    if (targetUrl && state.canOpenLinks) {
      await app.openLink({ url: targetUrl }).catch(() => {});
    }
    startLoginPolling(sc.login?.loginId);
  } catch (err) {
    state.error = err?.message || String(err);
  } finally {
    state.busy = false;
    render();
  }
}

function stopLoginPolling() {
  if (loginPollTimer) {
    clearTimeout(loginPollTimer);
    loginPollTimer = null;
  }
}

function startLoginPolling(loginId) {
  stopLoginPolling();
  if (!loginId) return;
  const tick = async () => {
    if (!state.pendingLogin || state.pendingLogin.loginId !== loginId) return;
    try {
      const res = await app.callServerTool({ name: 'codex_login_poll', arguments: { loginId } });
      const sc = res?.structuredContent;
      if (sc?.done) {
        state.pendingLogin = null;
        if (sc.success) {
          state.showAuthModal = false;
          if (sc.snapshot) applySnapshot(sc.snapshot);
          else await refreshStatus();
        } else {
          state.error = sc.error || 'Đăng nhập không thành công.';
        }
        render();
        return;
      }
    } catch {}
    loginPollTimer = setTimeout(tick, 1200);
  };
  loginPollTimer = setTimeout(tick, 1200);
}

async function cancelLogin() {
  const id = state.pendingLogin?.loginId;
  stopLoginPolling();
  state.pendingLogin = null;
  render();
  if (id) await app.callServerTool({ name: 'codex_login_cancel', arguments: { loginId: id } }).catch(() => {});
}

async function logout() {
  state.busy = true;
  render();
  try {
    const res = await app.callServerTool({ name: 'codex_logout', arguments: {} });
    applySnapshot(res?.structuredContent);
    state.showAuthModal = false;
  } catch (err) {
    state.error = err?.message || String(err);
  } finally {
    state.busy = false;
    render();
  }
}

// --- Chat & Streaming Turn Actions ---
async function sendPrompt(overrideText) {
  const prompt = (overrideText ?? state.draft).trim();
  if (!prompt || state.activeJob?.status === 'running') return;
  const images = state.attachedImages.map((x) => x.path);
  state.draft = '';
  state.attachedImages = [];
  state.openPopover = null;
  state.error = null;

  const cur = activeThread();
  try {
    const res = await app.callServerTool({
      name: 'codex_turn_start',
      arguments: {
        prompt,
        ...(cur ? { localThreadId: cur.localId, codexThreadId: cur.codexThreadId || undefined } : {}),
        model: state.settings.model || undefined,
        reasoningEffort: state.settings.reasoningEffort || 'medium',
        sandboxMode: state.settings.sandboxMode || 'read-only',
        workingDirectory: state.settings.workingDirectory || undefined,
        ...(images.length ? { images } : {}),
      },
    });
    if (res?.isError) throw new Error(res.content?.[0]?.text || 'Không gửi được yêu cầu.');
    const sc = res?.structuredContent;
    if (sc?.thread) {
      state.threads = [sc.thread, ...state.threads.filter((t) => t.localId !== sc.thread.localId)];
      state.activeThreadId = sc.thread.localId;
    }
    state.activeJob = {
      jobId: sc.jobId,
      localThreadId: sc.localThreadId,
      status: 'running',
      elapsedMs: 0,
      finalResponse: '',
      activity: [],
    };
    render();
    scrollStreamBottom();
    startTurnPolling(sc.jobId);
  } catch (err) {
    state.error = err?.message || String(err);
    state.draft = prompt;
    render();
  }
}

function stopTurnPolling() {
  if (pollTimer) {
    clearTimeout(pollTimer);
    pollTimer = null;
  }
}

function startTurnPolling(jobId) {
  stopTurnPolling();
  const tick = async () => {
    try {
      const res = await app.callServerTool({ name: 'codex_turn_poll', arguments: { jobId } });
      const sc = res?.structuredContent;
      if (!sc?.found) {
        state.activeJob = null;
        render();
        return;
      }
      state.activeJob = sc.job;
      if (sc.job.status !== 'running') {
        if (sc.thread) {
          state.threads = [sc.thread, ...state.threads.filter((t) => t.localId !== sc.thread.localId)];
          state.activeThreadId = sc.thread.localId;
        }
        state.activeJob = null;
        render();
        scrollStreamBottom();
        app
          .callServerTool({ name: 'codex_status', arguments: {} })
          .then((r) => {
            if (r?.structuredContent?.rateLimits) {
              state.rateLimits = r.structuredContent.rateLimits;
              render();
            }
          })
          .catch(() => {});
        return;
      }
      render();
      scrollStreamBottom();
    } catch {}
    pollTimer = setTimeout(tick, 650);
  };
  pollTimer = setTimeout(tick, 550);
}

async function cancelTurn() {
  if (!state.activeJob?.jobId) return;
  await app.callServerTool({ name: 'codex_turn_cancel', arguments: { jobId: state.activeJob.jobId } }).catch(() => {});
}

async function deleteThread(localThreadId) {
  const res = await app.callServerTool({
    name: 'codex_thread_delete',
    arguments: { localThreadId },
  });
  if (Array.isArray(res?.structuredContent?.threads)) {
    state.threads = res.structuredContent.threads;
    if (state.activeThreadId === localThreadId) {
      state.activeThreadId = null;
    }
  }
  render();
}

async function forkThreadAt(msgIndex) {
  const cur = activeThread();
  if (!cur) return;
  const res = await app.callServerTool({
    name: 'codex_thread_fork',
    arguments: { localThreadId: cur.localId, upToMessageIndex: msgIndex },
  });
  const sc = res?.structuredContent;
  if (sc?.ok && Array.isArray(sc.threads)) {
    state.threads = sc.threads;
    state.activeThreadId = sc.newThreadId;
    render();
    scrollStreamBottom();
  }
}

function scrollStreamBottom() {
  const el = document.getElementById('agy-stream');
  if (el) el.scrollTop = el.scrollHeight;
}

// --- Antigravity "Worked for Xs · N tools" Renderer ---
function summarizeWorkedHeader(activity, durationMs, isRunning) {
  const list = Array.isArray(activity) ? activity : [];
  let thoughts = 0;
  let cmds = 0;
  let edits = 0;
  let searches = 0;
  for (const a of list) {
    if (a.type === 'reasoning') thoughts++;
    else if (a.type === 'command') cmds++;
    else if (a.type === 'file_change') edits++;
    else if (a.type === 'web_search') searches++;
  }
  const parts = [];
  if (thoughts) parts.push(`${thoughts} suy luận`);
  if (cmds) parts.push(`${cmds} lệnh`);
  if (edits) parts.push(`${edits} sửa file`);
  if (searches) parts.push(`${searches} tìm web`);

  if (isRunning) {
    const last = list[list.length - 1];
    let liveLabel = 'Đang suy nghĩ…';
    if (last?.type === 'command') liveLabel = `Đang chạy: ${last.command.slice(0, 42)}`;
    else if (last?.type === 'file_change') liveLabel = 'Đang cập nhật file…';
    else if (last?.type === 'web_search') liveLabel = `Đang tìm: ${last.query}`;
    const dur = durationMs ? ` (${(durationMs / 1000).toFixed(1)}s)` : '';
    return `<span class="pulse"></span><span>${esc(liveLabel)}${esc(dur)}</span>`;
  }

  const durStr = durationMs ? `Worked for ${fmtDurationShort(durationMs)}` : 'Hoạt động';
  const detailStr = parts.length ? ` · ${parts.join(' · ')}` : '';
  return `<span>${esc(durStr + detailStr)}</span>`;
}

function renderWorkedGroup(activity, durationMs, isRunning = false) {
  const list = Array.isArray(activity) ? activity : [];
  if (!list.length && !isRunning) return '';

  const stepsHtml = list
    .map((a) => {
      if (a.type === 'reasoning') {
        return `<div class="step-card"><div class="step-hdr"><span>💭 Suy luận</span></div><div class="step-mono">${esc(a.text)}</div></div>`;
      }
      if (a.type === 'command') {
        const badge =
          a.exitCode === 0
            ? '<span class="badge badge-good">exit 0</span>'
            : a.exitCode != null
              ? `<span class="badge badge-warn">exit ${a.exitCode}</span>`
              : `<span class="badge">${esc(a.status || 'running')}</span>`;
        return `<div class="step-card"><div class="step-hdr"><span>⚡ <code>${esc(a.command)}</code></span>${badge}</div>${a.output ? `<div class="step-mono">${esc(a.output)}</div>` : ''}</div>`;
      }
      if (a.type === 'file_change') {
        const files = (a.changes || []).map((c) => `${c.kind}: ${c.path}`).join('\n');
        return `<div class="step-card"><div class="step-hdr"><span>📝 Thay đổi file (${(a.changes || []).length})</span></div><div class="step-mono">${esc(files)}</div></div>`;
      }
      if (a.type === 'web_search') {
        return `<div class="step-card"><div class="step-hdr"><span>🌐 Tìm kiếm: ${esc(a.query)}</span></div></div>`;
      }
      if (a.type === 'error') {
        return `<div class="step-card" style="border-color:var(--bad);"><div class="step-mono" style="color:var(--bad);">${esc(a.message)}</div></div>`;
      }
      return '';
    })
    .filter(Boolean)
    .join('');

  return `
    <details class="worked-group" ${isRunning ? 'open' : ''}>
      <summary class="worked-summary">
        <span class="worked-chevron">▶</span>
        ${summarizeWorkedHeader(list, durationMs, isRunning)}
      </summary>
      ${stepsHtml ? `<div class="worked-timeline">${stepsHtml}</div>` : ''}
    </details>
  `;
}

// --- Sidebar ---
function renderSidebar() {
  const rl = state.rateLimits;
  const p5h = rl?.primary?.remainingPercent ?? null;
  const pWk = rl?.secondary?.remainingPercent ?? null;
  const acc = state.account;

  return `
    <aside class="agy-sidebar">
      <button class="sb-new-btn" id="sb-new-conv">
        <span>＋</span>
        <span>Hội thoại mới</span>
      </button>

      <div class="sb-section">
        <div class="sb-hdr">
          <span>Dự án (${state.projects.length})</span>
          <button class="sb-icon-btn" id="sb-add-proj" title="Thêm dự án mới bằng đường dẫn Folder">＋</button>
        </div>
        <div class="sb-list" style="max-height:155px;">
          ${state.projects
            .map((p) => {
              const isCur = p.path === state.settings.workingDirectory;
              return `
                <div class="sb-row ${isCur ? 'active' : ''}" data-sb-proj="${esc(p.path)}" title="${esc(p.path)}">
                  <span class="sb-row-label">📂 ${esc(p.name)}</span>
                  ${p.isGit ? '<span class="badge" style="font-size:8.5px;">git</span>' : ''}
                </div>
              `;
            })
            .join('')}
        </div>
      </div>

      <div class="sb-section grow">
        <div class="sb-hdr">
          <span>Hội thoại gần đây</span>
        </div>
        <div class="sb-list">
          ${
            state.threads.length
              ? state.threads
                  .map((t) => {
                    const isCur = t.localId === state.activeThreadId && !state.showProjectModal && !state.showAuthModal;
                    return `
                      <div class="sb-row ${isCur ? 'active' : ''}" data-sb-thread="${esc(t.localId)}" title="${esc(t.title)}">
                        <span class="sb-row-label">${esc(t.title)}</span>
                        <button class="sb-del" data-sb-del-thread="${esc(t.localId)}" title="Xóa hội thoại">×</button>
                      </div>
                    `;
                  })
                  .join('')
              : '<div style="padding:6px 8px;font-size:11.5px;color:var(--subtle);">Chưa có hội thoại nào</div>'
          }
        </div>
      </div>

      <div class="sb-foot">
        ${
          rl
            ? `
          <div class="sb-quota-box">
            <div class="sb-quota-top">
              <span>Quota Codex</span>
              ${acc?.planType ? `<span class="badge">${esc(acc.planType)}</span>` : ''}
            </div>
            <div class="sb-quota-bars">
              ${
                p5h != null
                  ? `<div class="sb-q-line"><span style="width:28px;">5h</span><div class="sb-q-track"><div class="sb-q-fill" style="width:${p5h}%"></div></div><span>${p5h}%</span></div>`
                  : ''
              }
              ${
                pWk != null
                  ? `<div class="sb-q-line"><span style="width:28px;">Tuần</span><div class="sb-q-track"><div class="sb-q-fill" style="width:${pWk}%"></div></div><span>${pWk}%</span></div>`
                  : ''
              }
            </div>
          </div>
        `
            : ''
        }
        <div class="sb-row" id="sb-account-btn">
          <span class="sb-row-label">⚙ ${esc(acc?.email || (state.signedIn ? 'Tài khoản Codex' : 'Đăng nhập Codex'))}</span>
        </div>
      </div>
    </aside>
  `;
}

// --- Popover Menus inside Composer ---
function renderModelPopover() {
  const models = sortedModels();
  const favSet = new Set(state.settings.favoriteModels || []);
  const curModel = selectedModelObj();

  return `
    <div class="popover" id="popover-box">
      <div class="popover-hdr">Chọn Model Codex &amp; Mức suy luận</div>
      ${models
        .map((m) => {
          const isSel = m.id === curModel?.id;
          const isFav = favSet.has(m.id);
          const efforts = m.efforts?.length ? m.efforts : [{ value: 'low' }, { value: 'medium' }, { value: 'high' }, { value: 'xhigh' }];
          return `
            <div class="model-opt ${isSel ? 'selected' : ''}" data-model-row="${esc(m.id)}">
              <div class="model-opt-top">
                <span>${esc(m.displayName)}</span>
                <span style="display:inline-flex;align-items:center;gap:6px;">
                  ${m.isDefault ? '<span class="badge">Default</span>' : ''}
                  <button class="sb-icon-btn" data-toggle-fav="${esc(m.id)}" title="${isFav ? 'Bỏ ghim' : 'Ghim yêu thích'}">${isFav ? '★' : '☆'}</button>
                </span>
              </div>
              ${
                isSel
                  ? `<div class="effort-pills">
                      ${efforts
                        .map(
                          (e) =>
                            `<button class="effort-pill ${e.value === state.settings.reasoningEffort ? 'active' : ''}" data-pick-effort="${esc(e.value)}" title="${esc(e.description || '')}">${esc(EFFORT_LABELS[e.value] || e.value)}</button>`,
                        )
                        .join('')}
                    </div>`
                  : ''
              }
            </div>
          `;
        })
        .join('')}
    </div>
  `;
}

function renderPlusPopover() {
  return `
    <div class="popover" id="popover-box" style="width:250px;">
      <button class="menu-item" id="menu-attach-img">🖼 Đính kèm ảnh từ Finder…</button>
      <button class="menu-item" id="menu-add-proj">📁 Thêm dự án bằng đường dẫn…</button>
      <button class="menu-item" id="menu-new-conv">✦ Bắt đầu hội thoại mới</button>
    </div>
  `;
}

function renderProjectPopover() {
  return `
    <div class="popover" id="popover-box" style="width:300px;">
      <div class="popover-hdr">Chuyển nhanh Dự án</div>
      ${state.projects
        .map((p) => {
          const isCur = p.path === state.settings.workingDirectory;
          return `
            <button class="menu-item" data-quick-proj="${esc(p.path)}" title="${esc(p.path)}">
              <span>${isCur ? '●' : '📂'}</span>
              <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:${isCur ? '700' : '400'};">${esc(p.name)} <span style="color:var(--subtle);font-size:11px;">(${esc(folderSubLabel(p.path))})</span></span>
            </button>
          `;
        })
        .join('')}
      <div style="border-top:1px solid var(--border-2);margin-top:4px;padding-top:4px;">
        <button class="menu-item" id="menu-open-proj-mgr" style="color:var(--accent);font-weight:600;">＋ Thêm / Quản lý đường dẫn dự án…</button>
      </div>
    </div>
  `;
}

// --- Project Manager & Auth Modals ---
function renderProjectManagerModal() {
  const fb = state.projFeedback;
  let fbHtml = '';
  if (fb) {
    if (fb.kind === 'NOT_FOUND' && fb.resolvedPath) {
      fbHtml = `
        <div class="warn-box">
          <div><strong>Thư mục chưa tồn tại:</strong> <code>${esc(fb.resolvedPath)}</code></div>
          <div style="margin-top:7px;"><button class="btn btn-sm btn-primary" id="btn-force-create-dir">Tạo thư mục mới &amp; Thêm dự án</button></div>
        </div>
      `;
    } else if (fb.kind === 'NOT_DIR' && fb.parentDir) {
      fbHtml = `
        <div class="warn-box">
          <div>${esc(fb.message)}</div>
          <div style="margin-top:7px;"><button class="btn btn-sm btn-primary" id="btn-use-parent-dir">Dùng thư mục chứa file (${esc(shortFolderName(fb.parentDir))})</button></div>
        </div>
      `;
    } else {
      fbHtml = `<div class="warn-box" style="color:var(--bad);">${esc(fb.message)}</div>`;
    }
  }

  const bd = state.browserData;
  const browserHtml = state.showDirBrowser
    ? `
      <div class="browser-box">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
          <div style="display:flex;gap:5px;flex-wrap:wrap;">
            ${(bd?.quickRoots || []).map((r) => `<button class="btn btn-sm" data-browse-dir="${esc(r.path)}">${esc(r.label)}</button>`).join('')}
          </div>
          <button class="btn btn-sm" id="btn-hide-browser">Đóng</button>
        </div>
        ${
          bd
            ? `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 8px;background:var(--surface);border-radius:7px;">
            <span class="proj-path" style="color:var(--ink);">📂 ${esc(bd.currentDir)}</span>
            <div style="display:flex;gap:5px;">
              ${bd.parentDir ? `<button class="btn btn-sm" data-browse-dir="${esc(bd.parentDir)}">↑ Cấp trên</button>` : ''}
              <button class="btn btn-sm btn-primary" id="btn-use-browsed-dir">Chọn folder này</button>
            </div>
          </div>
          <div class="dir-grid">
            ${
              (bd.subdirs || []).length
                ? bd.subdirs.map((d) => `<button class="dir-item" data-browse-dir="${esc(d.path)}" title="${esc(d.path)}">📁 ${esc(d.name)}${d.isGit ? ' · git' : ''}</button>`).join('')
                : '<div style="font-size:11.5px;color:var(--subtle);padding:6px;">Không có thư mục con.</div>'
            }
          </div>
        `
            : '<div style="font-size:12px;color:var(--muted);">Đang tải cây thư mục...</div>'
        }
      </div>
    `
    : '';

  return `
    <div class="modal-pane">
      <div class="card-box">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:12px;">
          <div>
            <h2>Thêm dự án mới bằng đường dẫn Folder</h2>
            <div style="font-size:12px;color:var(--muted);">Dán đường dẫn folder trên Mac (<code>/Users/...</code>, <code>~/...</code>, nháy từ Finder hoặc <code>file://</code>).</div>
          </div>
          <button class="btn btn-sm" id="btn-close-proj-modal">← Đóng</button>
        </div>

        <div class="form-row">
          <label class="form-label" for="proj-path-input">Đường dẫn thư mục (Folder Path)</label>
          <div class="input-row">
            <input class="input" id="proj-path-input" style="flex:1;font-family:ui-monospace,monospace;" placeholder="VD: ~/Documents/DuAnMoi hoặc /path/to/project" value="${esc(state.projPathInput)}" />
            <button class="btn" id="btn-finder-pick" ${state.busy ? 'disabled' : ''}>Chọn từ Finder…</button>
            <button class="btn" id="btn-toggle-browser">${state.showDirBrowser ? 'Ẩn cây thư mục' : 'Duyệt thư mục'}</button>
          </div>
        </div>

        ${browserHtml}

        <div class="form-row" style="margin-top:10px;">
          <label class="form-label" for="proj-name-input">Tên gợi nhớ (tùy chọn)</label>
          <input class="input" id="proj-name-input" placeholder="Bỏ trống để lấy theo tên folder" value="${esc(state.projNameInput)}" />
        </div>

        <label class="chk-row"><input type="checkbox" id="chk-create-missing" ${state.projCreateIfMissing ? 'checked' : ''} /><span>Tạo thư mục mới nếu đường dẫn chưa tồn tại</span></label>
        <label class="chk-row"><input type="checkbox" id="chk-new-thread" ${state.projStartNewThread ? 'checked' : ''} /><span>Mở luôn hội thoại mới trong dự án này</span></label>

        ${fbHtml}

        <div style="margin-top:12px;">
          <button class="btn btn-primary" id="btn-submit-proj" ${state.busy ? 'disabled' : ''}>${state.busy ? 'Đang lưu…' : '+ Thêm & Chọn dự án'}</button>
        </div>
      </div>

      <div class="card-box">
        <h3>Dự án đã lưu (${state.projects.length})</h3>
        <div class="proj-list">
          ${state.projects
            .map((p) => {
              const isCur = p.path === state.settings.workingDirectory;
              return `
                <div class="proj-item ${isCur ? 'active' : ''}">
                  <div style="min-width:0;flex:1;">
                    <div style="display:flex;align-items:center;gap:6px;">
                      <strong>${isCur ? '● ' : ''}${esc(p.name)}</strong>
                      ${p.isGit ? '<span class="badge">Git</span>' : ''}
                      ${!p.exists ? '<span class="badge badge-warn">Không tìm thấy</span>' : ''}
                    </div>
                    <div class="proj-path">${esc(p.path)}</div>
                  </div>
                  <div style="display:flex;gap:6px;">
                    ${isCur ? '<span class="badge badge-good">Đang mở</span>' : `<button class="btn btn-sm btn-primary" data-select-proj="${esc(p.path)}">Mở</button>`}
                    <button class="btn btn-sm btn-danger" data-remove-proj="${esc(p.path)}">Xóa</button>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>
    </div>
  `;
}

function renderAuthModal() {
  const pending = state.pendingLogin;
  const authUrl = pending?.authUrl || pending?.verificationUrl || '';
  return `
    <div class="modal-pane">
      <div class="card-box" style="max-width:480px;margin-top:5vh;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <h2>${state.signedIn ? 'Tài khoản OpenAI Codex' : 'Đăng nhập OpenAI Codex'}</h2>
          ${state.signedIn ? '<button class="btn btn-sm" id="btn-close-auth">← Đóng</button>' : ''}
        </div>
        <p style="font-size:12.5px;color:var(--muted);margin:0 0 14px;">Đăng nhập chính thức qua <code>codex app-server</code>. Toàn bộ phiên chạy bằng hạn mức Codex của bạn.</p>

        <div style="display:flex;flex-direction:column;gap:9px;">
          <button class="btn btn-primary" id="btn-login-chatgpt" ${state.busy ? 'disabled' : ''}>Đăng nhập bằng tài khoản ChatGPT / Codex (OAuth)</button>
          <button class="btn" id="btn-login-device" ${state.busy ? 'disabled' : ''}>Đăng nhập bằng Mã thiết bị (Device Code)</button>

          ${
            pending
              ? `
            <div class="warn-box">
              <div><span class="pulse"></span> <strong>Đang chờ xác nhận trên trình duyệt...</strong></div>
              ${pending.userCode ? `<div style="margin-top:6px;">Mã thiết bị: <strong style="font-size:16px;letter-spacing:0.12em;">${esc(pending.userCode)}</strong></div>` : ''}
              ${authUrl ? `<div style="margin-top:8px;display:flex;gap:6px;"><button class="btn btn-sm btn-primary" id="btn-open-auth-url">Mở trình duyệt</button><button class="btn btn-sm" id="btn-copy-auth-url">Copy link</button></div>` : ''}
              <div style="margin-top:8px;"><button class="btn btn-sm btn-danger" id="btn-cancel-login">Hủy</button></div>
            </div>
          `
              : ''
          }

          <div style="text-align:center;font-size:11px;color:var(--subtle);margin:4px 0;">— hoặc dùng OpenAI API Key —</div>
          <div class="input-row">
            <input class="input" id="apikey-input" type="password" placeholder="sk-..." value="${esc(state.apiKeyInput)}" style="flex:1;" />
            <button class="btn" id="btn-login-apikey" ${state.busy ? 'disabled' : ''}>Lưu Key</button>
          </div>

          ${
            state.signedIn
              ? `<div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border-2);display:flex;justify-content:space-between;align-items:center;">
                  <span style="font-size:12px;color:var(--muted);">${esc(state.account?.email || state.account?.type || '')}</span>
                  <button class="btn btn-sm btn-danger" id="btn-logout">Đăng xuất</button>
                </div>`
              : ''
          }
        </div>
      </div>
    </div>
  `;
}

// --- Stream & Composer ---
function renderStream() {
  const cur = activeThread();
  const msgs = cur?.messages || [];
  const running = state.activeJob && (!cur || state.activeJob.localThreadId === cur.localId) && state.activeJob.status === 'running';
  const curProj = activeProjectObj();

  if (msgs.length === 0 && !running) {
    return `
      <div class="agy-stream" id="agy-stream">
        <div class="home-hero">
          <div class="home-logo">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/>
            </svg>
          </div>
          <h1>Bạn muốn xây dựng gì hôm nay?</h1>
          <p>Đang làm việc trên dự án <strong style="color:var(--ink);">${esc(curProj.name)}</strong> (<code>${esc(folderSubLabel(curProj.path))}</code>)</p>
          <div style="display:flex;justify-content:center;gap:8px;flex-wrap:wrap;">
            <button class="pill-btn bordered" id="hero-switch-proj">📂 Đổi / Thêm dự án bằng đường dẫn</button>
          </div>

          <div class="starter-grid">
            <button class="starter-card" data-starter="Khảo sát kiến trúc thư mục dự án hiện tại, tóm tắt các module chính và luồng dữ liệu.">
              <strong>Khảo sát kiến trúc dự án</strong>
              <span>Đọc cấu trúc thư mục và tóm tắt các thành phần chính</span>
            </button>
            <button class="starter-card" data-starter="Review các file mới thay đổi gần đây trong dự án, chỉ ra lỗi tiềm ẩn và đề xuất cải thiện.">
              <strong>Review code &amp; tìm lỗi</strong>
              <span>Kiểm tra logic, edge cases và đề xuất tối ưu</span>
            </button>
            <button class="starter-card" data-starter="Lập kế hoạch chi tiết từng bước trước khi viết code cho tính năng mới: ">
              <strong>Lập kế hoạch triển khai</strong>
              <span>Phân tích yêu cầu và thiết kế các bước rõ ràng</span>
            </button>
            <button class="starter-card" data-starter="Viết bộ unit test bao phủ các trường hợp biên cho module chính trong dự án.">
              <strong>Viết &amp; kiểm tra Unit Test</strong>
              <span>Tăng độ phủ kiểm thử cho các hàm quan trọng</span>
            </button>
          </div>
        </div>
      </div>
    `;
  }

  const turnsHtml = msgs
    .map((m, idx) => {
      if (m.role === 'user') {
        const imgsHtml = Array.isArray(m.images) && m.images.length
          ? `<div class="user-attachments">${m.images.map((n) => `<span class="att-chip">🖼 ${esc(n)}</span>`).join('')}</div>`
          : '';
        return `
          <div class="turn-user">
            <div class="user-bubble">
              ${imgsHtml}
              ${renderMarkdown(m.text)}
            </div>
            <div class="turn-meta-row">
              <span>${esc(fmtRelTime(m.createdAt))}</span>
              <button class="meta-act" data-copy-msg="${idx}">Copy</button>
              <button class="meta-act" data-edit-msg="${idx}" title="Đưa nội dung lên ô nhập để sửa & gửi lại">✎ Sửa</button>
              <button class="meta-act" data-rerun-msg="${idx}" title="Chạy lại yêu cầu này">↻ Chạy lại</button>
            </div>
          </div>
        `;
      }

      if (m.role === 'error') {
        return `<div class="err-banner" style="margin:0;"><strong>Lỗi:</strong> ${esc(m.text)}</div>`;
      }

      const usage = m.usage;
      const cachePct =
        usage && (usage.input_tokens || 0) > 0
          ? Math.round(((usage.cached_input_tokens || 0) / usage.input_tokens) * 100)
          : null;
      const usageLabel = usage
        ? `In ${fmtTokens(usage.input_tokens)}${cachePct != null ? ` (Cache ${cachePct}%)` : ''} · Out ${fmtTokens(usage.output_tokens)}`
        : '';

      return `
        <div class="turn-agent">
          <div class="agent-avatar" title="${esc(m.model || 'Codex')}">✦</div>
          <div class="agent-col">
            ${renderWorkedGroup(m.activity, m.durationMs, false)}
            <div class="prose">${renderMarkdown(m.text)}</div>
            <div class="turn-meta-row" style="margin-top:8px;">
              <span><strong>${esc(m.model || 'Codex')}</strong>${m.reasoningEffort ? ` · ${esc(EFFORT_LABELS[m.reasoningEffort] || m.reasoningEffort)}` : ''}</span>
              ${usageLabel ? `<span>· ${esc(usageLabel)}</span>` : ''}
              <button class="meta-act" data-copy-msg="${idx}">Copy</button>
              <button class="meta-act" data-fork-msg="${idx}" title="Tạo nhánh hội thoại mới từ câu trả lời này">⑂ Nhánh mới</button>
              ${state.canMessage ? `<button class="meta-act" data-send-agy="${idx}">↗ Gửi sang Antigravity</button>` : ''}
            </div>
          </div>
        </div>
      `;
    })
    .join('');

  const runningHtml = running
    ? `
      <div class="turn-agent">
        <div class="agent-avatar">✦</div>
        <div class="agent-col">
          ${renderWorkedGroup(state.activeJob.activity, state.activeJob.elapsedMs, true)}
          ${state.activeJob.finalResponse ? `<div class="prose">${renderMarkdown(state.activeJob.finalResponse)}</div>` : ''}
        </div>
      </div>
    `
    : '';

  return `
    <div class="agy-stream" id="agy-stream">
      <div class="agy-col">
        ${turnsHtml}
        ${runningHtml}
      </div>
    </div>
  `;
}

function renderComposer() {
  const curModel = selectedModelObj();
  const effortLabel = EFFORT_LABELS[state.settings.reasoningEffort] || state.settings.reasoningEffort;
  const curProj = activeProjectObj();
  const isTurbo = state.settings.sandboxMode === 'workspace-write';
  const isRunning = state.activeJob?.status === 'running';

  const chipsHtml = state.attachedImages.length
    ? `<div class="composer-chips">
        ${state.attachedImages
          .map(
            (img, i) =>
              `<span class="att-chip">🖼 ${esc(img.name)} <button class="sb-icon-btn" data-rm-img="${i}" style="padding:0 2px;">×</button></span>`,
          )
          .join('')}
      </div>`
    : '';

  let popoverHtml = '';
  if (state.openPopover === 'model') popoverHtml = renderModelPopover();
  else if (state.openPopover === 'plus') popoverHtml = renderPlusPopover();
  else if (state.openPopover === 'project') popoverHtml = renderProjectPopover();

  return `
    <div class="agy-composer-outer">
      <div class="agy-composer-card">
        ${popoverHtml}
        ${chipsHtml}
        <textarea
          class="composer-textarea"
          id="prompt-input"
          rows="1"
          placeholder="Ask anything… (Enter để gửi, Shift+Enter xuống dòng)"
          ${isRunning ? 'disabled' : ''}
        >${esc(state.draft)}</textarea>

        <div class="composer-bar">
          <div class="cbar-left">
            <button class="c-plus-btn" id="btn-pop-plus" title="Đính kèm ảnh hoặc thêm dự án" ${isRunning ? 'disabled' : ''}>＋</button>
            <button class="c-pill" id="btn-pop-model" title="Chọn Model Codex & mức suy luận" ${isRunning ? 'disabled' : ''}>
              <span style="color:var(--accent);">✦</span>
              <strong>${esc(curModel?.displayName || state.settings.model || 'Chọn Model')}</strong>
              <span>${esc(effortLabel)}</span>
              <span style="font-size:10px;">▾</span>
            </button>
            <button class="c-pill" id="btn-pop-proj" title="Dự án hiện tại: ${esc(curProj.path)}" ${isRunning ? 'disabled' : ''}>
              <span>📂</span>
              <span>${esc(curProj.name)}</span>
              <span style="font-size:10px;">▾</span>
            </button>
          </div>

          <div class="cbar-right">
            <button
              class="c-pill ${isTurbo ? 'is-turbo' : ''}"
              id="btn-toggle-sandbox"
              title="${isTurbo ? 'Đang cho phép Codex sửa file trong thư mục dự án (bấm để chuyển sang Chỉ đọc)' : 'Chế độ Chỉ đọc an toàn (bấm để bật Cho sửa file)'}"
              ${isRunning ? 'disabled' : ''}
            >
              <span>${isTurbo ? '⚡ Cho sửa file' : '🔒 Chỉ đọc'}</span>
            </button>

            ${
              isRunning
                ? `<button class="c-send-btn is-stop" id="btn-stop" title="Dừng lượt đang chạy">■</button>`
                : `<button class="c-send-btn" id="btn-send" title="Gửi (Enter)" ${!state.draft.trim() ? 'disabled' : ''}>↑</button>`
            }
          </div>
        </div>
      </div>
    </div>
  `;
}

function render() {
  const root = document.getElementById('root');
  if (!root) return;
  codeBlocksRegistry = [];

  const cur = activeThread();
  const curProj = activeProjectObj();
  const rl = state.rateLimits;

  let mainBody = '';
  if (state.loading) {
    mainBody = `<div class="agy-stream"><div class="home-hero"><span class="pulse"></span> Đang kết nối OpenAI Codex…</div></div>`;
  } else if (!state.signedIn || state.showAuthModal) {
    mainBody = renderAuthModal();
  } else if (state.showProjectModal) {
    mainBody = renderProjectManagerModal();
  } else {
    mainBody = renderStream() + renderComposer();
  }

  root.innerHTML = `
    <div class="agy-layout ${state.sidebarOpen ? '' : 'sidebar-closed'}">
      ${renderSidebar()}

      <div class="agy-main">
        <header class="agy-header">
          <div class="hdr-left">
            <button class="icon-btn" id="btn-toggle-sidebar" title="Ẩn / hiện thanh bên">☰</button>
            <div class="breadcrumb">
              <span class="bc-proj" id="bc-proj-btn" title="${esc(curProj.path)}">${esc(curProj.name)}</span>
              <span class="bc-sep">/</span>
              <span class="bc-title">${esc(state.showProjectModal ? 'Quản lý dự án' : state.showAuthModal ? 'Tài khoản' : cur?.title || 'Hội thoại mới')}</span>
            </div>
          </div>

          <div class="hdr-right">
            ${
              rl?.primary
                ? `<span class="pill-btn bordered" style="cursor:default;padding:3px 8px;font-size:11px;" title="Hạn mức Codex 5h & Tuần">5h <strong style="color:var(--good);">${rl.primary.remainingPercent}%</strong>${rl.secondary ? ` · Tuần <strong style="color:var(--good);">${rl.secondary.remainingPercent}%</strong>` : ''}</span>`
                : ''
            }
            <button class="icon-btn" id="btn-hdr-add-proj" title="Thêm dự án mới bằng đường dẫn Folder">+ Dự án</button>
            <button class="icon-btn" id="btn-hdr-refresh" title="Làm mới trạng thái & hạn mức" ${state.busy ? 'disabled' : ''}>↻</button>
          </div>
        </header>

        ${state.error ? `<div class="err-banner"><strong>Lỗi:</strong> ${esc(state.error)}</div>` : ''}
        ${mainBody}
      </div>
    </div>
  `;

  wireEvents();
  autoResizeTextarea();
}

function autoResizeTextarea() {
  const ta = document.getElementById('prompt-input');
  if (!ta) return;
  ta.style.height = 'auto';
  ta.style.height = Math.min(190, Math.max(44, ta.scrollHeight)) + 'px';
}

function wireEvents() {
  // Header & Sidebar controls
  document.getElementById('btn-toggle-sidebar')?.addEventListener('click', () => {
    state.sidebarOpen = !state.sidebarOpen;
    render();
  });
  document.getElementById('sb-new-conv')?.addEventListener('click', () => {
    state.activeThreadId = null;
    state.showProjectModal = false;
    state.showAuthModal = false;
    state.openPopover = null;
    if (window.innerWidth < 760) state.sidebarOpen = false;
    render();
    document.getElementById('prompt-input')?.focus();
  });
  document.getElementById('sb-add-proj')?.addEventListener('click', openProjectModal);
  document.getElementById('btn-hdr-add-proj')?.addEventListener('click', openProjectModal);
  document.getElementById('bc-proj-btn')?.addEventListener('click', openProjectModal);
  document.getElementById('hero-switch-proj')?.addEventListener('click', openProjectModal);
  document.getElementById('btn-hdr-refresh')?.addEventListener('click', refreshStatus);
  document.getElementById('sb-account-btn')?.addEventListener('click', () => {
    state.showProjectModal = false;
    state.showAuthModal = !state.showAuthModal;
    render();
  });

  document.querySelectorAll('[data-sb-proj]').forEach((el) => {
    el.addEventListener('click', async () => {
      const p = el.dataset.sbProj;
      if (!p) return;
      state.showProjectModal = false;
      state.showAuthModal = false;
      await persistSettings({ workingDirectory: p });
    });
  });

  document.querySelectorAll('[data-sb-thread]').forEach((el) => {
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-sb-del-thread]')) return;
      state.activeThreadId = el.dataset.sbThread;
      state.showProjectModal = false;
      state.showAuthModal = false;
      if (window.innerWidth < 760) state.sidebarOpen = false;
      render();
      scrollStreamBottom();
    });
  });

  document.querySelectorAll('[data-sb-del-thread]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteThread(btn.dataset.sbDelThread);
    });
  });

  // Starter cards
  document.querySelectorAll('[data-starter]').forEach((card) => {
    card.addEventListener('click', () => {
      state.draft = card.dataset.starter || '';
      render();
      const ta = document.getElementById('prompt-input');
      if (ta) {
        ta.focus();
        ta.setSelectionRange(ta.value.length, ta.value.length);
      }
    });
  });

  // Composer popovers
  document.getElementById('btn-pop-model')?.addEventListener('click', (e) => {
    e.stopPropagation();
    state.openPopover = state.openPopover === 'model' ? null : 'model';
    render();
  });
  document.getElementById('btn-pop-plus')?.addEventListener('click', (e) => {
    e.stopPropagation();
    state.openPopover = state.openPopover === 'plus' ? null : 'plus';
    render();
  });
  document.getElementById('btn-pop-proj')?.addEventListener('click', (e) => {
    e.stopPropagation();
    state.openPopover = state.openPopover === 'project' ? null : 'project';
    render();
  });
  document.getElementById('popover-box')?.addEventListener('click', (e) => e.stopPropagation());

  document.querySelectorAll('[data-model-row]').forEach((row) => {
    row.addEventListener('click', (e) => {
      if (e.target.closest('[data-toggle-fav]') || e.target.closest('[data-pick-effort]')) return;
      selectModel(row.dataset.modelRow);
    });
  });
  document.querySelectorAll('[data-toggle-fav]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleFavoriteModel(btn.dataset.toggleFav);
    });
  });
  document.querySelectorAll('[data-pick-effort]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      state.openPopover = null;
      persistSettings({ reasoningEffort: btn.dataset.pickEffort });
    });
  });

  document.getElementById('menu-attach-img')?.addEventListener('click', pickImageAttachment);
  document.getElementById('menu-add-proj')?.addEventListener('click', openProjectModal);
  document.getElementById('menu-new-conv')?.addEventListener('click', () => {
    state.openPopover = null;
    state.activeThreadId = null;
    render();
  });
  document.querySelectorAll('[data-quick-proj]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      state.openPopover = null;
      await persistSettings({ workingDirectory: btn.dataset.quickProj });
    });
  });
  document.getElementById('menu-open-proj-mgr')?.addEventListener('click', openProjectModal);

  document.querySelectorAll('[data-rm-img]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.attachedImages.splice(Number(btn.dataset.rmImg), 1);
      render();
    });
  });

  document.getElementById('btn-toggle-sandbox')?.addEventListener('click', () => {
    const next = state.settings.sandboxMode === 'workspace-write' ? 'read-only' : 'workspace-write';
    persistSettings({ sandboxMode: next });
  });

  // Textarea (Vietnamese IME safe Enter-to-send!)
  const ta = document.getElementById('prompt-input');
  if (ta) {
    ta.addEventListener('input', (e) => {
      state.draft = e.target.value;
      autoResizeTextarea();
      const sendBtn = document.getElementById('btn-send');
      if (sendBtn) sendBtn.disabled = !state.draft.trim();
    });
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        sendPrompt();
      }
    });
  }

  document.getElementById('btn-send')?.addEventListener('click', () => sendPrompt());
  document.getElementById('btn-stop')?.addEventListener('click', cancelTurn);

  // Message actions (Copy, Edit, Rerun, Fork, Send to Antigravity)
  document.querySelectorAll('[data-copy-code]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const code = codeBlocksRegistry[Number(btn.dataset.copyCode)];
      if (code == null) return;
      try {
        await navigator.clipboard.writeText(code);
        btn.textContent = 'Đã copy';
        setTimeout(() => { btn.textContent = 'Copy'; }, 1200);
      } catch {}
    });
  });

  document.querySelectorAll('[data-copy-msg]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const m = activeThread()?.messages?.[Number(btn.dataset.copyMsg)];
      if (!m) return;
      try {
        await navigator.clipboard.writeText(m.text || '');
        btn.textContent = 'Đã copy';
        setTimeout(() => { btn.textContent = 'Copy'; }, 1200);
      } catch {}
    });
  });

  document.querySelectorAll('[data-edit-msg]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = activeThread()?.messages?.[Number(btn.dataset.editMsg)];
      if (!m) return;
      state.draft = m.text || '';
      render();
      const input = document.getElementById('prompt-input');
      if (input) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    });
  });

  document.querySelectorAll('[data-rerun-msg]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = activeThread()?.messages?.[Number(btn.dataset.rerunMsg)];
      if (m?.text) sendPrompt(m.text);
    });
  });

  document.querySelectorAll('[data-fork-msg]').forEach((btn) => {
    btn.addEventListener('click', () => forkThreadAt(Number(btn.dataset.forkMsg)));
  });

  document.querySelectorAll('[data-send-agy]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const m = activeThread()?.messages?.[Number(btn.dataset.sendAgy)];
      if (!m || !state.canMessage) return;
      await app
        .sendMessage({
          role: 'user',
          content: [{ type: 'text', text: `Kết quả từ Codex (${m.model || 'Codex'}):\n\n${m.text}` }],
        })
        .catch(() => {});
    });
  });

  // Auth Modal events
  document.getElementById('btn-close-auth')?.addEventListener('click', () => {
    state.showAuthModal = false;
    render();
  });
  document.getElementById('btn-login-chatgpt')?.addEventListener('click', () => startLogin('chatgpt'));
  document.getElementById('btn-login-device')?.addEventListener('click', () => startLogin('chatgptDeviceCode'));
  document.getElementById('btn-cancel-login')?.addEventListener('click', cancelLogin);
  document.getElementById('btn-logout')?.addEventListener('click', logout);
  document.getElementById('btn-open-auth-url')?.addEventListener('click', async () => {
    const url = state.pendingLogin?.authUrl || state.pendingLogin?.verificationUrl;
    if (url) await app.openLink({ url }).catch(() => {});
  });
  document.getElementById('btn-copy-auth-url')?.addEventListener('click', async () => {
    const url = state.pendingLogin?.authUrl || state.pendingLogin?.verificationUrl;
    if (url) await navigator.clipboard.writeText(url).catch(() => {});
  });
  document.getElementById('apikey-input')?.addEventListener('input', (e) => {
    state.apiKeyInput = e.target.value;
  });
  document.getElementById('btn-login-apikey')?.addEventListener('click', () => startLogin('apiKey', state.apiKeyInput));

  // Project Manager Modal events
  document.getElementById('btn-close-proj-modal')?.addEventListener('click', () => {
    state.showProjectModal = false;
    state.projFeedback = null;
    render();
  });
  const pathInp = document.getElementById('proj-path-input');
  if (pathInp) {
    pathInp.addEventListener('input', (e) => {
      state.projPathInput = e.target.value;
      if (state.projFeedback) state.projFeedback = null;
    });
    pathInp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        submitAddProject();
      }
    });
  }
  document.getElementById('proj-name-input')?.addEventListener('input', (e) => {
    state.projNameInput = e.target.value;
  });
  document.getElementById('chk-create-missing')?.addEventListener('change', (e) => {
    state.projCreateIfMissing = e.target.checked;
  });
  document.getElementById('chk-new-thread')?.addEventListener('change', (e) => {
    state.projStartNewThread = e.target.checked;
  });
  document.getElementById('btn-submit-proj')?.addEventListener('click', () => submitAddProject());
  document.getElementById('btn-force-create-dir')?.addEventListener('click', () => {
    if (state.projFeedback?.resolvedPath) submitAddProject(state.projFeedback.resolvedPath, true);
  });
  document.getElementById('btn-use-parent-dir')?.addEventListener('click', () => {
    if (state.projFeedback?.parentDir) submitAddProject(state.projFeedback.parentDir, false);
  });
  document.getElementById('btn-finder-pick')?.addEventListener('click', pickFolderWithFinder);
  document.getElementById('btn-toggle-browser')?.addEventListener('click', async () => {
    state.showDirBrowser = !state.showDirBrowser;
    render();
    if (state.showDirBrowser) await browseDirectory(state.projPathInput.trim() || state.settings.workingDirectory || '');
  });
  document.getElementById('btn-hide-browser')?.addEventListener('click', () => {
    state.showDirBrowser = false;
    render();
  });
  document.getElementById('btn-use-browsed-dir')?.addEventListener('click', () => {
    if (state.browserData?.currentDir) {
      state.projPathInput = state.browserData.currentDir;
      state.showDirBrowser = false;
      render();
    }
  });
  document.querySelectorAll('[data-browse-dir]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = btn.dataset.browseDir;
      if (p) {
        state.projPathInput = p;
        browseDirectory(p);
      }
    });
  });
  document.querySelectorAll('[data-select-proj]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      state.showProjectModal = false;
      await persistSettings({ workingDirectory: btn.dataset.selectProj });
    });
  });
  document.querySelectorAll('[data-remove-proj]').forEach((btn) => {
    btn.addEventListener('click', () => removeProject(btn.dataset.removeProj));
  });
}

// Close popovers when clicking outside
document.addEventListener('click', () => {
  if (state.openPopover) {
    state.openPopover = null;
    render();
  }
});

function syncHostContext(ctx) {
  if (!ctx) return;
  if (ctx.theme) {
    applyDocumentTheme(ctx.theme);
    document.documentElement.dataset.theme = ctx.theme;
  }
  if (ctx.styles?.variables) {
    applyHostStyleVariables(ctx.styles.variables);
  }
}

app.ontoolinput = () => {
  if (!state.models.length && !state.signedIn) {
    state.loading = true;
    render();
  }
};

app.ontoolresult = (result) => {
  if (result?.isError) {
    state.error = result.content?.[0]?.text || 'Không khởi tạo được Codex.';
    state.loading = false;
    render();
    return;
  }
  if (result?.structuredContent) {
    applySnapshot(result.structuredContent);
    render();
    scrollStreamBottom();
  } else {
    refreshStatus();
  }
};

app.ontoolcancelled = () => {
  state.loading = false;
  state.busy = false;
  render();
};

app.onhostcontextchanged = syncHostContext;

render();

async function boot() {
  try {
    await app.connect();
    syncHostContext(app.getHostContext());
    const caps = app.getHostCapabilities();
    state.canMessage = Boolean(caps?.message);
    state.canOpenLinks = Boolean(caps?.openLinks);
    render();
  } catch (err) {
    state.loading = false;
    state.error = 'Không kết nối được với Antigravity MCP App host: ' + (err?.message || err);
    render();
  }
}

boot();
