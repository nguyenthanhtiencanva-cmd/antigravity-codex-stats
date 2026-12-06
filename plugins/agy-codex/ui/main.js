import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';

const app = new App({ name: 'Codex', version: '0.5.1' }, {});

const EFFORT_LABELS = {
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra',
  max: 'Max',
  ultra: 'Ultra',
};

const CTX_ICONS = {
  files: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>`,
  folder: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>`,
  mentions: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/></svg>`,
  actions: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="3.5"/><line x1="15" x2="9" y1="8" y2="16"/></svg>`,
  browser: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="3.8"/><line x1="20.7" x2="12" y1="8.2" y2="8.2"/><line x1="4.4" x2="8.7" y1="6.8" y2="14.1"/><line x1="11.1" x2="15.3" y1="21.4" y2="14.1"/></svg>`,
  drive: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9.1 3.5h5.8l6.1 10.7-2.9 5.3H5.9L3 14.2 9.1 3.5Z"/><path d="M9.1 3.5 15.2 14.2H3"/><path d="m14.9 3.5-6.1 10.7 2.9 5.3"/></svg>`,
};

const SLASH_ACTIONS = [
  {
    cmd: '/review',
    title: 'Review code & tìm lỗi',
    desc: 'Kiểm tra logic, race conditions và edge cases trong dự án',
    template: 'Hãy review kỹ các thay đổi và code hiện tại trong dự án, chỉ ra lỗi tiềm ẩn, edge cases và đề xuất cải thiện: ',
  },
  {
    cmd: '/plan',
    title: 'Lập kế hoạch triển khai',
    desc: 'Khảo sát codebase và thiết kế từng bước trước khi sửa file',
    template: 'Hãy khảo sát codebase và lập kế hoạch triển khai từng bước rõ ràng (chưa sửa file vội) cho yêu cầu sau: ',
  },
  {
    cmd: '/fix',
    title: 'Chẩn đoán & sửa lỗi',
    desc: 'Tìm nguyên nhân gốc rễ (root cause) và đề xuất bản vá',
    template: 'Hãy tìm nguyên nhân gốc rễ (root cause) và sửa dứt điểm vấn đề sau: ',
  },
  {
    cmd: '/explain',
    title: 'Giải thích kiến trúc & luồng dữ liệu',
    desc: 'Tóm tắt cấu trúc module và cách hoạt động chi tiết',
    template: 'Hãy giải thích chi tiết kiến trúc, luồng dữ liệu và cách hoạt động của: ',
  },
  {
    cmd: '/test',
    title: 'Viết & kiểm tra Unit Test',
    desc: 'Tạo bộ kiểm thử bao phủ các trường hợp biên',
    template: 'Hãy viết bộ unit test đầy đủ bao phủ các trường hợp biên cho: ',
  },
  {
    cmd: '/web',
    title: 'Bật / Tắt Browser Live Search',
    desc: 'Chuyển nhanh chế độ tìm kiếm Web trực tiếp cho Codex',
    kind: 'toggle_web',
  },
  {
    cmd: '/new',
    title: 'Hội thoại mới',
    desc: 'Bắt đầu một phiên trò chuyện mới',
    kind: 'new_conv',
  },
  {
    cmd: '/project',
    title: 'Đổi / Thêm thư mục dự án',
    desc: 'Mở quản lý đường dẫn Folder dự án',
    kind: 'open_project',
  },
];

