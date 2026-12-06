import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE,
} from '@modelcontextprotocol/ext-apps/server';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';

const execFileAsync = promisify(execFile);

const APP_URI = 'ui://agy-stats/dashboard.html';
const SERVER_VERSION = '0.2.0';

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
const defaultBinName = process.platform === 'win32' ? 'agy-stats.exe' : 'agy-stats';
const BIN_PATH = parseArg('--bin') || process.env.AGY_STATS_BIN || join(pluginRoot, 'bin', defaultBinName);
const HTML_PATH = parseArg('--html') || process.env.AGY_STATS_APP_HTML || join(pluginRoot, 'ui', 'app.html');
const DATA_DIR = parseArg('--data-dir') || process.env.ANTIGRAVITY_APP_DATA_DIR || '';

function localTzOffsetMinutes() {
  return -new Date().getTimezoneOffset();
}

async function runAgyStats(args) {
  const fullArgs = [...args, '--tz', String(localTzOffsetMinutes())];
  if (DATA_DIR) {
    fullArgs.push('--data-dir', DATA_DIR);
  }
  const { stdout } = await execFileAsync(BIN_PATH, fullArgs, {
    maxBuffer: 32 * 1024 * 1024,
    timeout: 30_000,
    windowsHide: true,
  });
  return JSON.parse(stdout);
}

function truncateText(str, maxLen = 350) {
  if (typeof str !== 'string') return '';
  return str.length > maxLen ? str.slice(0, maxLen) + '…' : str;
}

function compactRequest(req) {
  return {
    ...req,
    error: truncateText(req.error, 350),
    retryErrors: Array.isArray(req.retryErrors)
      ? req.retryErrors.slice(0, 5).map((e) => truncateText(e, 240))
      : [],
  };
}

function compactDashboard(dash, maxRequests = 160) {
  const rawReqs = Array.isArray(dash.requests) ? dash.requests : [];
  const selected = [];
  const seen = new Set();
  for (const r of rawReqs) {
    if (selected.length >= maxRequests) break;
    selected.push(compactRequest(r));
    seen.add(r.id);
  }
  if (rawReqs.length > maxRequests) {
    for (const r of rawReqs) {
      if (selected.length >= maxRequests + 40) break;
      if (!seen.has(r.id) && (r.cacheAnomaly || r.status === 'error' || (r.retryErrors && r.retryErrors.length))) {
        selected.push(compactRequest(r));
        seen.add(r.id);
      }
    }
  }
  return {
    ...dash,
    requests: selected,
    totalReturnedRequests: rawReqs.length,
  };
}

