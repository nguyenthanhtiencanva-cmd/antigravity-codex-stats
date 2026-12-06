use crate::format::{format_timestamp_ms, format_tz_label};
use crate::telemetry::DashboardPayload;
use std::path::Path;

/// Safely serializes a value to JSON for embedding inside a `<script type="application/json">` tag.
fn safe_json_for_script<T: serde::Serialize>(val: &T) -> String {
    let raw = serde_json::to_string(val).unwrap_or_else(|_| "{}".to_string());
    let mut escaped = String::with_capacity(raw.len() + 32);
    for ch in raw.chars() {
        match ch {
            '<' => escaped.push_str(r"\u003c"),
            '>' => escaped.push_str(r"\u003e"),
            '&' => escaped.push_str(r"\u0026"),
            '\u{2028}' => escaped.push_str(r"\u2028"),
            '\u{2029}' => escaped.push_str(r"\u2029"),
            _ => escaped.push(ch),
        }
    }
    escaped
}

fn escape_html(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for ch in s.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(ch),
        }
    }
    out
}

pub fn render_dashboard_html(
    payload: &DashboardPayload,
    tz_offset_minutes: i32,
    data_dir: &Path,
) -> String {
    let data_json = safe_json_for_script(payload);
    let generated_at = escape_html(&format_timestamp_ms(
        payload.updated_at_ms as i64,
        tz_offset_minutes,
    ));
    let tz_label = escape_html(&format_tz_label(tz_offset_minutes));
    let range_label = if payload.range_days == 0 {
        "Tất cả thời gian".to_string()
    } else {
        format!("{} ngày gần nhất", payload.range_days)
    };
    let data_dir_str = escape_html(&data_dir.display().to_string());

    format!(
        r##"<!DOCTYPE html>
<html lang="vi" data-theme="dark">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Antigravity Stats Dashboard ({range_label})</title>
<style>
:root {{
  --bg: #0b1020;
  --surface: #12192d;
  --surface-2: #18223a;
  --border: rgba(148, 163, 184, 0.16);
  --ink: #f1f5f9;
  --muted: #94a3b8;
  --accent: #38bdf8;
  --accent-2: #818cf8;
  --good: #34d399;
  --warn: #fbbf24;
  --bad: #f87171;
  --hm0: #1a243d;
  --hm1: #164e63;
  --hm2: #0284c7;
  --hm3: #38bdf8;
  --hm4: #7dd3fc;
}}
[data-theme="light"] {{
  --bg: #f8fafc;
  --surface: #ffffff;
  --surface-2: #f1f5f9;
  --border: rgba(15, 23, 42, 0.1);
  --ink: #0f172a;
  --muted: #475569;
  --accent: #0284c7;
  --accent-2: #4f46e5;
  --good: #059669;
  --warn: #d97706;
  --bad: #dc2626;
  --hm0: #e2e8f0;
  --hm1: #bae6fd;
  --hm2: #38bdf8;
  --hm3: #0284c7;
  --hm4: #0369a1;
}}
* {{ box-sizing: border-box; }}
body {{
  margin: 0;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
  background: var(--bg);
  color: var(--ink);
  line-height: 1.5;
}}
.wrap {{
  max-width: 1240px;
  margin: 0 auto;
  padding: 24px 20px 48px;
}}
header {{
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  flex-wrap: wrap;
  gap: 16px;
  margin-bottom: 22px;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--border);
}}
h1 {{
  margin: 0 0 4px;
  font-size: 20px;
  font-weight: 700;
  letter-spacing: -0.01em;
  display: flex;
  align-items: center;
  gap: 10px;
}}
.pill {{
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  font-weight: 600;
  padding: 3px 9px;
  border-radius: 999px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  color: var(--accent);
}}
.meta {{
  font-size: 12.5px;
  color: var(--muted);
}}
.controls {{
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}}
.tabs {{
  display: inline-flex;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 3px;
  gap: 3px;
}}
.tab-btn, .btn {{
  appearance: none;
  border: 1px solid transparent;
  background: transparent;
  color: var(--muted);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  padding: 6px 13px;
  border-radius: 7px;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
}}
.tab-btn:hover, .btn:hover {{
  color: var(--ink);
  background: var(--surface-2);
}}
.tab-btn.active {{
  background: var(--accent);
  color: #082f49;
}}
[data-theme="light"] .tab-btn.active {{
  color: #ffffff;
}}
.btn {{
  border-color: var(--border);
  background: var(--surface);
  color: var(--ink);
}}
.kpi-grid {{
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
  gap: 12px;
  margin-bottom: 18px;
}}
.kpi {{
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 14px 16px;
}}
.kpi-label {{
  font-size: 12px;
  color: var(--muted);
  margin-bottom: 4px;
}}
.kpi-val {{
  font-size: 24px;
  font-weight: 700;
  letter-spacing: -0.02em;
}}
.kpi-sub {{
  font-size: 12px;
  color: var(--muted);
  margin-top: 4px;
}}
.panel {{
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 16px 18px;
  margin-bottom: 16px;
}}
.panel-hdr {{
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
  flex-wrap: wrap;
}}
.panel-title {{
  font-size: 14px;
  font-weight: 700;
}}
.heatmap-scroll {{
  overflow-x: auto;
  padding-bottom: 6px;
}}
.heatmap {{
  display: grid;
  grid-auto-flow: column;
  grid-template-rows: repeat(7, 12px);
  grid-auto-columns: 12px;
  gap: 3px;
  width: max-content;
}}
.hm-cell {{
  width: 12px;
  height: 12px;
  border-radius: 2.5px;
  background: var(--hm0);
}}
.hm-cell[data-level="1"] {{ background: var(--hm1); }}
.hm-cell[data-level="2"] {{ background: var(--hm2); }}
.hm-cell[data-level="3"] {{ background: var(--hm3); }}
.hm-cell[data-level="4"] {{ background: var(--hm4); }}
.hm-legend {{
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: var(--muted);
}}
.bar-row {{
  margin-bottom: 10px;
}}
.bar-meta {{
  display: flex;
  justify-content: space-between;
  font-size: 12.5px;
  margin-bottom: 4px;
  gap: 8px;
}}
.bar-track {{
  height: 8px;
  background: var(--surface-2);
  border-radius: 999px;
  overflow: hidden;
}}
.bar-fill {{
  height: 100%;
  background: linear-gradient(90deg, var(--accent), var(--accent-2));
  border-radius: 999px;
}}
.filters {{
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}}
.input, .select {{
  background: var(--surface);
  border: 1px solid var(--border);
  color: var(--ink);
  border-radius: 8px;
  padding: 7px 11px;
  font: inherit;
  font-size: 13px;
}}
.input {{ flex: 1; min-width: 220px; }}
.table-wrap {{
  overflow-x: auto;
}}
table {{
  width: 100%;
  border-collapse: collapse;
  font-size: 12.5px;
}}
th, td {{
  text-align: left;
  padding: 9px 10px;
  border-bottom: 1px solid var(--border);
  vertical-align: top;
}}
th {{
  font-size: 11.5px;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: var(--muted);
  white-space: nowrap;
  user-select: none;
}}
th.sortable {{ cursor: pointer; }}
th.sortable:hover {{ color: var(--ink); }}
.num {{ text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }}
tr.row-anom {{ background: rgba(248, 113, 113, 0.07); }}
.badge {{
  display: inline-block;
  font-size: 10.5px;
  font-weight: 700;
  padding: 2px 6px;
  border-radius: 5px;
  text-transform: uppercase;
}}
.badge-desktop {{ background: rgba(56, 189, 248, 0.15); color: var(--accent); }}
.badge-cli {{ background: rgba(129, 140, 248, 0.18); color: var(--accent-2); }}
.badge-anom {{
  display: inline-block;
  margin-top: 3px;
  font-size: 10.5px;
  font-weight: 600;
  padding: 2px 6px;
  border-radius: 5px;
  background: rgba(248, 113, 113, 0.16);
  color: var(--bad);
  white-space: nowrap;
}}
.good {{ color: var(--good); }}
.warn {{ color: var(--warn); }}
.bad {{ color: var(--bad); }}
.muted {{ color: var(--muted); }}
.mono {{ font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; }}
.err-text {{
  max-width: 240px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--bad);
  font-size: 11.5px;
}}
.mini-btn {{
  margin-top: 4px;
  padding: 2px 7px;
  font-size: 11px;
  border-radius: 5px;
  border: 1px solid var(--border);
  background: var(--surface-2);
  color: var(--ink);
  cursor: pointer;
}}
footer {{
  margin-top: 24px;
  font-size: 12px;
  color: var(--muted);
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}}
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div>
      <h1>Antigravity Stats <span class="pill">{range_label}</span></h1>
      <div class="meta">Snapshot lúc {generated_at} ({tz_label}) · Read-only từ <span class="mono">{data_dir_str}</span> (không CDP, không daemon)</div>
    </div>
    <div class="controls">
      <div class="tabs" id="tabs">
        <button class="tab-btn active" data-tab="overview">Tổng quan</button>
        <button class="tab-btn" data-tab="models">Models</button>
        <button class="tab-btn" data-tab="requests">Requests</button>
      </div>
      <button class="btn" id="theme-toggle" title="Đổi giao diện Sáng / Tối">Sáng / Tối</button>
    </div>
  </header>

  <section class="kpi-grid" id="kpis"></section>
  <main id="content"></main>

  <footer>
    <span>Chi phí hiển thị là ước lượng theo bảng giá tham chiếu cố định, không phải hóa đơn chính thức.</span>
    <span>Tạo bởi <strong>agy-stats</strong> (chỉ đọc SQLite &amp; transcript cục bộ)</span>
  </footer>