const state = {
  loading: true,
  busy: false,
  error: null,
  sidebarOpen: window.innerWidth >= 820,
  openPopover: null, // 'model' | 'plus' | 'project' | 'inline' | null
  plusSubView: 'root', // 'root' | 'files' | 'folder' | 'mentions' | 'actions' | 'browser' | 'drive'
  inlineTrigger: null, // { kind: 'mention' | 'action', query, tokenStart, tokenEnd, activeIndex }
  mentionQuery: '',
  actionQuery: '',
  workspaceFiles: [],
  workspaceFilesDir: '',
  workspaceLoading: false,
  entryBrowser: null,
  entryBrowserBusy: false,
  pastePathInput: '',
  pasteUrlInput: '',
  popoverMsg: null,
  signedIn: false,
  account: null,
  models: [],
  rateLimits: null,
  drive: { connected: false, mounts: [], driveFolderPath: '' },
  settings: {
    model: '',
    reasoningEffort: 'medium',
    sandboxMode: 'read-only',
    workingDirectory: '',
    savedWorkspaces: [],
    favoriteModels: ['gpt-6.2-sol', 'gpt-6.2-astra'],
    webSearch: false,
    driveFolderPath: '',
  },
  projects: [],
  threads: [],
  activeThreadId: null,
  draft: '',
  attachedImages: [], // [{ path, name }]
  attachedFiles: [], // [{ path, name, size }]
  attachedFolders: [], // [{ path, name }]
  attachedUrls: [], // string[]
  attachedThreads: [], // [{ localId, title }]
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
  if (sc.drive) state.drive = sc.drive;
  if (sc.settings) {
    const prevDir = state.settings.workingDirectory;
    state.settings = { ...state.settings, ...sc.settings };
    if (prevDir && prevDir !== state.settings.workingDirectory) {
      state.workspaceFiles = [];
      state.workspaceFilesDir = '';
    }
  }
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
  if (sc.activeJob && sc.activeJob.status === 'running') {
    state.activeJob = sc.activeJob;
    if (!state.activeThreadId && sc.activeJob.localThreadId) {
      state.activeThreadId = sc.activeJob.localThreadId;
    }
    startTurnPolling(sc.activeJob.jobId);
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
    if (sc?.settings) {
      const prevDir = state.settings.workingDirectory;
      state.settings = { ...state.settings, ...sc.settings };
      if (prevDir !== state.settings.workingDirectory) {
        state.workspaceFiles = [];
        state.workspaceFilesDir = '';
      }
    }
    if (Array.isArray(sc?.projects)) state.projects = sc.projects;
    if (sc?.drive) state.drive = sc.drive;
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

function hasSendableContent() {
  return Boolean(
    state.draft.trim() ||
      state.attachedImages.length ||
      state.attachedFiles.length ||
      state.attachedFolders.length ||
      state.attachedUrls.length ||
      state.attachedThreads.length,
  );
}

function attachEntryItem(item) {
  if (!item?.path) return;
  const name = item.name || shortFolderName(item.path);
  if (item.isDir) {
    if (!state.attachedFolders.some((f) => f.path === item.path)) {
      state.attachedFolders.push({ path: item.path, name });
    }
  } else if (item.isImage) {
    if (!state.attachedImages.some((img) => img.path === item.path)) {
      state.attachedImages.push({ path: item.path, name });
    }
  } else {
    if (!state.attachedFiles.some((f) => f.path === item.path)) {
      state.attachedFiles.push({ path: item.path, name, size: item.size || 0 });
    }
  }
}

function attachUrlItem(rawUrl) {
  let u = String(rawUrl || '').trim();
  if (!u) return false;
  if (!/^https?:\/\//i.test(u) && /^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(u)) {
    u = 'https://' + u;
  }
  if (!/^https?:\/\/\S+/i.test(u)) {
    state.popoverMsg = { kind: 'err', text: 'Vui lòng nhập URL hợp lệ bắt đầu bằng https:// hoặc http://' };
    return false;
  }
  if (!state.attachedUrls.includes(u)) {
    state.attachedUrls.push(u);
  }
  state.popoverMsg = null;
  return true;
}

async function pickFilesAttachment() {
  state.popoverMsg = null;
  try {
    const res = await app.callServerTool({ name: 'codex_pick_files_dialog', arguments: {} });
    const sc = res?.structuredContent;
    if (sc?.ok && Array.isArray(sc.files) && sc.files.length) {
      for (const f of sc.files) {
        attachEntryItem({ path: f.path, name: f.name, isDir: false, isImage: f.isImage, size: f.size });
      }
      state.openPopover = null;
      state.plusSubView = 'root';
      render();
      document.getElementById('prompt-input')?.focus();
      return;
    }
    if (sc?.unsupported) {
      state.openPopover = 'plus';
      state.plusSubView = 'files';
      await loadEntryBrowser(state.settings.workingDirectory || '');
    }
  } catch {}
}

async function pickContextFolderNative(asDriveLink = false) {
  state.popoverMsg = null;
  try {
    const res = await app.callServerTool({ name: 'codex_pick_folder_dialog', arguments: {} });
    const sc = res?.structuredContent;
    if (sc?.ok && sc.folderPath) {
      if (asDriveLink) {
        await persistSettings({ driveFolderPath: sc.folderPath });
        state.openPopover = 'plus';
        state.plusSubView = 'drive';
        await loadEntryBrowser(sc.folderPath);
      } else {
        attachEntryItem({ path: sc.folderPath, name: sc.name || shortFolderName(sc.folderPath), isDir: true });
        state.openPopover = null;
        state.plusSubView = 'root';
        render();
        document.getElementById('prompt-input')?.focus();
      }
    }
  } catch {}
}

async function resolveAndAttachPastedPath(rawPath, expectDir = false, asDriveLink = false) {
  const targetPath = String(rawPath || '').trim();
  if (!targetPath) {
    state.popoverMsg = { kind: 'err', text: 'Vui lòng dán đường dẫn file hoặc folder.' };
    refreshPopoverAndChipsOnly();
    return;
  }
  try {
    const res = await app.callServerTool({ name: 'codex_resolve_path', arguments: { targetPath } });
    const sc = res?.structuredContent;
    if (!sc?.ok) {
      state.popoverMsg = { kind: 'err', text: sc?.message || 'Không tìm thấy đường dẫn trên máy.' };
      refreshPopoverAndChipsOnly();
      return;
    }
    if (expectDir && !sc.isDir) {
      state.popoverMsg = { kind: 'err', text: 'Đường dẫn này là file, vui lòng chọn đường dẫn thư mục (Folder).' };
      refreshPopoverAndChipsOnly();
      return;
    }
    if (asDriveLink) {
      state.pastePathInput = '';
      state.popoverMsg = null;
      await persistSettings({ driveFolderPath: sc.path });
      state.openPopover = 'plus';
      state.plusSubView = 'drive';
      await loadEntryBrowser(sc.path);
      return;
    }
    attachEntryItem(sc);
    state.pastePathInput = '';
    state.popoverMsg = null;
    state.openPopover = null;
    state.plusSubView = 'root';
    render();
    document.getElementById('prompt-input')?.focus();
  } catch (err) {
    state.popoverMsg = { kind: 'err', text: err?.message || String(err) };
    refreshPopoverAndChipsOnly();
  }
}

async function loadWorkspaceFiles(force = false) {
  const curDir = state.settings.workingDirectory || '';
  if (!force && state.workspaceFilesDir === curDir && state.workspaceFiles.length > 0) return;
  if (state.workspaceLoading) return;
  state.workspaceLoading = true;
  refreshPopoverAndChipsOnly();
  try {
    const res = await app.callServerTool({
      name: 'codex_list_workspace_files',
      arguments: curDir ? { workingDirectory: curDir } : {},
    });
    const sc = res?.structuredContent;
    if (sc && Array.isArray(sc.files)) {
      state.workspaceFiles = sc.files;
      state.workspaceFilesDir = sc.rootDir || curDir;
    }
  } catch {}
  state.workspaceLoading = false;
  refreshPopoverAndChipsOnly();
}

async function loadEntryBrowser(dirPath) {
  state.entryBrowserBusy = true;
  refreshPopoverAndChipsOnly();
  try {
    const res = await app.callServerTool({
      name: 'codex_browse_entries',
      arguments: dirPath ? { dirPath } : {},
    });
    const sc = res?.structuredContent;
    if (sc) {
      state.entryBrowser = sc;
      if (sc.drive) state.drive = sc.drive;
    }
  } catch {}
  state.entryBrowserBusy = false;
  refreshPopoverAndChipsOnly();
}

async function refreshDriveStatus() {
  state.popoverMsg = null;
  try {
    const res = await app.callServerTool({ name: 'codex_drive_status', arguments: {} });
    if (res?.structuredContent) {
      state.drive = res.structuredContent;
      if (state.drive.connected && state.drive.mounts[0]?.path) {
        await loadEntryBrowser(state.drive.mounts[0].path);
        return;
      }
      state.popoverMsg = {
        kind: 'warn',
        text: 'Chưa phát hiện thư mục Google Drive đồng bộ trên máy. Hãy đăng nhập Google Drive for Desktop hoặc chọn thư mục thủ công bên dưới.',
      };
    }
  } catch {}
  refreshPopoverAndChipsOnly();
}

function getFilteredMentionCandidates(query) {
  const q = String(query || '').trim().toLowerCase();
  const candidates = [];

  for (const f of state.workspaceFiles) {
    if (!q || f.relPath.toLowerCase().includes(q) || f.name.toLowerCase().includes(q)) {
      candidates.push({
        kind: f.isDir ? 'folder' : 'file',
        label: f.relPath,
        name: f.name,
        sub: f.isDir ? 'Folder trong dự án' : f.isImage ? 'Ảnh trong dự án' : 'File trong dự án',
        path: f.path,
        isDir: f.isDir,
        isImage: f.isImage,
      });
    }
    if (candidates.length >= 24) break;
  }

  for (const p of state.projects) {
    if (p.path === state.settings.workingDirectory) continue;
    if (!q || p.name.toLowerCase().includes(q) || p.path.toLowerCase().includes(q)) {
      candidates.push({
        kind: 'folder',
        label: p.name,
        name: p.name,
        sub: `Dự án: ${folderSubLabel(p.path)}`,
        path: p.path,
        isDir: true,
      });
    }
  }

  for (const t of state.threads) {
    if (t.localId === state.activeThreadId) continue;
    if (!q || (t.title || '').toLowerCase().includes(q)) {
      candidates.push({
        kind: 'thread',
        label: t.title,
        name: t.title,
        sub: 'Hội thoại gần đây',
        localId: t.localId,
      });
    }
    if (candidates.length >= 32) break;
  }

  return candidates.slice(0, 25);
}

function getFilteredSlashActions(query) {
  const q = String(query || '').replace(/^\//, '').trim().toLowerCase();
  if (!q) return SLASH_ACTIONS;
  return SLASH_ACTIONS.filter(
    (a) =>
      a.cmd.slice(1).toLowerCase().includes(q) ||
      a.title.toLowerCase().includes(q) ||
      a.desc.toLowerCase().includes(q),
  );
}

function executeSlashAction(act, fromInline = false) {
  if (!act) return;
  state.openPopover = null;
  state.plusSubView = 'root';
  state.inlineTrigger = null;

  if (act.kind === 'toggle_web') {
    if (fromInline) state.draft = '';
    persistSettings({ webSearch: !state.settings.webSearch });
    return;
  }
  if (act.kind === 'new_conv') {
    state.draft = '';
    state.activeThreadId = null;
    render();
    document.getElementById('prompt-input')?.focus();
    return;
  }
  if (act.kind === 'open_project') {
    if (fromInline) state.draft = '';
    openProjectModal();
    return;
  }
  if (act.template) {
    state.draft = act.template;
    render();
    const ta = document.getElementById('prompt-input');
    if (ta) {
      ta.focus();
      ta.setSelectionRange(ta.value.length, ta.value.length);
    }
  }
}

function applyMentionCandidate(cand, fromInline = false) {
  if (!cand) return;
  if (cand.kind === 'thread') {
    if (!state.attachedThreads.some((t) => t.localId === cand.localId)) {
      state.attachedThreads.push({ localId: cand.localId, title: cand.name });
    }
  } else {
    attachEntryItem(cand);
  }

  const trig = state.inlineTrigger;
  state.openPopover = null;
  state.plusSubView = 'root';
  state.inlineTrigger = null;

  const ta = document.getElementById('prompt-input');
  if (fromInline && trig && ta) {
    const insertToken = `@${cand.label} `;
    const before = state.draft.slice(0, trig.tokenStart);
    const after = state.draft.slice(trig.tokenEnd);
    state.draft = before + insertToken + after;
    ta.value = state.draft;
    const nextPos = before.length + insertToken.length;
    ta.focus();
    ta.setSelectionRange(nextPos, nextPos);
    autoResizeTextarea();
    refreshPopoverAndChipsOnly();
  } else {
    render();
    document.getElementById('prompt-input')?.focus();
  }
}

function detectInlineTrigger(text, cursorPos) {
  const before = String(text || '').slice(0, cursorPos);
  const slashMatch = /^\/([a-zA-Z0-9_-]*)$/.exec(before);
  if (slashMatch) {
    return {
      kind: 'action',
      query: slashMatch[1].toLowerCase(),
      tokenStart: 0,
      tokenEnd: cursorPos,
    };
  }
  const atMatch = /(?:^|\s)@([^\s@]{0,64})$/.exec(before);
  if (atMatch) {
    const fullMatch = atMatch[0];
    const atOffset = fullMatch.startsWith('@') ? atMatch.index : atMatch.index + 1;
    return {
      kind: 'mention',
      query: atMatch[1],
      tokenStart: atOffset,
      tokenEnd: cursorPos,
    };
  }
  return null;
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
  const rawPrompt = (overrideText ?? state.draft).trim();
  if (!rawPrompt && !hasSendableContent()) return;
  if (state.activeJob?.status === 'running') return;

  const prompt = rawPrompt || 'Hãy phân tích ngữ cảnh được đính kèm.';
  const prevAttachments = {
    images: [...state.attachedImages],
    files: [...state.attachedFiles],
    folders: [...state.attachedFolders],
    urls: [...state.attachedUrls],
    threads: [...state.attachedThreads],
  };

  const images = state.attachedImages.map((x) => x.path);
  const contextFiles = state.attachedFiles.map((x) => x.path);
  const additionalFolders = state.attachedFolders.map((x) => x.path);
  const contextUrls = [...state.attachedUrls];
  const mentionThreads = state.attachedThreads.map((x) => x.localId);
  const webSearch = Boolean(state.settings.webSearch) || contextUrls.length > 0;

  state.draft = '';
  state.attachedImages = [];
  state.attachedFiles = [];
  state.attachedFolders = [];
  state.attachedUrls = [];
  state.attachedThreads = [];
  state.openPopover = null;
  state.plusSubView = 'root';
  state.inlineTrigger = null;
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
        ...(contextFiles.length ? { contextFiles } : {}),
        ...(additionalFolders.length ? { additionalFolders } : {}),
        ...(contextUrls.length ? { contextUrls } : {}),
        ...(mentionThreads.length ? { mentionThreads } : {}),
        ...(webSearch ? { webSearch: true } : {}),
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
    state.draft = rawPrompt;
    state.attachedImages = prevAttachments.images;
    state.attachedFiles = prevAttachments.files;
    state.attachedFolders = prevAttachments.folders;
    state.attachedUrls = prevAttachments.urls;
    state.attachedThreads = prevAttachments.threads;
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
        await refreshStatus();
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

function renderMentionRowsHtml(candidates, activeIdx = -1, attrName = 'data-pick-mention') {
  if (state.workspaceLoading && !candidates.length) {
    return '<div style="padding:10px;font-size:12px;color:var(--muted);">Đang quét danh sách file trong dự án…</div>';
  }
  if (!candidates.length) {
    return '<div style="padding:10px;font-size:12px;color:var(--subtle);">Không tìm thấy file, folder hoặc hội thoại phù hợp.</div>';
  }
  return candidates
    .map((c, idx) => {
      const ico = c.kind === 'folder' ? '📁' : c.kind === 'thread' ? '💬' : c.isImage ? '🖼' : '📄';
      return `
        <button class="pop-row ${idx === activeIdx ? 'is-active' : ''}" ${attrName}="${idx}">
          <span style="font-size:13px;">${ico}</span>
          <div class="pop-row-main">
            <span class="pop-row-title">${esc(c.label)}</span>
            <span class="pop-row-sub">${esc(c.sub)}</span>
          </div>
          <span class="ctx-right-hint">＋</span>
        </button>
      `;
    })
    .join('');
}

function renderActionRowsHtml(actions, activeIdx = -1, attrName = 'data-pick-action') {
  if (!actions.length) {
    return '<div style="padding:10px;font-size:12px;color:var(--subtle);">Không có lệnh phù hợp.</div>';
  }
  return actions
    .map((a, idx) => {
      const extraBadge =
        a.kind === 'toggle_web' && state.settings.webSearch
          ? '<span class="badge badge-good">ON</span>'
          : `<span class="ctx-right-hint" style="font-family:ui-monospace,monospace;">${esc(a.cmd)}</span>`;
      return `
        <button class="pop-row ${idx === activeIdx ? 'is-active' : ''}" ${attrName}="${esc(a.cmd)}">
          <div class="pop-row-main">
            <span class="pop-row-title"><code style="font-size:11.5px;color:var(--accent);margin-right:6px;">${esc(a.cmd)}</code>${esc(a.title)}</span>
            <span class="pop-row-sub">${esc(a.desc)}</span>
          </div>
          ${extraBadge}
        </button>
      `;
    })
    .join('');
}

function renderEntryBrowserInnerHtml(allowAttachFolder = true) {
  const eb = state.entryBrowser;
  if (state.entryBrowserBusy && !eb) {
    return '<div style="padding:10px;font-size:12px;color:var(--muted);">Đang tải danh sách thư mục &amp; file…</div>';
  }
  if (!eb) return '';

  return `
    <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:6px;">
      ${(eb.quickRoots || [])
        .map(
          (r) =>
            `<button class="btn btn-sm" data-eb-nav="${esc(r.path)}" style="${r.isDrive ? 'border-color:var(--good);color:var(--good);' : ''}">${esc(r.label)}</button>`,
        )
        .join('')}
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;padding:5px 8px;background:var(--bg);border:1px solid var(--border-2);border-radius:7px;margin-bottom:6px;">
      <span class="proj-path" style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">📂 ${esc(eb.currentDir)}</span>
      <div style="display:flex;gap:4px;flex-shrink:0;">
        ${eb.parentDir ? `<button class="btn btn-sm" data-eb-nav="${esc(eb.parentDir)}">↑</button>` : ''}
        ${allowAttachFolder ? `<button class="btn btn-sm btn-primary" data-eb-attach-dir="${esc(eb.currentDir)}">+ Đính kèm folder</button>` : ''}
      </div>
    </div>
    <div class="pop-list" style="max-height:175px;">
      ${
        (eb.entries || []).length
          ? eb.entries
              .map((e) => {
                if (e.isDir) {
                  return `
                    <div class="pop-row" data-eb-nav="${esc(e.path)}">
                      <div class="pop-row-main">
                        <span class="pop-row-title">📁 ${esc(e.name)}</span>
                      </div>
                      <button class="btn btn-sm" data-eb-attach-entry="${esc(e.path)}" data-eb-isdir="1" title="Đính kèm folder này">＋</button>
                    </div>
                  `;
                }
                const kb = e.size ? `${Math.max(1, Math.round(e.size / 1024))} KB` : '';
                return `
                  <button class="pop-row" data-eb-attach-entry="${esc(e.path)}" data-eb-isdir="0" data-eb-isimg="${e.isImage ? '1' : '0'}" data-eb-size="${e.size || 0}">
                    <div class="pop-row-main">
                      <span class="pop-row-title">${e.isImage ? '🖼' : '📎'} ${esc(e.name)}</span>
                    </div>
                    <span class="ctx-right-hint">${esc(kb)} ＋</span>
                  </button>
                `;
              })
              .join('')
          : '<div style="padding:8px;font-size:11.5px;color:var(--subtle);">Thư mục trống.</div>'
      }
    </div>
  `;
}

function renderPlusPopover() {
  const sub = state.plusSubView || 'root';
  const msgHtml = state.popoverMsg
    ? `<div class="warn-box" style="margin:0 0 8px;padding:6px 9px;font-size:11.5px;${state.popoverMsg.kind === 'err' ? 'color:var(--bad);background:var(--bad-bg);' : ''}">${esc(state.popoverMsg.text)}</div>`
    : '';

  if (sub === 'root') {
    const browserBadge = state.settings.webSearch
      ? '<span class="ctx-right-ok">Live</span>'
      : state.attachedUrls.length
        ? `<span class="ctx-right-ok">${state.attachedUrls.length} URL</span>`
        : '';
    const driveBadge = state.drive?.connected
      ? '<span class="ctx-right-ok">Connected</span>'
      : '<span class="ctx-right-login">Log in</span>';

    return `
      <div class="popover add-ctx-root" id="popover-box">
        <div class="add-ctx-title">Add Context</div>
        <button class="ctx-item" id="ctx-btn-files">
          <span class="ctx-item-left"><span class="ctx-ico">${CTX_ICONS.files}</span><span>Files</span></span>
          ${state.attachedFiles.length + state.attachedImages.length ? `<span class="ctx-right-hint">${state.attachedFiles.length + state.attachedImages.length}</span>` : ''}
        </button>
        <button class="ctx-item" id="ctx-btn-folder">
          <span class="ctx-item-left"><span class="ctx-ico">${CTX_ICONS.folder}</span><span>Folder</span></span>
          ${state.attachedFolders.length ? `<span class="ctx-right-hint">${state.attachedFolders.length}</span>` : ''}
        </button>
        <button class="ctx-item" id="ctx-btn-mentions">
          <span class="ctx-item-left"><span class="ctx-ico">${CTX_ICONS.mentions}</span><span>Mentions</span></span>
        </button>
        <button class="ctx-item" id="ctx-btn-actions">
          <span class="ctx-item-left"><span class="ctx-ico">${CTX_ICONS.actions}</span><span>Actions</span></span>
        </button>
        <button class="ctx-item" id="ctx-btn-browser">
          <span class="ctx-item-left"><span class="ctx-ico">${CTX_ICONS.browser}</span><span>Browser</span></span>
          ${browserBadge}
        </button>
        <button class="ctx-item" id="ctx-btn-drive">
          <span class="ctx-item-left"><span class="ctx-ico">${CTX_ICONS.drive}</span><span>Drive</span></span>
          ${driveBadge}
        </button>
      </div>
    `;
  }

  if (sub === 'files') {
    return `
      <div class="popover add-ctx-sub" id="popover-box">
        <div class="sub-hdr">
          <button class="sub-back-btn" data-ctx-back="1">← Add Context · Files</button>
          <button class="btn btn-sm btn-primary" id="sub-pick-files-os">Mở hộp thoại chọn File…</button>
        </div>
        ${msgHtml}
        <div class="input-row" style="margin-bottom:8px;">
          <input class="input" id="sub-paste-path" style="flex:1;font-size:12px;" placeholder="Dán đường dẫn file (~/... hoặc /path/...)" value="${esc(state.pastePathInput)}" />
          <button class="btn btn-sm" id="sub-submit-file-path">Đính kèm</button>
        </div>
        ${renderEntryBrowserInnerHtml(false)}
      </div>
    `;
  }

  if (sub === 'folder') {
    return `
      <div class="popover add-ctx-sub" id="popover-box">
        <div class="sub-hdr">
          <button class="sub-back-btn" data-ctx-back="1">← Add Context · Folder</button>
          <button class="btn btn-sm btn-primary" id="sub-pick-folder-os">Chọn từ Finder…</button>
        </div>
        ${msgHtml}
        <div class="input-row" style="margin-bottom:8px;">
          <input class="input" id="sub-paste-path" style="flex:1;font-size:12px;" placeholder="Dán đường dẫn folder ngữ cảnh (~/...)" value="${esc(state.pastePathInput)}" />
          <button class="btn btn-sm" id="sub-submit-folder-path">+ Ngữ cảnh</button>
        </div>
        <div class="popover-hdr" style="padding-left:2px;">Đính kèm nhanh từ Dự án đã lưu</div>
        <div class="pop-list" style="max-height:150px;">
          ${state.projects
            .map((p) => {
              const isMain = p.path === state.settings.workingDirectory;
              return `
                <div class="pop-row" data-attach-saved-folder="${esc(p.path)}">
                  <div class="pop-row-main">
                    <span class="pop-row-title">📁 ${esc(p.name)} ${isMain ? '<span class="badge">Đang mở chính</span>' : ''}</span>
                    <span class="pop-row-sub">${esc(p.path)}</span>
                  </div>
                  ${isMain ? '' : '<span class="ctx-right-hint">+ Đính kèm</span>'}
                </div>
              `;
            })
            .join('')}
        </div>
        <div style="border-top:1px solid var(--border-2);margin-top:8px;padding-top:6px;">
          <button class="menu-item" id="sub-open-proj-modal" style="color:var(--accent);font-weight:600;padding:5px 8px;">📂 Đổi / Thêm thư mục Dự án chính…</button>
        </div>
      </div>
    `;
  }

  if (sub === 'mentions') {
    const cands = getFilteredMentionCandidates(state.mentionQuery);
    return `
      <div class="popover add-ctx-sub" id="popover-box">
        <div class="sub-hdr">
          <button class="sub-back-btn" data-ctx-back="1">← Add Context · @ Mentions</button>
          <button class="btn btn-sm" id="sub-reload-ws-files" title="Quét lại file trong dự án">↻</button>
        </div>
        <input class="pop-search" id="sub-mention-search" placeholder="Tìm file, folder trong dự án hoặc hội thoại…" value="${esc(state.mentionQuery)}" />
        <div class="pop-list" id="pop-dynamic-list">
          ${renderMentionRowsHtml(cands, 0, 'data-pick-sub-mention')}
        </div>
      </div>
    `;
  }

  if (sub === 'actions') {
    const acts = getFilteredSlashActions(state.actionQuery);
    return `
      <div class="popover add-ctx-sub" id="popover-box">
        <div class="sub-hdr">
          <button class="sub-back-btn" data-ctx-back="1">← Add Context · / Actions</button>
        </div>
        <input class="pop-search" id="sub-action-search" placeholder="Tìm nhanh lệnh (/review, /plan, /fix, /test…)" value="${esc(state.actionQuery)}" />
        <div class="pop-list" id="pop-dynamic-list">
          ${renderActionRowsHtml(acts, 0, 'data-pick-sub-action')}
        </div>
      </div>
    `;
  }

  if (sub === 'browser') {
    const webOn = Boolean(state.settings.webSearch);
    return `
      <div class="popover add-ctx-sub" id="popover-box">
        <div class="sub-hdr">
          <button class="sub-back-btn" data-ctx-back="1">← Add Context · Browser</button>
          <button class="btn btn-sm" id="sub-open-web-browser">↗ Mở Google</button>
        </div>
        ${msgHtml}
        <div class="toggle-card">
          <div style="min-width:0;">
            <div style="font-size:12.5px;font-weight:600;">Tìm kiếm Web trực tiếp (Live Search)</div>
            <div style="font-size:11px;color:var(--muted);">Cho phép Codex tra cứu tài liệu &amp; web mới nhất</div>
          </div>
          <button class="switch-btn ${webOn ? 'on' : ''}" id="sub-toggle-websearch" title="Bật / Tắt Live Web Search"></button>
        </div>
        <div class="form-label" style="margin-bottom:5px;">Đính kèm URL trang web / tài liệu tham khảo</div>
        <div class="input-row">
          <input class="input" id="sub-url-input" style="flex:1;font-size:12px;" placeholder="https://..." value="${esc(state.pasteUrlInput)}" />
          <button class="btn btn-sm btn-primary" id="sub-add-url-btn">+ Thêm URL</button>
        </div>
      </div>
    `;
  }

  // sub === 'drive'
  const connected = Boolean(state.drive?.connected);
  return `
    <div class="popover add-ctx-sub" id="popover-box">
      <div class="sub-hdr">
        <button class="sub-back-btn" data-ctx-back="1">← Add Context · Google Drive</button>
        ${connected ? '<span class="badge badge-good">Connected</span>' : '<span class="ctx-right-login" style="font-size:12px;">Log in</span>'}
      </div>
      ${msgHtml}
      ${
        connected
          ? `
            ${renderEntryBrowserInnerHtml(true)}
            <div style="border-top:1px solid var(--border-2);margin-top:8px;padding-top:7px;display:flex;justify-content:space-between;gap:6px;flex-wrap:wrap;">
              <button class="btn btn-sm" id="sub-open-gdrive-web">↗ Mở drive.google.com</button>
              <button class="btn btn-sm" id="sub-pick-drive-folder">Đổi thư mục Drive…</button>
            </div>
          `
          : `
            <div style="font-size:12px;color:var(--muted);margin-bottom:9px;line-height:1.5;">
              Đăng nhập <strong>Google Drive</strong> để đính kèm tài liệu trực tiếp vào phiên làm việc của Codex (tự động nhận diện <code>Google Drive for Desktop</code> hoặc thư mục đồng bộ).
            </div>
            <div style="display:flex;flex-direction:column;gap:7px;margin-bottom:9px;">
              <button class="btn btn-primary" id="sub-open-gdrive-web" style="justify-content:center;">🔑 Đăng nhập Google Drive trên Trình duyệt</button>
              <button class="btn" id="sub-pick-files-os" style="justify-content:center;">📎 Chọn file từ Google Drive qua Finder…</button>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button class="btn btn-sm" id="sub-pick-drive-folder" style="flex:1;justify-content:center;">📂 Liên kết thư mục Drive…</button>
                <button class="btn btn-sm" id="sub-refresh-drive">↻ Kiểm tra lại</button>
              </div>
            </div>
            <div class="form-label" style="margin-bottom:4px;">Hoặc dán link Google Drive / Docs / Sheets:</div>
            <div class="input-row">
              <input class="input" id="sub-url-input" style="flex:1;font-size:12px;" placeholder="https://drive.google.com/..." value="${esc(state.pasteUrlInput)}" />
              <button class="btn btn-sm" id="sub-add-url-btn">Đính kèm</button>
            </div>
          `
      }
    </div>
  `;
}

function renderInlineAutocompletePopover() {
  const trig = state.inlineTrigger;
  if (!trig) return '';
  if (trig.kind === 'action') {
    const acts = getFilteredSlashActions(trig.query);
    const activeIdx = acts.length ? Math.min(trig.activeIndex || 0, acts.length - 1) : -1;
    return `
      <div class="popover add-ctx-sub" id="popover-box">
        <div class="popover-hdr">Actions (↑↓ chọn · Enter áp dụng · Esc đóng)</div>
        <div class="pop-list">
          ${renderActionRowsHtml(acts, activeIdx, 'data-pick-inline-action')}
        </div>
      </div>
    `;
  }
  const cands = getFilteredMentionCandidates(trig.query);
  const activeIdx = cands.length ? Math.min(trig.activeIndex || 0, cands.length - 1) : -1;
  return `
    <div class="popover add-ctx-sub" id="popover-box">
      <div class="popover-hdr">@ Mentions (↑↓ chọn · Enter đính kèm · Esc đóng)</div>
      <div class="pop-list">
        ${renderMentionRowsHtml(cands, activeIdx, 'data-pick-inline-mention')}
      </div>
    </div>
  `;
}

function renderActivePopoverHtml() {
  if (state.openPopover === 'model') return renderModelPopover();
  if (state.openPopover === 'plus') return renderPlusPopover();
  if (state.openPopover === 'project') return renderProjectPopover();
  if (state.openPopover === 'inline') return renderInlineAutocompletePopover();
  return '';
}

function renderComposerChipsHtml() {
  const chips = [];
  if (state.settings.webSearch) {
    chips.push(
      `<span class="att-chip" style="border-color:var(--good);color:var(--good);">🌐 Browser Live <button class="sb-icon-btn" id="chip-off-web" style="padding:0 2px;">×</button></span>`,
    );
  }
  state.attachedImages.forEach((img, i) => {
    chips.push(
      `<span class="att-chip" title="${esc(img.path)}">🖼 ${esc(img.name)} <button class="sb-icon-btn" data-rm-img="${i}" style="padding:0 2px;">×</button></span>`,
    );
  });
  state.attachedFiles.forEach((f, i) => {
    chips.push(
      `<span class="att-chip" title="${esc(f.path)}">📎 ${esc(f.name)} <button class="sb-icon-btn" data-rm-file="${i}" style="padding:0 2px;">×</button></span>`,
    );
  });
  state.attachedFolders.forEach((d, i) => {
    chips.push(
      `<span class="att-chip" title="${esc(d.path)}">📁 ${esc(d.name)} <button class="sb-icon-btn" data-rm-folder="${i}" style="padding:0 2px;">×</button></span>`,
    );
  });
  state.attachedUrls.forEach((u, i) => {
    let shortU = u;
    try {
      const parsed = new URL(u);
      shortU = parsed.hostname + (parsed.pathname && parsed.pathname !== '/' ? parsed.pathname.slice(0, 18) : '');
    } catch {}
    chips.push(
      `<span class="att-chip" title="${esc(u)}">🔗 ${esc(shortU)} <button class="sb-icon-btn" data-rm-url="${i}" style="padding:0 2px;">×</button></span>`,
    );
  });
  state.attachedThreads.forEach((t, i) => {
    chips.push(
      `<span class="att-chip" title="${esc(t.title)}">💬 ${esc(t.title.slice(0, 24))} <button class="sb-icon-btn" data-rm-thread="${i}" style="padding:0 2px;">×</button></span>`,
    );
  });
  return chips.length ? `<div class="composer-chips">${chips.join('')}</div>` : '';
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
        const badges = [];
        if (Array.isArray(m.images)) m.images.forEach((n) => badges.push(`<span class="att-chip">🖼 ${esc(n)}</span>`));
        if (Array.isArray(m.files)) m.files.forEach((n) => badges.push(`<span class="att-chip">📎 ${esc(n)}</span>`));
        if (Array.isArray(m.folders)) m.folders.forEach((n) => badges.push(`<span class="att-chip">📁 ${esc(n)}</span>`));
        if (Array.isArray(m.urls)) {
          m.urls.forEach((u) => {
            let label = u;
            try {
              label = new URL(u).hostname;
            } catch {}
            badges.push(`<span class="att-chip" title="${esc(u)}">🔗 ${esc(label)}</span>`);
          });
        }
        if (Array.isArray(m.threads)) m.threads.forEach((n) => badges.push(`<span class="att-chip">💬 ${esc(n.slice(0, 24))}</span>`));
        if (m.webSearch) badges.push('<span class="att-chip">🌐 Browser</span>');
        const attHtml = badges.length ? `<div class="user-attachments">${badges.join('')}</div>` : '';
        return `
          <div class="turn-user">
            <div class="user-bubble">
              ${attHtml}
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

  return `
    <div class="agy-composer-outer">
      <div class="agy-composer-card">
        <div id="popover-slot">${renderActivePopoverHtml()}</div>
        <div id="composer-chips-slot">${renderComposerChipsHtml()}</div>
        <textarea
          class="composer-textarea"
          id="prompt-input"
          rows="1"
          placeholder="Ask anything, @ to mention, / for actions"
          ${isRunning ? 'disabled' : ''}
        >${esc(state.draft)}</textarea>

        <div class="composer-bar">
          <div class="cbar-left">
            <button class="c-plus-btn ${state.openPopover === 'plus' ? 'active' : ''}" id="btn-pop-plus" title="Add Context (Files, Folder, @ Mentions, / Actions, Browser, Drive)" ${isRunning ? 'disabled' : ''}>+</button>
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
                : `<button class="c-send-btn" id="btn-send" title="Gửi (Enter)" ${!hasSendableContent() ? 'disabled' : ''}>↑</button>`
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

function refreshPopoverAndChipsOnly() {
  const popSlot = document.getElementById('popover-slot');
  if (popSlot) popSlot.innerHTML = renderActivePopoverHtml();
  const chipsSlot = document.getElementById('composer-chips-slot');
  if (chipsSlot) chipsSlot.innerHTML = renderComposerChipsHtml();
  const sendBtn = document.getElementById('btn-send');
  if (sendBtn) sendBtn.disabled = !hasSendableContent();
  const plusBtn = document.getElementById('btn-pop-plus');
  if (plusBtn) plusBtn.classList.toggle('active', state.openPopover === 'plus');
  wirePopoverAndChipEvents();
}

function wireDynamicPopoverListEvents() {
  document.querySelectorAll('[data-pick-sub-mention]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cands = getFilteredMentionCandidates(state.mentionQuery);
      applyMentionCandidate(cands[Number(btn.dataset.pickSubMention)], false);
    });
  });

  document.querySelectorAll('[data-pick-sub-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const act = SLASH_ACTIONS.find((a) => a.cmd === btn.dataset.pickSubAction);
      executeSlashAction(act, false);
    });
  });
}