function compactSession(report) {
  const reqs = Array.isArray(report.requests) ? report.requests : [];
  const anomalies = Array.isArray(report.anomalies)
    ? report.anomalies.slice(-50).map(compactRequest)
    : [];
  const errors = Array.isArray(report.errors)
    ? report.errors.slice(-30).map(compactRequest)
    : [];
  const turns = Array.isArray(report.telemetry?.turns)
    ? report.telemetry.turns.slice(-60)
    : [];

  return {
    conversationId: report.conversationId,
    source: report.source,
    modifiedMs: report.modifiedMs,
    sizeBytes: report.sizeBytes,
    telemetry: {
      ...report.telemetry,
      totalTurnsCount: report.telemetry?.turns?.length ?? 0,
      turns,
    },
    anomalyCount: report.anomalyCount,
    errorCount: report.errorCount,
    anomalies,
    errors,
    totalRequestsCount: reqs.length,
    recentRequests: reqs.slice(-60).reverse().map(compactRequest),
  };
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

function summarizeDashboardText(dash, days, liveSess) {
  const s = dash.summary || {};
  const range = days === 0 ? 'all time' : `last ${days} days`;
  const lines = [
    `Antigravity Usage Stats (${range})`,
    `Requests: ${s.totalRequests ?? 0} (Desktop: ${s.desktopRequests ?? 0}, CLI: ${s.cliRequests ?? 0})`,
    `Tokens: ${fmtTokens(s.totalTokens)} (New in: ${fmtTokens(s.inputTokens)}, Cache read: ${fmtTokens(s.cacheReadTokens)}, Output: ${fmtTokens(s.outputTokens)}, Thinking: ${fmtTokens(s.thinkingTokens)})`,
    `Cache hit: ${s.cacheHitPercent != null ? s.cacheHitPercent + '%' : '--'} | Avg TPS: ${s.avgTps != null ? s.avgTps + ' tok/s' : '--'} | Avg TTFT: ${s.avgTtftMs != null ? Math.round(s.avgTtftMs) + 'ms' : '--'}`,
    `Estimated cost: ${fmtCost(s.totalCostUsd)} | Cache anomalies: ${s.anomalyCount ?? 0} | Errors/retries: ${s.errorCount ?? 0}`,
  ];
  if (liveSess?.telemetry?.context) {
    const c = liveSess.telemetry.context;
    lines.push(
      `Latest session (${liveSess.conversationId.slice(0, 8)}): context ${fmtTokens(c.usedTokens)}/${c.maxTokens ? fmtTokens(c.maxTokens) : '?'} (${c.usedPercent ?? '--'}%), cache ${liveSess.telemetry.speed?.cacheHitPercent ?? '--'}%`,
    );
  }
  return lines.join('\n');
}

const server = new McpServer({
  name: 'agy-stats',
  version: SERVER_VERSION,
});

registerAppResource(
  server,
  'Antigravity Usage Stats Dashboard',
  APP_URI,
  {
    description: 'Read-only interactive Antigravity Context Window, usage, cache, speed, and session telemetry dashboard.',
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

// 1. Main UI tool — exposed to model, app, side pane "+" menu, and left sidebar global view
registerAppTool(
  server,
  'open_usage_stats',
  {
    title: 'Usage Stats',
    description:
      'Open the read-only Antigravity Usage Stats dashboard (live Context Window breakdown, tokens, prompt cache hit rate, cache drop anomalies, TPS/TTFT, models, estimated cost, and session telemetry). All arguments are optional.',
    inputSchema: z.object({
      days: z.number().int().min(0).max(3650).optional().describe('Range in days (0 = all time, default: 7)'),
      view: z
        .enum(['live', 'overview', 'sessions', 'models', 'requests'])
        .optional()
        .describe('Initial tab to show (default: live)'),
      conversationId: z
        .string()
        .max(128)
        .optional()
        .describe('Optional conversation ID or prefix to inspect immediately'),
    }),
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'Usage Stats' },
          { type: 'global', title: 'Usage Stats' },
        ],
      },
    },
  },
  async (args = {}) => {
    const days = typeof args.days === 'number' && Number.isFinite(args.days) ? Math.max(0, Math.floor(args.days)) : 7;
    const view = args.view || 'live';
    const tzOffsetMinutes = localTzOffsetMinutes();

    const sessionArgs = args.conversationId ? ['session', args.conversationId, '--json'] : ['session', '--json'];
    const [rawDash, sessions, rawLive] = await Promise.all([
      runAgyStats(['dashboard', '--days', String(days), '--json']),
      runAgyStats(['list', '--limit', '30', '--json']),
      runAgyStats(sessionArgs).catch(() => null),
    ]);
    const dashboard = compactDashboard(rawDash, 160);
    const liveSession = rawLive ? compactSession(rawLive) : null;

    return {
      content: [
        {
          type: 'text',
          text: summarizeDashboardText(dashboard, days, liveSession),
        },
      ],
      structuredContent: {
        initialView: view,
        days,
        tzOffsetMinutes,
        dashboard,
        sessions: Array.isArray(sessions) ? sessions : [],
        liveSession,
      },
    };
  },
);

// 2. Fast app-only tool for 10s Auto-Refresh on the Live Context Window tab
registerAppTool(
  server,
  'get_live_session',
  {
    title: 'Fetch latest or selected session for Live Context Window',
    description: 'Fast read-only fetch of one conversation telemetry (defaults to most recently updated conversation).',
    inputSchema: z.object({
      conversationId: z.string().max(128).optional(),
    }),
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    _meta: { ui: { visibility: ['app'] } },
  },
  async (args = {}) => {
    const cliArgs = args.conversationId && args.conversationId.trim()
      ? ['session', args.conversationId.trim(), '--json']
      : ['session', '--json'];
    const [raw, sessions] = await Promise.all([
      runAgyStats(cliArgs),
      runAgyStats(['list', '--limit', '15', '--json']).catch(() => []),
    ]);
    const liveSession = compactSession(raw);
    return {
      content: [{ type: 'text', text: `Session ${liveSession.conversationId}` }],
      structuredContent: {
        tzOffsetMinutes: localTzOffsetMinutes(),
        liveSession,
        recentSessions: Array.isArray(sessions) ? sessions : [],
      },
    };
  },
);