</div>

<script id="agy-data" type="application/json">{data_json}</script>
<script>
(() => {{
  const DATA = JSON.parse(document.getElementById('agy-data').textContent);
  const TZ_OFFSET_MIN = {tz_offset_minutes};

  const state = {{
    tab: 'overview',
    search: '',
    source: 'all',
    filter: 'all',
    modelSort: {{ key: 'totalTokens', dir: -1 }},
  }};

  function esc(v) {{
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }}

  function fmtTokens(n) {{
    const v = Number(n) || 0;
    if (v >= 1e9) return (v / 1e9).toFixed(2) + 'B';
    if (v >= 1e6) return (v / 1e6).toFixed(2) + 'M';
    if (v >= 1e3) return (v / 1e3).toFixed(1) + 'k';
    return String(v);
  }}

  function fmtCost(v) {{
    if (v == null || !isFinite(v)) return '--';
    if (v < 0.0005) return '$0.00';
    if (v < 0.1) return '$' + v.toFixed(3);
    return '$' + v.toFixed(2);
  }}

  function fmtDur(ms) {{
    if (ms == null || !isFinite(ms)) return '--';
    if (ms < 1000) return Math.round(ms) + 'ms';
    if (ms < 60000) return (ms / 1000).toFixed(1) + 's';
    const s = Math.round(ms / 1000);
    return Math.floor(s / 60) + 'm ' + (s % 60) + 's';
  }}

  function fmtDateTime(ms) {{
    if (ms == null) return '--';
    const d = new Date(ms + TZ_OFFSET_MIN * 60000);
    const pad = (n) => String(n).padStart(2, '0');
    return `${{d.getUTCFullYear()}}-${{pad(d.getUTCMonth() + 1)}}-${{pad(d.getUTCDate())}} ${{pad(d.getUTCHours())}}:${{pad(d.getUTCMinutes())}}:${{pad(d.getUTCSeconds())}}`;
  }}

  function renderKpis() {{
    const s = DATA.summary || {{}};
    const cacheCls = (s.cacheHitPercent ?? 0) >= 70 ? 'good' : (s.cacheHitPercent != null ? 'warn' : '');
    const anomCls = (s.anomalyCount || 0) > 0 ? 'bad' : 'muted';
    document.getElementById('kpis').innerHTML = `
      <div class="kpi">
        <div class="kpi-label">Tổng Requests</div>
        <div class="kpi-val">${{s.totalRequests ?? 0}}</div>
        <div class="kpi-sub">Desktop: ${{s.desktopRequests ?? 0}} · CLI: ${{s.cliRequests ?? 0}}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Tổng Tokens</div>
        <div class="kpi-val">${{fmtTokens(s.totalTokens)}}</div>
        <div class="kpi-sub">In mới: ${{fmtTokens(s.inputTokens)}} · Out: ${{fmtTokens(s.outputTokens)}} · Think: ${{fmtTokens(s.thinkingTokens)}}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Cache Hit %</div>
        <div class="kpi-val ${{cacheCls}}">${{s.cacheHitPercent != null ? s.cacheHitPercent + '%' : '--'}}</div>
        <div class="kpi-sub">Cache read: ${{fmtTokens(s.cacheReadTokens)}}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Tốc độ TB / TTFT</div>
        <div class="kpi-val">${{s.avgTps != null ? s.avgTps + ' tok/s' : '--'}}</div>
        <div class="kpi-sub">TTFT TB: ${{fmtDur(s.avgTtftMs)}}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Chi phí ước tính</div>
        <div class="kpi-val">${{fmtCost(s.totalCostUsd)}}</div>
        <div class="kpi-sub">Rớt cache: <strong class="${{anomCls}}">${{s.anomalyCount ?? 0}}</strong> · Lỗi: ${{s.errorCount ?? 0}}</div>
      </div>
    `;
  }}

  function renderOverview() {{
    const hm = Array.isArray(DATA.heatmap) ? DATA.heatmap : [];
    const models = Array.isArray(DATA.models) ? DATA.models : [];

    const cells = hm.map((d) => {{
      const tip = `${{d.date}}: ${{d.requests}} reqs · ${{fmtTokens(d.tokens)}} tokens · ${{fmtCost(d.costUsd > 0 ? d.costUsd : null)}}`;
      return `<div class="hm-cell" data-level="${{d.level}}" title="${{esc(tip)}}"></div>`;
    }}).join('');

    const bars = models.slice(0, 8).map((m) => `
      <div class="bar-row">
        <div class="bar-meta">
          <span><strong>${{esc(m.model)}}</strong> <span class="muted">(${{m.requests}} reqs)</span></span>
          <span>${{m.sharePercent}}% · ${{fmtTokens(m.totalTokens)}} · ${{fmtCost(m.costUsd)}}</span>
        </div>
        <div class="bar-track"><div class="bar-fill" style="width:${{Math.max(2, m.sharePercent)}}%"></div></div>
      </div>
    `).join('') || '<div class="muted">Chưa có dữ liệu model trong khoảng thời gian này.</div>';

    const activeDays = hm.filter((d) => d.requests > 0).slice(-14).reverse();
    const dayRows = activeDays.map((d) => `
      <tr>
        <td class="mono">${{esc(d.date)}}</td>
        <td class="num">${{d.requests}}</td>
        <td class="num">${{fmtTokens(d.tokens)}}</td>
        <td class="num">${{fmtCost(d.costUsd > 0 ? d.costUsd : null)}}</td>
      </tr>
    `).join('') || '<tr><td colspan="4" class="muted">Không có hoạt động nào.</td></tr>';

    return `
      <div class="panel">
        <div class="panel-hdr">
          <span class="panel-title">Biểu đồ nhiệt hoạt động 53 tuần (371 ngày)</span>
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
        <div class="heatmap-scroll"><div class="heatmap">${{cells}}</div></div>
      </div>

      <div class="panel">
        <div class="panel-hdr"><span class="panel-title">Phân bổ theo Model</span></div>
        ${{bars}}
      </div>

      <div class="panel">
        <div class="panel-hdr"><span class="panel-title">Ngày hoạt động gần nhất (tối đa 14 ngày)</span></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Ngày</th><th class="num">Requests</th><th class="num">Tokens</th><th class="num">Chi phí ước tính</th></tr></thead>
            <tbody>${{dayRows}}</tbody>
          </table>
        </div>
      </div>
    `;
  }}

  function renderModels() {{
    const models = [...(DATA.models || [])];
    const {{ key, dir }} = state.modelSort;
    models.sort((a, b) => {{
      const av = a[key] ?? -1;
      const bv = b[key] ?? -1;
      if (typeof av === 'string') return av.localeCompare(String(bv)) * dir;
      return (av - bv) * dir;
    }});

    const arrow = (k) => (key === k ? (dir < 0 ? ' ↓' : ' ↑') : '');
    const rows = models.map((m) => `
      <tr>
        <td><strong>${{esc(m.model)}}</strong></td>
        <td class="num">${{m.sharePercent}}%</td>
        <td class="num">${{m.requests}}</td>
        <td class="num">${{fmtTokens(m.inputTokens)}}</td>
        <td class="num">${{fmtTokens(m.cacheReadTokens)}}</td>
        <td class="num">${{fmtTokens(m.outputTokens)}}</td>
        <td class="num">${{fmtTokens(m.thinkingTokens)}}</td>
        <td class="num">${{m.cacheHitPercent != null ? m.cacheHitPercent + '%' : '--'}}</td>
        <td class="num">${{m.avgTps != null ? m.avgTps + ' tok/s' : '--'}}</td>
        <td class="num">${{fmtCost(m.costUsd)}}</td>
      </tr>
    `).join('') || '<tr><td colspan="10" class="muted">Chưa có dữ liệu.</td></tr>';

    return `
      <div class="panel">
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th class="sortable" data-sort="model">Model${{arrow('model')}}</th>
                <th class="num sortable" data-sort="sharePercent">Tỷ lệ${{arrow('sharePercent')}}</th>
                <th class="num sortable" data-sort="requests">Reqs${{arrow('requests')}}</th>
                <th class="num sortable" data-sort="inputTokens">In mới${{arrow('inputTokens')}}</th>
                <th class="num sortable" data-sort="cacheReadTokens">Cache Read${{arrow('cacheReadTokens')}}</th>
                <th class="num sortable" data-sort="outputTokens">Output${{arrow('outputTokens')}}</th>
                <th class="num sortable" data-sort="thinkingTokens">Thinking${{arrow('thinkingTokens')}}</th>
                <th class="num sortable" data-sort="cacheHitPercent">Cache %${{arrow('cacheHitPercent')}}</th>
                <th class="num sortable" data-sort="avgTps">Avg TPS${{arrow('avgTps')}}</th>
                <th class="num sortable" data-sort="costUsd">Chi phí${{arrow('costUsd')}}</th>
              </tr>
            </thead>
            <tbody>${{rows}}</tbody>
          </table>
        </div>
      </div>
    `;
  }}

  let lastFilteredReqs = [];

  function renderRequests() {{
    const all = Array.isArray(DATA.requests) ? DATA.requests : [];
    const q = state.search.trim().toLowerCase();
    const filtered = all.filter((r) => {{
      if (state.source !== 'all' && r.source !== state.source) return false;
      if (state.filter === 'anomalies' && !r.cacheAnomaly) return false;
      if (state.filter === 'errors' && r.status !== 'error' && !(r.retryErrors && r.retryErrors.length)) return false;
      if (q) {{
        const hay = `${{r.model}} ${{r.shortModel}} ${{r.conversationId}} ${{r.error}} ${{(r.retryErrors || []).join(' ')}}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }}
      return true;
    }});
    lastFilteredReqs = filtered;

    const rows = filtered.map((r, i) => {{
      const anom = r.cacheAnomaly;
      const anomHtml = anom
        ? `<br><span class="badge-anom" title="Gap ${{(anom.gapMs / 1000).toFixed(1)}}s · ${{fmtTokens(anom.prevCache)}} → ${{fmtTokens(anom.curCache)}}">⚠ ${{esc(anom.kind)}} (${{anom.prevHit}}% → ${{anom.curHit}}%)</span>`
        : '';
      const errs = [r.error, ...(r.retryErrors || [])].filter(Boolean);
      const errHtml = errs.length
        ? `<div class="err-text" title="${{esc(errs.join('\n'))}}">${{esc(errs.join(' ; '))}}</div><button class="mini-btn" data-copy-err="${{i}}">Copy lỗi</button>`
        : '<span class="good">OK</span>';
      return `
        <tr class="${{anom ? 'row-anom' : ''}}">
          <td class="mono muted" style="white-space:nowrap;">${{esc(fmtDateTime(r.timestampMs))}}</td>
          <td><span class="badge ${{r.source === 'cli' ? 'badge-cli' : 'badge-desktop'}}">${{esc(r.source)}}</span></td>
          <td>
            <div><strong>${{esc(r.shortModel || r.model)}}</strong></div>
            <div class="mono muted" title="${{esc(r.conversationId)}}">${{esc(r.conversationId.slice(0, 12))}}… ${{r.role ? '· ' + esc(r.role) : ''}}</div>
          </td>
          <td class="num">${{fmtTokens(r.inputTokens)}} / ${{fmtTokens(r.cacheReadTokens)}}</td>
          <td class="num">${{fmtTokens(r.outputTokens)}}</td>
          <td class="num">${{r.cacheHitPercent != null ? r.cacheHitPercent + '%' : '--'}}${{anomHtml}}</td>
          <td class="num">${{r.tps != null ? r.tps + ' tok/s' : '--'}}<div class="muted" style="font-size:11px;">TTFT ${{fmtDur(r.ttftMs)}}</div></td>
          <td class="num">${{fmtCost(r.costUsd)}}</td>
          <td>${{errHtml}}</td>
        </tr>
      `;
    }}).join('') || '<tr><td colspan="9" class="muted" style="text-align:center;padding:24px;">Không có request nào khớp bộ lọc.</td></tr>';

    return `
      <div class="filters">
        <input class="input" id="req-search" type="search" placeholder="Tìm theo model, conversation ID, lỗi..." value="${{esc(state.search)}}" />
        <select class="select" id="req-source">
          <option value="all" ${{state.source === 'all' ? 'selected' : ''}}>Nguồn: Desktop + CLI</option>
          <option value="desktop" ${{state.source === 'desktop' ? 'selected' : ''}}>Chỉ Desktop</option>
          <option value="cli" ${{state.source === 'cli' ? 'selected' : ''}}>Chỉ CLI</option>
        </select>
        <select class="select" id="req-filter">
          <option value="all" ${{state.filter === 'all' ? 'selected' : ''}}>Tất cả (${{all.length}} gần nhất)</option>
          <option value="anomalies" ${{state.filter === 'anomalies' ? 'selected' : ''}}>Rớt Cache bất thường</option>
          <option value="errors" ${{state.filter === 'errors' ? 'selected' : ''}}>Có Lỗi / Retry</option>
        </select>
      </div>
      <div class="panel">
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Thời gian</th>
                <th>Nguồn</th>
                <th>Model / Session</th>
                <th class="num">In / Cache</th>
                <th class="num">Output</th>
                <th class="num">Cache %</th>
                <th class="num">Tốc độ</th>
                <th class="num">Chi phí</th>
                <th>Trạng thái</th>
              </tr>
            </thead>
            <tbody>${{rows}}</tbody>
          </table>
        </div>
      </div>
    `;
  }}

  function render() {{
    document.querySelectorAll('#tabs .tab-btn').forEach((b) => {{
      b.classList.toggle('active', b.dataset.tab === state.tab);
    }});
    const el = document.getElementById('content');
    if (state.tab === 'overview') el.innerHTML = renderOverview();
    else if (state.tab === 'models') el.innerHTML = renderModels();
    else el.innerHTML = renderRequests();

    el.querySelectorAll('th[data-sort]').forEach((th) => {{
      th.addEventListener('click', () => {{
        const k = th.dataset.sort;
        if (state.modelSort.key === k) state.modelSort.dir *= -1;
        else state.modelSort = {{ key: k, dir: -1 }};
        render();
      }});
    }});

    const search = document.getElementById('req-search');
    if (search) {{
      search.addEventListener('input', (e) => {{
        state.search = e.target.value;
        const pos = e.target.selectionStart;
        render();
        const next = document.getElementById('req-search');
        if (next) {{
          next.focus();
          next.setSelectionRange(pos, pos);
        }}
      }});
    }}
    document.getElementById('req-source')?.addEventListener('change', (e) => {{
      state.source = e.target.value;
      render();
    }});
    document.getElementById('req-filter')?.addEventListener('change', (e) => {{
      state.filter = e.target.value;
      render();
    }});
    el.querySelectorAll('[data-copy-err]').forEach((btn) => {{
      btn.addEventListener('click', async () => {{
        const r = lastFilteredReqs[Number(btn.dataset.copyErr)];
        if (!r) return;
        const txt = [
          'Request ID: ' + r.id,
          'Conversation: ' + r.conversationId,
          'Model: ' + r.model + ' (' + r.source + ')',
          'Time: ' + fmtDateTime(r.timestampMs),
          r.error ? 'Error: ' + r.error : '',
          ...(r.retryErrors || []).map((e, k) => `Retry #${{k + 1}}: ${{e}}`),
        ].filter(Boolean).join('\n');
        try {{
          await navigator.clipboard.writeText(txt);
          btn.textContent = 'Đã copy';
          setTimeout(() => {{ btn.textContent = 'Copy lỗi'; }}, 1500);
        }} catch {{}}
      }});
    }});
  }}

  document.getElementById('tabs').addEventListener('click', (e) => {{
    const btn = e.target.closest('[data-tab]');
    if (!btn) return;
    state.tab = btn.dataset.tab;
    render();
  }});

  document.getElementById('theme-toggle').addEventListener('click', () => {{
    const root = document.documentElement;
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  }});

  renderKpis();
  render();
}})();
</script>
</body>
</html>
"##
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn escapes_closing_script_tags_in_embedded_json() {
        let s = safe_json_for_script(&serde_json::json!({"err": "</script><img onerror=alert(1)>"}));
        assert!(!s.contains("</script>"));
        assert!(s.contains(r"\u003c/script\u003e"));
    }
}