function wirePopoverAndChipEvents() {
  document.getElementById('popover-box')?.addEventListener('click', (e) => e.stopPropagation());

  // Model popover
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

  // Project quick switcher popover
  document.querySelectorAll('[data-quick-proj]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      state.openPopover = null;
      await persistSettings({ workingDirectory: btn.dataset.quickProj });
    });
  });
  document.getElementById('menu-open-proj-mgr')?.addEventListener('click', openProjectModal);

  // Add Context root menu items
  document.getElementById('ctx-btn-files')?.addEventListener('click', (e) => {
    if (e.shiftKey || e.altKey) {
      state.plusSubView = 'files';
      state.popoverMsg = null;
      refreshPopoverAndChipsOnly();
      loadEntryBrowser(state.settings.workingDirectory || '');
      return;
    }
    pickFilesAttachment();
  });

  document.getElementById('ctx-btn-folder')?.addEventListener('click', () => {
    state.plusSubView = 'folder';
    state.popoverMsg = null;
    refreshPopoverAndChipsOnly();
    document.getElementById('sub-paste-path')?.focus();
  });

  document.getElementById('ctx-btn-mentions')?.addEventListener('click', () => {
    state.plusSubView = 'mentions';
    state.mentionQuery = '';
    state.popoverMsg = null;
    refreshPopoverAndChipsOnly();
    loadWorkspaceFiles();
    document.getElementById('sub-mention-search')?.focus();
  });

  document.getElementById('ctx-btn-actions')?.addEventListener('click', () => {
    state.plusSubView = 'actions';
    state.actionQuery = '';
    state.popoverMsg = null;
    refreshPopoverAndChipsOnly();
    document.getElementById('sub-action-search')?.focus();
  });

  document.getElementById('ctx-btn-browser')?.addEventListener('click', () => {
    state.plusSubView = 'browser';
    state.popoverMsg = null;
    refreshPopoverAndChipsOnly();
    document.getElementById('sub-url-input')?.focus();
  });

  document.getElementById('ctx-btn-drive')?.addEventListener('click', () => {
    state.plusSubView = 'drive';
    state.popoverMsg = null;
    refreshPopoverAndChipsOnly();
    if (state.drive?.connected && state.drive.mounts[0]?.path) {
      loadEntryBrowser(state.drive.mounts[0].path);
    }
  });

  // Back button inside Add Context sub-views
  document.querySelectorAll('[data-ctx-back]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.plusSubView = 'root';
      state.popoverMsg = null;
      refreshPopoverAndChipsOnly();
    });
  });

  // Files & Folder sub-views
  document.getElementById('sub-pick-files-os')?.addEventListener('click', pickFilesAttachment);
  document.getElementById('sub-pick-folder-os')?.addEventListener('click', () => pickContextFolderNative(false));
  document.getElementById('sub-open-proj-modal')?.addEventListener('click', openProjectModal);

  const subPathInp = document.getElementById('sub-paste-path');
  if (subPathInp) {
    subPathInp.addEventListener('input', (e) => {
      state.pastePathInput = e.target.value;
    });
    subPathInp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        resolveAndAttachPastedPath(state.pastePathInput, state.plusSubView === 'folder', false);
      }
    });
  }
  document.getElementById('sub-submit-file-path')?.addEventListener('click', () => {
    resolveAndAttachPastedPath(state.pastePathInput, false, false);
  });
  document.getElementById('sub-submit-folder-path')?.addEventListener('click', () => {
    resolveAndAttachPastedPath(state.pastePathInput, true, false);
  });
  document.querySelectorAll('[data-attach-saved-folder]').forEach((row) => {
    row.addEventListener('click', () => {
      const p = row.dataset.attachSavedFolder;
      if (!p || p === state.settings.workingDirectory) return;
      attachEntryItem({ path: p, name: shortFolderName(p), isDir: true });
      state.openPopover = null;
      state.plusSubView = 'root';
      render();
      document.getElementById('prompt-input')?.focus();
    });
  });

  // Mentions & Actions sub-views (IME-safe search!)
  document.getElementById('sub-reload-ws-files')?.addEventListener('click', () => loadWorkspaceFiles(true));
  const mentionSearchInp = document.getElementById('sub-mention-search');
  if (mentionSearchInp) {
    mentionSearchInp.addEventListener('input', (e) => {
      state.mentionQuery = e.target.value;
      const listEl = document.getElementById('pop-dynamic-list');
      if (listEl) {
        listEl.innerHTML = renderMentionRowsHtml(getFilteredMentionCandidates(state.mentionQuery), 0, 'data-pick-sub-mention');
        wireDynamicPopoverListEvents();
      }
    });
    mentionSearchInp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        const cands = getFilteredMentionCandidates(state.mentionQuery);
        if (cands[0]) {
          e.preventDefault();
          applyMentionCandidate(cands[0], false);
        }
      }
    });
  }

  const actionSearchInp = document.getElementById('sub-action-search');
  if (actionSearchInp) {
    actionSearchInp.addEventListener('input', (e) => {
      state.actionQuery = e.target.value;
      const listEl = document.getElementById('pop-dynamic-list');
      if (listEl) {
        listEl.innerHTML = renderActionRowsHtml(getFilteredSlashActions(state.actionQuery), 0, 'data-pick-sub-action');
        wireDynamicPopoverListEvents();
      }
    });
    actionSearchInp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        const acts = getFilteredSlashActions(state.actionQuery);
        if (acts[0]) {
          e.preventDefault();
          executeSlashAction(acts[0], false);
        }
      }
    });
  }
  wireDynamicPopoverListEvents();

  // Browser & Drive sub-views
  document.getElementById('sub-toggle-websearch')?.addEventListener('click', async () => {
    await persistSettings({ webSearch: !state.settings.webSearch });
  });
  document.getElementById('sub-open-web-browser')?.addEventListener('click', async () => {
    await app.openLink({ url: 'https://www.google.com' }).catch(() => {});
  });
  document.getElementById('sub-open-gdrive-web')?.addEventListener('click', async () => {
    await app.openLink({ url: 'https://drive.google.com' }).catch(() => {});
  });
  document.getElementById('sub-pick-drive-folder')?.addEventListener('click', () => pickContextFolderNative(true));
  document.getElementById('sub-refresh-drive')?.addEventListener('click', refreshDriveStatus);

  const urlInp = document.getElementById('sub-url-input');
  if (urlInp) {
    urlInp.addEventListener('input', (e) => {
      state.pasteUrlInput = e.target.value;
    });
    urlInp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        if (attachUrlItem(state.pasteUrlInput)) {
          state.pasteUrlInput = '';
          state.openPopover = null;
          state.plusSubView = 'root';
          render();
          document.getElementById('prompt-input')?.focus();
        } else {
          refreshPopoverAndChipsOnly();
        }
      }
    });
  }
  document.getElementById('sub-add-url-btn')?.addEventListener('click', () => {
    if (attachUrlItem(state.pasteUrlInput)) {
      state.pasteUrlInput = '';
      state.openPopover = null;
      state.plusSubView = 'root';
      render();
      document.getElementById('prompt-input')?.focus();
    } else {
      refreshPopoverAndChipsOnly();
    }
  });

  // Entry browser (Drive & Files)
  document.querySelectorAll('[data-eb-nav]').forEach((el) => {
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-eb-attach-entry]')) return;
      loadEntryBrowser(el.dataset.ebNav);
    });
  });
  document.querySelectorAll('[data-eb-attach-dir]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = btn.dataset.ebAttachDir;
      if (!p) return;
      attachEntryItem({ path: p, name: shortFolderName(p), isDir: true });
      state.openPopover = null;
      state.plusSubView = 'root';
      render();
      document.getElementById('prompt-input')?.focus();
    });
  });
  document.querySelectorAll('[data-eb-attach-entry]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const p = btn.dataset.ebAttachEntry;
      if (!p) return;
      attachEntryItem({
        path: p,
        name: shortFolderName(p),
        isDir: btn.dataset.ebIsdir === '1',
        isImage: btn.dataset.ebIsimg === '1',
        size: Number(btn.dataset.ebSize) || 0,
      });
      state.openPopover = null;
      state.plusSubView = 'root';
      render();
      document.getElementById('prompt-input')?.focus();
    });
  });

  // Inline @ and / autocomplete clicks
  document.querySelectorAll('[data-pick-inline-mention]').forEach((btn) => {
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const cands = getFilteredMentionCandidates(state.inlineTrigger?.query || '');
      applyMentionCandidate(cands[Number(btn.dataset.pickInlineMention)], true);
    });
  });
  document.querySelectorAll('[data-pick-inline-action]').forEach((btn) => {
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const act = SLASH_ACTIONS.find((a) => a.cmd === btn.dataset.pickInlineAction);
      executeSlashAction(act, true);
    });
  });

  // Chip removal buttons
  document.getElementById('chip-off-web')?.addEventListener('click', () => {
    persistSettings({ webSearch: false });
  });
  document.querySelectorAll('[data-rm-img]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.attachedImages.splice(Number(btn.dataset.rmImg), 1);
      refreshPopoverAndChipsOnly();
    });
  });
  document.querySelectorAll('[data-rm-file]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.attachedFiles.splice(Number(btn.dataset.rmFile), 1);
      refreshPopoverAndChipsOnly();
    });
  });
  document.querySelectorAll('[data-rm-folder]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.attachedFolders.splice(Number(btn.dataset.rmFolder), 1);
      refreshPopoverAndChipsOnly();
    });
  });
  document.querySelectorAll('[data-rm-url]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.attachedUrls.splice(Number(btn.dataset.rmUrl), 1);
      refreshPopoverAndChipsOnly();
    });
  });
  document.querySelectorAll('[data-rm-thread]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.attachedThreads.splice(Number(btn.dataset.rmThread), 1);
      refreshPopoverAndChipsOnly();
    });
  });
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

  // Composer popover trigger buttons
  document.getElementById('btn-pop-plus')?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (state.openPopover === 'plus') {
      state.openPopover = null;
    } else {
      state.openPopover = 'plus';
      state.plusSubView = 'root';
      state.popoverMsg = null;
      state.inlineTrigger = null;
    }
    refreshPopoverAndChipsOnly();
  });
  document.getElementById('btn-pop-model')?.addEventListener('click', (e) => {
    e.stopPropagation();
    state.openPopover = state.openPopover === 'model' ? null : 'model';
    state.inlineTrigger = null;
    refreshPopoverAndChipsOnly();
  });
  document.getElementById('btn-pop-proj')?.addEventListener('click', (e) => {
    e.stopPropagation();
    state.openPopover = state.openPopover === 'project' ? null : 'project';
    state.inlineTrigger = null;
    refreshPopoverAndChipsOnly();
  });

  wirePopoverAndChipEvents();

  document.getElementById('btn-toggle-sandbox')?.addEventListener('click', () => {
    const next = state.settings.sandboxMode === 'workspace-write' ? 'read-only' : 'workspace-write';
    persistSettings({ sandboxMode: next });
  });

  // Textarea (Vietnamese IME safe + live @ Mentions & / Actions autocomplete!)
  const ta = document.getElementById('prompt-input');
  if (ta) {
    ta.addEventListener('input', (e) => {
      state.draft = e.target.value;
      autoResizeTextarea();
      const sendBtn = document.getElementById('btn-send');
      if (sendBtn) sendBtn.disabled = !hasSendableContent();

      if (e.isComposing) return;
      const cursor = ta.selectionStart ?? state.draft.length;
      const trig = detectInlineTrigger(state.draft, cursor);
      if (trig) {
        const prevIdx = state.inlineTrigger?.kind === trig.kind ? state.inlineTrigger.activeIndex || 0 : 0;
        state.inlineTrigger = { ...trig, activeIndex: prevIdx };
        state.openPopover = 'inline';
        if (trig.kind === 'mention') {
          loadWorkspaceFiles();
        }
        refreshPopoverAndChipsOnly();
      } else if (state.openPopover === 'inline') {
        state.openPopover = null;
        state.inlineTrigger = null;
        refreshPopoverAndChipsOnly();
      }
    });

    ta.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return;

      if (state.openPopover === 'inline' && state.inlineTrigger) {
        const isAction = state.inlineTrigger.kind === 'action';
        const items = isAction
          ? getFilteredSlashActions(state.inlineTrigger.query)
          : getFilteredMentionCandidates(state.inlineTrigger.query);

        if (e.key === 'Escape') {
          e.preventDefault();
          state.openPopover = null;
          state.inlineTrigger = null;
          refreshPopoverAndChipsOnly();
          return;
        }
        if (items.length > 0) {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            state.inlineTrigger.activeIndex = ((state.inlineTrigger.activeIndex || 0) + 1) % items.length;
            refreshPopoverAndChipsOnly();
            return;
          }
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            state.inlineTrigger.activeIndex =
              ((state.inlineTrigger.activeIndex || 0) - 1 + items.length) % items.length;
            refreshPopoverAndChipsOnly();
            return;
          }
          if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) {
            e.preventDefault();
            const idx = Math.min(state.inlineTrigger.activeIndex || 0, items.length - 1);
            if (isAction) executeSlashAction(items[idx], true);
            else applyMentionCandidate(items[idx], true);
            return;
          }
        }
      }

      if (e.key === 'Enter' && !e.shiftKey) {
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
    state.plusSubView = 'root';
    state.inlineTrigger = null;
    refreshPopoverAndChipsOnly();
  }
});

// Sync active turn or threads immediately when user returns to the Codex tab
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || state.loading) return;
  if (state.activeJob?.jobId) {
    startTurnPolling(state.activeJob.jobId);
  } else {
    app
      .callServerTool({ name: 'codex_status', arguments: {} })
      .then((r) => {
        if (r?.structuredContent) {
          applySnapshot(r.structuredContent);
          render();
        }
      })
      .catch(() => {});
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
