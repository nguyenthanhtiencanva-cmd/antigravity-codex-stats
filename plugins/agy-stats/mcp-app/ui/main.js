import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';

const app = new App({ name: 'Antigravity Usage Stats', version: '0.2.0' }, {});

const state = {
  loading: true,
  busy: false,
  error: null,
  tab: 'live', // 'live' | 'overview' | 'sessions' | 'models' | 'requests'
  days: 7,
  tzOffsetMinutes: -new Date().getTimezoneOffset(),
  dashboard: null,
  sessions: [],
  sessionLimit: 30,
  sessionSearch: '',
  sessionDetail: null,
  sessionLoading: false,
  liveSession: null,
  pinnedLiveId: '', // '' = follow latest conversation automatically
  autoRefresh: true,
  reqSearch: '',
  reqSource: 'all',
  reqFilter: 'all',
  modelSort: { key: 'totalTokens', dir: -1 },
  canMessage: false,
};

let lastFilteredReqs = [];
let autoTimer = null;

function esc(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtTokens(n) {
  const v = Number(n) || 0;
  if (v >= 1e9) return (v / 1e9).toFixed(2) + 'B';
  if (v >= 1e6) return (v / 1e6).toFixed(2) + 'M';
  if (v >= 1e3) return (v / 1e3).toFixed(1) + 'k';
  return String(v);
}

function fmtCost(v) {
  if (v == null || !Number.isFinite(v)) return '--';
  if (v < 0.0005) return '$0.00';
  if (v < 0.1) return '$' + v.toFixed(3);
  return '$' + v.toFixed(2);
}

function fmtDur(ms) {
  if (ms == null || !Number.isFinite(ms)) return '--';
  if (ms < 1000) return Math.round(ms) + 'ms';
  if (ms < 60000) return (ms / 1000).toFixed(1) + 's';
  const s = Math.round(ms / 1000);
  return Math.floor(s / 60) + 'm ' + (s % 60) + 's';
}

function fmtBytes(b) {
  const v = Number(b) || 0;
  if (v >= 1024 * 1024 * 1024) return (v / (1024 * 1024 * 1024)).toFixed(1) + ' GB';
  if (v >= 1024 * 1024) return (v / (1024 * 1024)).toFixed(1) + ' MB';
  if (v >= 1024) return (v / 1024).toFixed(1) + ' KB';
  return v + ' B';
}

function fmtDateTime(ms) {
  if (ms == null) return '--';
  const d = new Date(ms + state.tzOffsetMinutes * 60000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}

function scheduleAutoRefresh() {
  if (autoTimer) {
    clearInterval(autoTimer);
    autoTimer = null;
  }
  if (!state.autoRefresh) return;
  autoTimer = setInterval(() => {
    if (document.visibilityState === 'hidden' || state.busy || state.loading) return;
    if (state.tab === 'live') {
      fetchLiveSession(state.pinnedLiveId, true);
    } else if (state.tab === 'sessions' && state.sessionDetail) {
      openSessionDetail(state.sessionDetail.conversationId, true);
    } else {
      fetchDashboard(state.days, state.sessionLimit, true);
    }
  }, 10_000);
}

function applyPayload(sc) {
  if (!sc || typeof sc !== 'object') return;
  if (typeof sc.days === 'number') state.days = sc.days;
  if (typeof sc.tzOffsetMinutes === 'number') state.tzOffsetMinutes = sc.tzOffsetMinutes;
  if (sc.dashboard) state.dashboard = sc.dashboard;
  if (Array.isArray(sc.sessions)) state.sessions = sc.sessions;
  if (sc.liveSession) state.liveSession = sc.liveSession;
  if (sc.sessionDetail) state.sessionDetail = sc.sessionDetail;
  if (sc.initialView && ['live', 'overview', 'sessions', 'models', 'requests'].includes(sc.initialView)) {
    state.tab = sc.initialView;
  }
  state.loading = false;
  state.error = null;
}

async function fetchLiveSession(conversationId = state.pinnedLiveId, silent = false) {
  if (!silent) {
    state.busy = true;
    state.error = null;
    render();
  }
  try {
    const res = await app.callServerTool({
      name: 'get_live_session',
      arguments: conversationId ? { conversationId } : {},
    });
    if (res?.isError) throw new Error(res.content?.[0]?.text || 'Không đọc được phiên hiện tại.');
    const sc = res?.structuredContent;
    if (sc?.liveSession) state.liveSession = sc.liveSession;
    if (typeof sc?.tzOffsetMinutes === 'number') state.tzOffsetMinutes = sc.tzOffsetMinutes;
    if (Array.isArray(sc?.recentSessions) && sc.recentSessions.length > 0 && state.sessions.length <= sc.recentSessions.length) {
      state.sessions = sc.recentSessions;
    }
  } catch (err) {
    if (!silent) state.error = err?.message || String(err);
  } finally {
    state.busy = false;
    state.loading = false;
    render();
  }
}

async function fetchDashboard(days = state.days, sessionLimit = state.sessionLimit, silent = false) {
  if (!silent) {
    state.busy = true;
    state.error = null;
    render();
  }
  try {
    const res = await app.callServerTool({
      name: 'get_dashboard',
      arguments: { days, sessionLimit },
    });
    if (res?.isError) {
      throw new Error(res.content?.[0]?.text || 'Không đọc được dữ liệu dashboard.');
    }
    applyPayload(res?.structuredContent);
  } catch (err) {
    if (!silent) state.error = err?.message || String(err);
  } finally {
    state.busy = false;
    state.loading = false;
    render();
  }
}

async function openSessionDetail(conversationId, silent = false) {
  if (!silent) {
    state.sessionLoading = true;
    state.error = null;
    render();
  }
  try {
    const res = await app.callServerTool({
      name: 'get_session_detail',
      arguments: { conversationId },
    });
    if (res?.isError) {
      throw new Error(res.content?.[0]?.text || 'Không đọc được chi tiết hội thoại.');
    }
    if (res?.structuredContent?.sessionDetail) {
      state.sessionDetail = res.structuredContent.sessionDetail;
    }
  } catch (err) {
    if (!silent) state.error = err?.message || String(err);
  } finally {
    state.sessionLoading = false;
    render();
  }
}

async function loadMoreSessions() {
  state.sessionLimit = Math.min(150, state.sessionLimit + 40);
  state.busy = true;
  render();
  try {
    const res = await app.callServerTool({
      name: 'list_sessions',
      arguments: { limit: state.sessionLimit },
    });
    if (Array.isArray(res?.structuredContent?.sessions)) {
      state.sessions = res.structuredContent.sessions;
    }
  } catch (err) {
    state.error = err?.message || String(err);
  } finally {
    state.busy = false;
    render();
  }
}

function renderContextWindowCard(detail) {
  const sp = detail.telemetry?.speed || {};
  const ctx = detail.telemetry?.context;
  const pct = ctx?.usedPercent != null ? Number(ctx.usedPercent) : 0;
  const pctCls = pct >= 85 ? 'bad' : pct >= 65 ? 'warn' : 'good';
  const cacheCls = (sp.cacheHitPercent ?? 0) >= 70 ? 'good' : sp.cacheHitPercent != null ? 'warn' : '';

  const catRows = (ctx?.categories || [])
    .map((c) => {
      const p = Math.min(100, Math.max(0, Number(c.percent) || 0));
      const isFree = /free/i.test(c.key || c.label || '');
      const toneClass = isFree ? 'tone-muted' : p >= 60 ? 'tone-warn' : '';
      return `
        <div class="cw-row">
          <div class="cw-row-top">
            <span>${esc(c.label)}</span>
            <span><strong>${fmtTokens(c.tokens)}</strong> <span class="muted">(${c.percent != null ? c.percent + '%' : '--'})</span></span>
          </div>
          <div class="cw-track"><div class="cw-fill ${toneClass}" style="width:${Math.max(p > 0 ? 1.5 : 0, p)}%"></div></div>
        </div>
      `;
    })
    .join('');

  const orchRows = (ctx?.orchestratorModels || [])
    .map((m) => {
      const dot = m.isCurrent ? '<span class="good">●</span>' : '<span class="muted">○</span>';
      const role = m.role ? `<span class="muted">[${esc(m.role)}]</span> ` : '';
      return `
        <div class="cw-orch-row">
          <span>${dot} ${role}<strong>${esc(m.fullName)}</strong></span>
          <span>${fmtTokens(m.usedTokens)} <span class="muted">(${m.usedPercent != null ? m.usedPercent + '%' : '--'})</span></span>
        </div>
      `;
    })
    .join('');

  return `
    <div class="cw-card">
      <div class="cw-hdr">
        <span class="cw-title">Context Window</span>
        <span class="cw-pct ${pctCls}">${ctx?.usedPercent != null ? ctx.usedPercent + '%' : '--'}</span>
      </div>
      ${
        ctx
          ? `<div class="muted" style="font-size:11px;margin:-6px 0 10px;">${fmtTokens(ctx.usedTokens)} / ${ctx.maxTokens ? fmtTokens(ctx.maxTokens) : '?'} tokens</div>`
          : '<div class="muted" style="font-size:12px;margin-bottom:8px;">Chưa có dữ liệu context cho phiên này.</div>'
      }
      ${catRows}

      <div class="cw-divider"></div>

      <div class="cw-kv"><span class="cw-kv-k">Compactions (nén)</span><span class="cw-kv-v">${ctx?.compactions ?? 0}</span></div>
      <div class="cw-kv"><span class="cw-kv-k">Input mới / Cache Read</span><span class="cw-kv-v">${fmtTokens(sp.newInputTokens)} / ${fmtTokens(sp.cacheReadTokens)}</span></div>
      <div class="cw-kv"><span class="cw-kv-k">Cache Hit %</span><span class="cw-kv-v ${cacheCls}">${sp.cacheHitPercent != null ? sp.cacheHitPercent + '%' : '--'}</span></div>
      <div class="cw-kv"><span class="cw-kv-k">Output / Thinking</span><span class="cw-kv-v">${fmtTokens(sp.outputTokens)} / ${fmtTokens(sp.thinkingTokens)}</span></div>
      <div class="cw-kv"><span class="cw-kv-k">Tốc độ TB / TTFT TB</span><span class="cw-kv-v">${sp.avgTps != null ? sp.avgTps + ' tok/s' : '--'} · ${fmtDur(sp.avgTtftMs)}</span></div>
      <div class="cw-kv"><span class="cw-kv-k">Gần nhất (TPS / TTFT)</span><span class="cw-kv-v">${sp.latestTps != null ? sp.latestTps + ' tok/s' : '--'} · ${fmtDur(sp.latestTtftMs)}</span></div>
      <div class="cw-kv"><span class="cw-kv-k">Requests / Chi phí ước tính</span><span class="cw-kv-v">${sp.requestCount ?? 0} · ${fmtCost(sp.estimatedCostUsd)}</span></div>

      ${
        orchRows
          ? `<div class="cw-divider"></div><div class="cw-sec-title">Models trong phiên</div>${orchRows}`
          : ''
      }
    </div>
  `;
}

function renderLiveTab() {
  const detail = state.liveSession;
  if (!detail) {
    return '<div class="panel empty">Chưa tìm thấy phiên hội thoại nào trên máy.</div>';
  }
  const sp = detail.telemetry?.speed || {};
  const ctx = detail.telemetry?.context;
  const turns = Array.isArray(detail.telemetry?.turns) ? detail.telemetry.turns : [];
  const anomalies = Array.isArray(detail.anomalies) ? detail.anomalies : [];
  const errors = Array.isArray(detail.errors) ? detail.errors : [];

  const switcher = `
    <div class="filters">
      <select class="select" id="live-session-sel" style="max-width:360px;">
        <option value="" ${state.pinnedLiveId === '' ? 'selected' : ''}>Tự theo dõi phiên mới nhất (${esc(detail.conversationId.slice(0, 8))}…)</option>
        ${state.sessions
          .slice(0, 20)
          .map(
            (s) =>
              `<option value="${esc(s.id)}" ${state.pinnedLiveId === s.id ? 'selected' : ''}>${esc(s.id.slice(0, 10))}… · ${esc(s.primaryModel)} · ${s.requests} reqs · ${fmtCost(s.estimatedCostUsd)}</option>`,
          )
          .join('')}
      </select>
      <span class="badge ${detail.source === 'cli' ? 'badge-cli' : 'badge-desktop'}">${esc(detail.source)}</span>
      <span class="muted" style="font-size:11px;">Cập nhật ${esc(fmtDateTime(detail.modifiedMs))} · DB ${fmtBytes(detail.sizeBytes)}</span>
    </div>
  `;

  const pills = `
    <div class="cw-pill-strip">
      ${ctx ? `<span class="cw-pill">Context: <strong class="${(ctx.usedPercent ?? 0) >= 85 ? 'bad' : (ctx.usedPercent ?? 0) >= 65 ? 'warn' : 'good'}">${ctx.usedPercent ?? '--'}%</strong> (${fmtTokens(ctx.usedTokens)}/${ctx.maxTokens ? fmtTokens(ctx.maxTokens) : '?'})</span>` : ''}
      <span class="cw-pill">Cache: <strong class="${(sp.cacheHitPercent ?? 0) >= 70 ? 'good' : 'warn'}">${sp.cacheHitPercent != null ? sp.cacheHitPercent + '%' : '--'}</strong></span>
      <span class="cw-pill">${sp.latestTps != null ? sp.latestTps + ' tok/s' : '--'} · TTFT ${fmtDur(sp.latestTtftMs)}</span>
      <span class="cw-pill">Ước tính: <strong>${fmtCost(sp.estimatedCostUsd)}</strong></span>
      ${detail.anomalyCount > 0 ? `<span class="cw-pill bad">⚠ Rớt cache: ${detail.anomalyCount}</span>` : ''}
      ${detail.errorCount > 0 ? `<span class="cw-pill bad">Lỗi/retry: ${detail.errorCount}</span>` : ''}
    </div>
  `;

  const anomBox = anomalies.length
    ? `
      <div class="panel">
        <div class="panel-hdr"><span class="panel-title bad">Cảnh báo rớt Cache (${detail.anomalyCount})</span></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Thời gian</th><th>Model</th><th>Loại</th><th class="num">Hit %</th><th class="num">Cache</th></tr></thead>
            <tbody>
              ${anomalies
                .slice(-8)
                .reverse()
                .map((r) => {
                  const a = r.cacheAnomaly;
                  return `
                    <tr class="row-anom">
                      <td class="mono muted">${esc(fmtDateTime(r.timestampMs))}</td>
                      <td><strong>${esc(r.shortModel || r.model)}</strong></td>
                      <td><span class="badge-anom">${esc(a.kind)}</span></td>
                      <td class="num">${a.prevHit}% → ${a.curHit}%</td>
                      <td class="num">${fmtTokens(a.prevCache)} → ${fmtTokens(a.curCache)}</td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `
    : '';

  const errBox = errors.length
    ? `
      <div class="panel">
        <div class="panel-hdr"><span class="panel-title bad">Lỗi / Retry gần nhất (${detail.errorCount})</span></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Thời gian</th><th>Model</th><th>Chi tiết</th></tr></thead>
            <tbody>
              ${errors
                .slice(-5)
                .reverse()
                .map((r) => {
                  const msg = [r.error, ...(r.retryErrors || [])].filter(Boolean).join(' ; ');
                  return `<tr><td class="mono muted">${esc(fmtDateTime(r.timestampMs))}</td><td>${esc(r.shortModel || r.model)}</td><td class="bad" style="font-size:11px;word-break:break-word;">${esc(msg)}</td></tr>`;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `
    : '';

  const turnsBox = turns.length
    ? `
      <div class="panel">
        <div class="panel-hdr"><span class="panel-title">Các lượt gần nhất (${Math.min(12, turns.length)}/${detail.telemetry?.totalTurnsCount ?? turns.length})</span></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th class="num">#</th><th>Model</th><th class="num">TG</th><th>Tools</th><th class="num">TPS</th><th class="num">Cache</th><th class="num">Chi phí</th></tr></thead>
            <tbody>
              ${[...turns]
                .reverse()
                .slice(0, 12)
                .map(
                  (t) => `
                  <tr>
                    <td class="num">#${t.turnNumber}</td>
                    <td>${esc(t.model || '--')}</td>
                    <td class="num">${fmtDur(t.durationMs)}</td>
                    <td class="mono">${t.toolCount} (R:${t.reads} E:${t.edits} C:${t.commands})</td>
                    <td class="num">${t.tps != null ? t.tps : '--'}</td>
                    <td class="num">${t.cacheHitPercent != null ? t.cacheHitPercent + '%' : '--'}</td>
                    <td class="num">${fmtCost(t.costUsd)}</td>
                  </tr>
                `,
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `
    : '<div class="panel muted">Chưa có thống kê từng lượt cho phiên này.</div>';

  return `
    ${switcher}
    ${pills}
    <div class="live-grid">
      ${renderContextWindowCard(detail)}
      <div>
        ${anomBox}
        ${errBox}
        ${turnsBox}
      </div>
    </div>
  `;
}

function renderKpis() {
  const s = state.dashboard?.summary;
  if (!s) return '';
  const cacheCls = (s.cacheHitPercent ?? 0) >= 70 ? 'good' : s.cacheHitPercent != null ? 'warn' : '';
  const anomCls = (s.anomalyCount || 0) > 0 ? 'bad' : 'muted';
  return `
    <div class="kpi-grid">
      <div class="kpi">
        <div class="kpi-label">Tổng Requests (${state.days === 0 ? 'All' : state.days + 'd'})</div>
        <div class="kpi-val">${s.totalRequests ?? 0}</div>
        <div class="kpi-sub">Desktop: ${s.desktopRequests ?? 0} · CLI: ${s.cliRequests ?? 0}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Tổng Tokens</div>
        <div class="kpi-val">${fmtTokens(s.totalTokens)}</div>
        <div class="kpi-sub">In mới: ${fmtTokens(s.inputTokens)} · Out: ${fmtTokens(s.outputTokens)} · Think: ${fmtTokens(s.thinkingTokens)}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Cache Hit TB</div>
        <div class="kpi-val ${cacheCls}">${s.cacheHitPercent != null ? s.cacheHitPercent + '%' : '--'}</div>
        <div class="kpi-sub">Cache read: ${fmtTokens(s.cacheReadTokens)}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Tốc độ TB / TTFT</div>
        <div class="kpi-val">${s.avgTps != null ? s.avgTps + ' tok/s' : '--'}</div>
        <div class="kpi-sub">TTFT TB: ${fmtDur(s.avgTtftMs)}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Chi phí ước tính</div>
        <div class="kpi-val">${fmtCost(s.totalCostUsd)}</div>
        <div class="kpi-sub">Rớt cache: <strong class="${anomCls}">${s.anomalyCount ?? 0}</strong> · Lỗi: ${s.errorCount ?? 0}</div>
      </div>
    </div>
  `;
}

function renderOverview() {
  const hm = Array.isArray(state.dashboard?.heatmap) ? state.dashboard.heatmap : [];
  const models = Array.isArray(state.dashboard?.models) ? state.dashboard.models : [];

  const cells = hm.map((d) => {
    const tip = `${d.date}: ${d.requests} reqs · ${fmtTokens(d.tokens)} tokens · ${fmtCost(d.costUsd > 0 ? d.costUsd : null)}`;
    return `<div class="hm-cell" data-level="${d.level}" title="${esc(tip)}"></div>`;
  }).join('');

  const bars = models.slice(0, 8).map((m) => `
    <div class="bar-row">
      <div class="bar-meta">
        <span><strong>${esc(m.model)}</strong> <span class="muted">(${m.requests} reqs)</span></span>
        <span>${m.sharePercent}% · ${fmtTokens(m.totalTokens)} · ${fmtCost(m.costUsd)}</span>
      </div>
      <div class="bar-track"><div class="bar-fill" style="width:${Math.max(2, m.sharePercent)}%"></div></div>
    </div>
  `).join('') || '<div class="muted">Chưa có dữ liệu model trong khoảng này.</div>';

  const activeDays = hm.filter((d) => d.requests > 0).slice(-14).reverse();
  const dayRows = activeDays.map((d) => `
    <tr>
      <td class="mono">${esc(d.date)}</td>
      <td class="num">${d.requests}</td>
      <td class="num">${fmtTokens(d.tokens)}</td>
      <td class="num">${fmtCost(d.costUsd > 0 ? d.costUsd : null)}</td>
    </tr>
  `).join('') || '<tr><td colspan="4" class="muted">Chưa có hoạt động nào.</td></tr>';

  return `
    <div class="panel">
      <div class="panel-hdr">
        <span class="panel-title">Biểu đồ nhiệt hoạt động 53 tuần (Desktop + CLI)</span>
        <div class="hm-legend">
          <span>Ít</span>
          <div class="hm-cell" data-level="0"></div>
          <div class="hm-cell" data-level="1"></div>
          <div class="hm-cell" data-level="2"></div>
          <div class="hm-cell" data-level="3"></div>
          <div class="hm-cell" data-level="4"></div>
          <span>Nhiều</span>
        </div>
      </div>
      <div class="heatmap-scroll"><div class="heatmap">${cells}</div></div>
    </div>

    <div class="panel">
      <div class="panel-hdr"><span class="panel-title">Phân bổ theo Model</span></div>
      ${bars}
    </div>

    <div class="panel">
      <div class="panel-hdr"><span class="panel-title">Ngày hoạt động gần nhất</span></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Ngày</th><th class="num">Reqs</th><th class="num">Tokens</th><th class="num">Chi phí ước tính</th></tr></thead>
          <tbody>${dayRows}</tbody>
        </table>
      </div>
    </div>
  `;
}

function renderSessionDetail(detail) {
  const turns = Array.isArray(detail.telemetry?.turns) ? detail.telemetry.turns : [];
  const anomalies = Array.isArray(detail.anomalies) ? detail.anomalies : [];
  const errors = Array.isArray(detail.errors) ? detail.errors : [];

  const anomHtml = anomalies.length ? `
    <div class="panel">
      <div class="panel-hdr"><span class="panel-title bad">Cảnh báo rớt Cache (${detail.anomalyCount})</span></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Thời gian</th><th>Model</th><th>Loại</th><th class="num">Gap</th><th class="num">Hit %</th><th class="num">Cache tokens</th></tr></thead>
          <tbody>
            ${anomalies.map((r) => {
              const a = r.cacheAnomaly;
              return `
                <tr class="row-anom">
                  <td class="mono muted">${esc(fmtDateTime(r.timestampMs))}</td>
                  <td><strong>${esc(r.shortModel || r.model)}</strong></td>
                  <td><span class="badge-anom">${esc(a.kind)}</span></td>
                  <td class="num">${(a.gapMs / 1000).toFixed(1)}s</td>
                  <td class="num">${a.prevHit}% → ${a.curHit}%</td>
                  <td class="num">${fmtTokens(a.prevCache)} → ${fmtTokens(a.curCache)}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>
  ` : '';

  const errHtml = errors.length ? `
    <div class="panel">
      <div class="panel-hdr"><span class="panel-title bad">Lỗi / Retry (${detail.errorCount})</span></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Thời gian</th><th>Model</th><th class="num">Retries</th><th>Chi tiết</th></tr></thead>
          <tbody>
            ${errors.map((r) => {
              const msg = [r.error, ...(r.retryErrors || [])].filter(Boolean).join(' ; ');
              return `
                <tr>
                  <td class="mono muted">${esc(fmtDateTime(r.timestampMs))}</td>
                  <td>${esc(r.shortModel || r.model)}</td>
                  <td class="num">${r.retries ?? 0}</td>
                  <td class="bad" style="font-size:11.5px;word-break:break-word;">${esc(msg)}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>
  ` : '';

  const turnRows = [...turns].reverse().slice(0, 40).map((t) => `
    <tr>
      <td class="num">#${t.turnNumber}</td>
      <td>${esc(t.model || '--')}</td>
      <td class="num">${fmtDur(t.durationMs)}</td>
      <td class="mono">${t.toolCount} (R:${t.reads} E:${t.edits} C:${t.commands} S:${t.searches})</td>
      <td class="num">${t.tps != null ? t.tps + ' tok/s' : '--'}</td>
      <td class="num">${t.cacheHitPercent != null ? t.cacheHitPercent + '%' : '--'}</td>
      <td class="num">${fmtCost(t.costUsd)}</td>
    </tr>
  `).join('');

  return `
    <div class="filters">
      <button class="btn" id="session-back">← Danh sách hội thoại</button>
      <span class="mono muted">${esc(detail.conversationId)}</span>
      <span class="badge ${detail.source === 'cli' ? 'badge-cli' : 'badge-desktop'}">${esc(detail.source)}</span>
      <span class="muted" style="font-size:11.5px;">Cập nhật: ${esc(fmtDateTime(detail.modifiedMs))} · DB ${fmtBytes(detail.sizeBytes)}</span>
    </div>

    <div class="live-grid">
      ${renderContextWindowCard(detail)}
      <div>
        ${anomHtml}
        ${errHtml}
        ${turns.length ? `
          <div class="panel">
            <div class="panel-hdr"><span class="panel-title">Các lượt hội thoại gần nhất (${Math.min(40, turns.length)}/${detail.telemetry?.totalTurnsCount ?? turns.length})</span></div>
            <div class="table-wrap">
              <table>
                <thead><tr><th class="num">Lượt</th><th>Model</th><th class="num">TG</th><th>Tools</th><th class="num">TPS</th><th class="num">Cache %</th><th class="num">Chi phí</th></tr></thead>
                <tbody>${turnRows}</tbody>
              </table>
            </div>
          </div>
        ` : ''}
      </div>
    </div>
  `;
}

function renderSessions() {
  if (state.sessionLoading) {
    return '<div class="panel loading">Đang đọc chi tiết hội thoại từ SQLite...</div>';
  }
  if (state.sessionDetail) {
    return renderSessionDetail(state.sessionDetail);
  }

  const q = state.sessionSearch.trim().toLowerCase();
  const filtered = state.sessions.filter((s) => {
    if (!q) return true;
    return `${s.id} ${s.primaryModel} ${s.source}`.toLowerCase().includes(q);
  });

  const rows = filtered.map((s) => `
    <tr class="clickable" data-open-session="${esc(s.id)}">
      <td class="mono"><strong>${esc(s.id.slice(0, 12))}…</strong></td>
      <td><span class="badge ${s.source === 'cli' ? 'badge-cli' : 'badge-desktop'}">${esc(s.source)}</span></td>
      <td class="mono muted" style="white-space:nowrap;">${esc(fmtDateTime(s.modifiedMs))}</td>
      <td>${esc(s.primaryModel || '--')}</td>
      <td class="num">${s.requests}</td>
      <td class="num">${fmtTokens(s.totalTokens)}</td>
      <td class="num">${s.cacheHitPercent != null ? s.cacheHitPercent + '%' : '--'}</td>
      <td class="num">${fmtCost(s.estimatedCostUsd)}</td>
      <td class="num ${s.anomalyCount > 0 ? 'bad' : 'muted'}">${s.anomalyCount}</td>
      <td class="num muted">${fmtBytes(s.sizeBytes)}</td>
    </tr>
  `).join('') || '<tr><td colspan="10" class="empty">Không tìm thấy hội thoại nào.</td></tr>';

  return `
    <div class="filters">
      <input class="input" id="sess-search" type="search" placeholder="Tìm hội thoại theo ID, model, nguồn..." value="${esc(state.sessionSearch)}" />
      <button class="btn" id="sess-more" ${state.busy ? 'disabled' : ''}>Tải thêm (${state.sessions.length})</button>
    </div>
    <div class="panel">
      <div class="panel-hdr">
        <span class="panel-title">Hội thoại gần nhất (bấm vào một dòng để xem chi tiết)</span>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>ID</th><th>Nguồn</th><th>Cập nhật</th><th>Model chính</th>
              <th class="num">Reqs</th><th class="num">Tokens</th><th class="num">Cache %</th>
              <th class="num">Chi phí</th><th class="num">RớtC</th><th class="num">DB</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </div>
  `;
}

function renderModels() {
  const models = [...(state.dashboard?.models || [])];
  const { key, dir } = state.modelSort;
  models.sort((a, b) => {
    const av = a[key] ?? -1;
    const bv = b[key] ?? -1;
    if (typeof av === 'string') return av.localeCompare(String(bv)) * dir;
    return (av - bv) * dir;
  });

  const arrow = (k) => (key === k ? (dir < 0 ? ' ↓' : ' ↑') : '');
  const rows = models.map((m) => `
    <tr>
      <td><strong>${esc(m.model)}</strong></td>
      <td class="num">${m.sharePercent}%</td>
      <td class="num">${m.requests}</td>
      <td class="num">${fmtTokens(m.inputTokens)}</td>
      <td class="num">${fmtTokens(m.cacheReadTokens)}</td>
      <td class="num">${fmtTokens(m.outputTokens)}</td>
      <td class="num">${fmtTokens(m.thinkingTokens)}</td>
      <td class="num">${m.cacheHitPercent != null ? m.cacheHitPercent + '%' : '--'}</td>
      <td class="num">${m.avgTps != null ? m.avgTps + ' tok/s' : '--'}</td>
      <td class="num">${fmtCost(m.costUsd)}</td>
    </tr>
  `).join('') || '<tr><td colspan="10" class="empty">Chưa có dữ liệu model.</td></tr>';

  return `
    <div class="panel">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th class="sortable" data-sort="model">Model${arrow('model')}</th>
              <th class="num sortable" data-sort="sharePercent">Tỷ lệ${arrow('sharePercent')}</th>
              <th class="num sortable" data-sort="requests">Reqs${arrow('requests')}</th>
              <th class="num sortable" data-sort="inputTokens">In mới${arrow('inputTokens')}</th>
              <th class="num sortable" data-sort="cacheReadTokens">Cache Read${arrow('cacheReadTokens')}</th>
              <th class="num sortable" data-sort="outputTokens">Output${arrow('outputTokens')}</th>
              <th class="num sortable" data-sort="thinkingTokens">Thinking${arrow('thinkingTokens')}</th>
              <th class="num sortable" data-sort="cacheHitPercent">Cache %${arrow('cacheHitPercent')}</th>
              <th class="num sortable" data-sort="avgTps">Avg TPS${arrow('avgTps')}</th>
              <th class="num sortable" data-sort="costUsd">Chi phí${arrow('costUsd')}</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </div>
  `;
}

function renderRequests() {
  const all = Array.isArray(state.dashboard?.requests) ? state.dashboard.requests : [];
  const q = state.reqSearch.trim().toLowerCase();
  const filtered = all.filter((r) => {
    if (state.reqSource !== 'all' && r.source !== state.reqSource) return false;
    if (state.reqFilter === 'anomalies' && !r.cacheAnomaly) return false;
    if (state.reqFilter === 'errors' && r.status !== 'error' && !(r.retryErrors && r.retryErrors.length)) return false;
    if (q) {
      const hay = `${r.model} ${r.shortModel} ${r.conversationId} ${r.error} ${(r.retryErrors || []).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  lastFilteredReqs = filtered;

  const rows = filtered.map((r, i) => {
    const a = r.cacheAnomaly;
    const anomHtml = a
      ? `<br><span class="badge-anom" title="Gap ${(a.gapMs / 1000).toFixed(1)}s · ${fmtTokens(a.prevCache)} → ${fmtTokens(a.curCache)}">⚠ ${esc(a.kind)} (${a.prevHit}% → ${a.curHit}%)</span>`
      : '';
    const errs = [r.error, ...(r.retryErrors || [])].filter(Boolean);
    const errHtml = errs.length
      ? `<div class="err-text" title="${esc(errs.join('\n'))}">${esc(errs.join(' ; '))}</div>
         <div class="action-row">
           <button class="btn btn-sm" data-copy-err="${i}">Copy</button>
           ${state.canMessage ? `<button class="btn btn-sm" data-ask-err="${i}">Hỏi agent</button>` : ''}
         </div>`
      : '<span class="good">OK</span>';
    return `
      <tr class="${a ? 'row-anom' : ''}">
        <td class="mono muted" style="white-space:nowrap;">${esc(fmtDateTime(r.timestampMs))}</td>
        <td><span class="badge ${r.source === 'cli' ? 'badge-cli' : 'badge-desktop'}">${esc(r.source)}</span></td>
        <td>
          <div><strong>${esc(r.shortModel || r.model)}</strong></div>
          <div class="mono muted clickable" data-open-session="${esc(r.conversationId)}" title="Xem chi tiết hội thoại ${esc(r.conversationId)}">${esc(r.conversationId.slice(0, 12))}… ${r.role ? '· ' + esc(r.role) : ''}</div>
        </td>
        <td class="num">${fmtTokens(r.inputTokens)} / ${fmtTokens(r.cacheReadTokens)}</td>
        <td class="num">${fmtTokens(r.outputTokens)}</td>
        <td class="num">${r.cacheHitPercent != null ? r.cacheHitPercent + '%' : '--'}${anomHtml}</td>
        <td class="num">${r.tps != null ? r.tps + ' tok/s' : '--'}<div class="muted" style="font-size:10.5px;">TTFT ${fmtDur(r.ttftMs)}</div></td>
        <td class="num">${fmtCost(r.costUsd)}</td>
        <td>${errHtml}</td>
      </tr>
    `;
  }).join('') || '<tr><td colspan="9" class="empty">Không có request nào khớp bộ lọc.</td></tr>';

  return `
    <div class="filters">
      <input class="input" id="req-search" type="search" placeholder="Tìm theo model, session ID, lỗi..." value="${esc(state.reqSearch)}" />
      <select class="select" id="req-source">
        <option value="all" ${state.reqSource === 'all' ? 'selected' : ''}>Nguồn: Desktop + CLI</option>
        <option value="desktop" ${state.reqSource === 'desktop' ? 'selected' : ''}>Chỉ Desktop</option>
        <option value="cli" ${state.reqSource === 'cli' ? 'selected' : ''}>Chỉ CLI</option>
      </select>
      <select class="select" id="req-filter">
        <option value="all" ${state.reqFilter === 'all' ? 'selected' : ''}>Tất cả (${all.length} mới nhất)</option>
        <option value="anomalies" ${state.reqFilter === 'anomalies' ? 'selected' : ''}>Rớt Cache bất thường</option>
        <option value="errors" ${state.reqFilter === 'errors' ? 'selected' : ''}>Có Lỗi / Retry</option>
      </select>
    </div>
    <div class="panel">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Thời gian</th><th>Nguồn</th><th>Model / Session</th>
              <th class="num">In / Cache</th><th class="num">Out</th><th class="num">Cache %</th>
              <th class="num">Tốc độ</th><th class="num">Chi phí</th><th>Trạng thái</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </div>
  `;
}

function render() {
  const root = document.getElementById('root');
  if (!root) return;

  const updated = state.liveSession?.telemetry?.updatedAtMs || state.dashboard?.updatedAtMs;
  const subText = updated
    ? `Cập nhật ${fmtDateTime(updated)}`
    : 'Chỉ đọc SQLite & transcript cục bộ';

  let bodyHtml = '';
  if (state.loading) {
    bodyHtml = '<div class="panel loading">Đang tải dữ liệu thống kê Antigravity...</div>';
  } else if (state.tab === 'live') {
    bodyHtml = renderLiveTab();
  } else if (!state.dashboard) {
    bodyHtml = '<div class="panel empty">Chưa có dữ liệu. Bấm <strong>Làm mới</strong> để đọc lịch sử sử dụng.</div>';
  } else {
    const showKpis = !(state.tab === 'sessions' && state.sessionDetail);
    let tabContent = '';
    if (state.tab === 'overview') tabContent = renderOverview();
    else if (state.tab === 'sessions') tabContent = renderSessions();
    else if (state.tab === 'models') tabContent = renderModels();
    else tabContent = renderRequests();
    bodyHtml = (showKpis ? renderKpis() : '') + tabContent;
  }

  root.innerHTML = `
    <div class="app">
      <div class="topbar">
        <div class="brand">
          <div class="brand-icon">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>
            </svg>
          </div>
          <div>
            <div class="brand-title">Usage Stats</div>
            <div class="brand-sub">${esc(subText)}</div>
          </div>
        </div>
        <div class="toolbar">
          <div class="tabs" id="tabs">
            <button class="tab-btn ${state.tab === 'live' ? 'active' : ''}" data-tab="live">Context Live</button>
            <button class="tab-btn ${state.tab === 'overview' ? 'active' : ''}" data-tab="overview">Tổng quan</button>
            <button class="tab-btn ${state.tab === 'sessions' ? 'active' : ''}" data-tab="sessions">Hội thoại</button>
            <button class="tab-btn ${state.tab === 'models' ? 'active' : ''}" data-tab="models">Models</button>
            <button class="tab-btn ${state.tab === 'requests' ? 'active' : ''}" data-tab="requests">Requests</button>
          </div>
          ${
            state.tab !== 'live'
              ? `<select class="select" id="range-sel" ${state.busy ? 'disabled' : ''}>
                  <option value="7" ${state.days === 7 ? 'selected' : ''}>7 ngày</option>
                  <option value="30" ${state.days === 30 ? 'selected' : ''}>30 ngày</option>
                  <option value="90" ${state.days === 90 ? 'selected' : ''}>90 ngày</option>
                  <option value="365" ${state.days === 365 ? 'selected' : ''}>53 tuần</option>
                  <option value="0" ${state.days === 0 ? 'selected' : ''}>Tất cả</option>
                </select>`
              : ''
          }
          <button class="btn ${state.autoRefresh ? 'btn-auto-on' : ''}" id="auto-btn" title="Tự làm mới mỗi 10 giây">
            ${state.autoRefresh ? '<span class="live-dot"></span>Auto 10s' : 'Auto: Tắt'}
          </button>
          <button class="btn" id="refresh-btn" ${state.busy ? 'disabled' : ''}>${state.busy ? 'Đang tải…' : 'Làm mới'}</button>
        </div>
      </div>

      ${state.error ? `<div class="error-box"><strong>Lỗi:</strong> ${esc(state.error)}</div>` : ''}
      ${bodyHtml}

      <div class="footer">
        <span>Chi phí hiển thị là ước lượng theo bảng giá tham chiếu, không phải hóa đơn chính thức.</span>
        <span>agy-stats v0.2 · Read-only MCP App</span>
      </div>
    </div>
  `;

  wireEvents();
}

function wireEvents() {
  document.getElementById('tabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tab]');
    if (!btn) return;
    state.tab = btn.dataset.tab;
    if (state.tab !== 'sessions') state.sessionDetail = null;
    render();
  });

  document.getElementById('auto-btn')?.addEventListener('click', () => {
    state.autoRefresh = !state.autoRefresh;
    scheduleAutoRefresh();
    render();
  });

  document.getElementById('range-sel')?.addEventListener('change', (e) => {
    const days = parseInt(e.target.value, 10);
    if (!Number.isNaN(days)) fetchDashboard(days, state.sessionLimit);
  });

  document.getElementById('refresh-btn')?.addEventListener('click', () => {
    if (state.tab === 'live') {
      fetchLiveSession(state.pinnedLiveId);
    } else if (state.tab === 'sessions' && state.sessionDetail) {
      openSessionDetail(state.sessionDetail.conversationId);
    } else {
      fetchDashboard(state.days, state.sessionLimit);
    }
  });

  document.getElementById('live-session-sel')?.addEventListener('change', (e) => {
    state.pinnedLiveId = e.target.value;
    fetchLiveSession(state.pinnedLiveId);
  });

  document.getElementById('session-back')?.addEventListener('click', () => {
    state.sessionDetail = null;
    render();
  });

  document.getElementById('sess-more')?.addEventListener('click', () => {
    loadMoreSessions();
  });

  const sessSearch = document.getElementById('sess-search');
  if (sessSearch) {
    sessSearch.addEventListener('input', (e) => {
      state.sessionSearch = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const next = document.getElementById('sess-search');
      if (next) {
        next.focus();
        next.setSelectionRange(pos, pos);
      }
    });
  }

  document.querySelectorAll('[data-open-session]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.dataset.openSession;
      if (!id) return;
      state.tab = 'sessions';
      openSessionDetail(id);
    });
  });

  document.querySelectorAll('th[data-sort]').forEach((th) => {
    th.addEventListener('click', () => {
      const k = th.dataset.sort;
      if (state.modelSort.key === k) state.modelSort.dir *= -1;
      else state.modelSort = { key: k, dir: -1 };
      render();
    });
  });

  const reqSearch = document.getElementById('req-search');
  if (reqSearch) {
    reqSearch.addEventListener('input', (e) => {
      state.reqSearch = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const next = document.getElementById('req-search');
      if (next) {
        next.focus();
        next.setSelectionRange(pos, pos);
      }
    });
  }

  document.getElementById('req-source')?.addEventListener('change', (e) => {
    state.reqSource = e.target.value;
    render();
  });

  document.getElementById('req-filter')?.addEventListener('change', (e) => {
    state.reqFilter = e.target.value;
    render();
  });

  document.querySelectorAll('[data-copy-err]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const r = lastFilteredReqs[Number(btn.dataset.copyErr)];
      if (!r) return;
      const txt = [
        `Request ID: ${r.id}`,
        `Conversation: ${r.conversationId}`,
        `Model: ${r.model} (${r.source})`,
        `Time: ${fmtDateTime(r.timestampMs)}`,
        r.error ? `Error: ${r.error}` : '',
        ...(r.retryErrors || []).map((e, k) => `Retry #${k + 1}: ${e}`),
      ].filter(Boolean).join('\n');
      try {
        await navigator.clipboard.writeText(txt);
        btn.textContent = 'Đã copy';
        setTimeout(() => { btn.textContent = 'Copy'; }, 1400);
      } catch {}
    });
  });

  document.querySelectorAll('[data-ask-err]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const r = lastFilteredReqs[Number(btn.dataset.askErr)];
      if (!r || !state.canMessage) return;
      const msg = [
        `Phân tích lỗi trong request này giúp tôi:`,
        `- Session: ${r.conversationId}`,
        `- Model: ${r.model}`,
        `- Time: ${fmtDateTime(r.timestampMs)}`,
        r.error ? `- Error: ${r.error}` : '',
      ].filter(Boolean).join('\n');
      try {
        await app.sendMessage({ role: 'user', content: [{ type: 'text', text: msg }] });
      } catch {}
    });
  });
}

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

app.ontoolinput = ({ arguments: args }) => {
  if (args && typeof args.days === 'number') state.days = args.days;
  if (!state.dashboard && !state.liveSession) {
    state.loading = true;
    render();
  }
};

app.ontoolresult = (result) => {
  if (result?.isError) {
    state.error = result.content?.[0]?.text || 'Tool trả về lỗi.';
    state.loading = false;
    render();
    return;
  }
  if (result?.structuredContent) {
    applyPayload(result.structuredContent);
    scheduleAutoRefresh();
    render();
  } else {
    fetchDashboard(state.days, state.sessionLimit);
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
    scheduleAutoRefresh();
    render();
  } catch (err) {
    state.loading = false;
    state.error = 'Không kết nối được với Antigravity MCP App host: ' + (err?.message || err);
    render();
  }
}

boot();