// 3. App-only tool: refresh / change range days
registerAppTool(
  server,
  'get_dashboard',
  {
    title: 'Refresh dashboard data',
    description: 'Fetch read-only dashboard telemetry and recent sessions for a given day range.',
    inputSchema: z.object({
      days: z.number().int().min(0).max(3650).optional(),
      sessionLimit: z.number().int().min(1).max(150).optional(),
    }),
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    _meta: { ui: { visibility: ['app'] } },
  },
  async (args = {}) => {
    const days = typeof args.days === 'number' ? Math.max(0, Math.floor(args.days)) : 7;
    const sessionLimit = typeof args.sessionLimit === 'number' ? Math.min(150, Math.max(1, Math.floor(args.sessionLimit))) : 30;
    const [rawDash, sessions, rawLive] = await Promise.all([
      runAgyStats(['dashboard', '--days', String(days), '--json']),
      runAgyStats(['list', '--limit', String(sessionLimit), '--json']),
      runAgyStats(['session', '--json']).catch(() => null),
    ]);
    const dashboard = compactDashboard(rawDash, 200);
    const liveSession = rawLive ? compactSession(rawLive) : null;
    return {
      content: [{ type: 'text', text: summarizeDashboardText(dashboard, days, liveSession) }],
      structuredContent: {
        days,
        tzOffsetMinutes: localTzOffsetMinutes(),
        dashboard,
        sessions: Array.isArray(sessions) ? sessions : [],
        liveSession,
      },
    };
  },
);

// 4. App-only tool: inspect one session's detailed telemetry
registerAppTool(
  server,
  'get_session_detail',
  {
    title: 'Inspect session telemetry',
    description: 'Fetch detailed read-only context, speed, turns, cache anomalies, and errors for one conversation.',
    inputSchema: z.object({
      conversationId: z.string().max(128).optional(),
    }),
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    _meta: { ui: { visibility: ['app'] } },
  },
  async (args = {}) => {
    const cliArgs = ['session'];
    if (args.conversationId && args.conversationId.trim()) {
      cliArgs.push(args.conversationId.trim());
    }
    cliArgs.push('--json');
    const raw = await runAgyStats(cliArgs);
    const sessionDetail = compactSession(raw);
    return {
      content: [
        {
          type: 'text',
          text: `Session ${sessionDetail.conversationId}: ${sessionDetail.telemetry?.speed?.requestCount ?? 0} requests, ${sessionDetail.anomalyCount} cache anomalies.`,
        },
      ],
      structuredContent: {
        tzOffsetMinutes: localTzOffsetMinutes(),
        sessionDetail,
      },
    };
  },
);

// 5. App-only tool: list more conversations
registerAppTool(
  server,
  'list_sessions',
  {
    title: 'List recent sessions',
    description: 'List recent Antigravity Desktop and CLI conversations with summary metrics.',
    inputSchema: z.object({
      limit: z.number().int().min(1).max(200).optional(),
    }),
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    _meta: { ui: { visibility: ['app'] } },
  },
  async (args = {}) => {
    const limit = typeof args.limit === 'number' ? Math.min(200, Math.max(1, Math.floor(args.limit))) : 50;
    const sessions = await runAgyStats(['list', '--limit', String(limit), '--json']);
    return {
      content: [{ type: 'text', text: `Loaded ${Array.isArray(sessions) ? sessions.length : 0} sessions.` }],
      structuredContent: {
        tzOffsetMinutes: localTzOffsetMinutes(),
        sessions: Array.isArray(sessions) ? sessions : [],
      },
    };
  },
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('[agy-stats mcp] Fatal error:', err);
  process.exit(1);
});
