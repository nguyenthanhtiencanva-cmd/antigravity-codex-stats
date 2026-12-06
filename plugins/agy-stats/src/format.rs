use crate::paths::ConversationEntry;
use crate::telemetry::{
    annotate_cache_anomalies, build_request_events, build_session_telemetry, read_conversation_db,
    DashboardPayload, RequestEvent, SessionTelemetry,
};
use serde::Serialize;
use std::collections::HashMap;
use std::fmt::Write as _;
use std::process::Command;

const DAY_MS: i64 = 86_400_000;

/// Detects local timezone offset in minutes east of UTC (e.g. UTC+7 -> +420).
/// Falls back to 0 (UTC) if detection fails.
pub fn detect_local_tz_offset_minutes() -> i32 {
    let Ok(out) = Command::new("date").arg("+%z").output() else {
        return 0;
    };
    if !out.status.success() {
        return 0;
    }
    let s = String::from_utf8_lossy(&out.stdout);
    parse_tz_z_str(s.trim()).unwrap_or(0)
}

pub fn parse_tz_z_str(s: &str) -> Option<i32> {
    if s.len() != 5 {
        return None;
    }
    let sign = match &s[0..1] {
        "+" => 1,
        "-" => -1,
        _ => return None,
    };
    let hours: i32 = s[1..3].parse().ok()?;
    let mins: i32 = s[3..5].parse().ok()?;
    if hours > 14 || mins >= 60 {
        return None;
    }
    Some(sign * (hours * 60 + mins))
}

pub fn format_tz_label(tz_offset_minutes: i32) -> String {
    let sign = if tz_offset_minutes >= 0 { '+' } else { '-' };
    let abs = tz_offset_minutes.abs();
    let h = abs / 60;
    let m = abs % 60;
    if m == 0 {
        format!("UTC{sign}{h:02}")
    } else {
        format!("UTC{sign}{h:02}:{m:02}")
    }
}

fn civil_from_days(days: i64) -> (i32, u32, u32) {
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let mut y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    if m <= 2 {
        y += 1;
    }
    (y as i32, m as u32, d as u32)
}

pub fn format_timestamp_ms(ts_ms: i64, tz_offset_minutes: i32) -> String {
    let local_ms = ts_ms + (tz_offset_minutes as i64) * 60_000;
    let days = local_ms.div_euclid(DAY_MS);
    let rem_ms = local_ms.rem_euclid(DAY_MS) as u64;
    let total_secs = rem_ms / 1000;
    let hour = total_secs / 3600;
    let min = (total_secs % 3600) / 60;
    let sec = total_secs % 60;
    let (y, m, d) = civil_from_days(days);
    format!("{y:04}-{m:02}-{d:02} {hour:02}:{min:02}:{sec:02}")
}

pub fn format_tokens(n: u64) -> String {
    if n >= 1_000_000_000 {
        format!("{:.2}B", n as f64 / 1_000_000_000.0)
    } else if n >= 1_000_000 {
        format!("{:.2}M", n as f64 / 1_000_000.0)
    } else if n >= 1_000 {
        format!("{:.1}k", n as f64 / 1_000.0)
    } else {
        n.to_string()
    }
}

pub fn format_cost(usd: Option<f64>) -> String {
    match usd {
        None => "--".to_string(),
        Some(v) if v < 0.0005 => "$0.00".to_string(),
        Some(v) if v < 0.1 => format!("${v:.3}"),
        Some(v) => format!("${v:.2}"),
    }
}

pub fn format_duration_ms(ms: Option<f64>) -> String {
    let Some(v) = ms else {
        return "--".to_string();
    };
    if v < 0.0 || !v.is_finite() {
        return "--".to_string();
    }
    if v < 1000.0 {
        format!("{}ms", v.round() as u64)
    } else if v < 60_000.0 {
        format!("{:.1}s", v / 1000.0)
    } else {
        let total_s = (v / 1000.0).round() as u64;
        format!("{}m {}s", total_s / 60, total_s % 60)
    }
}

pub fn format_pct(v: Option<f64>) -> String {
    match v {
        Some(p) => format!("{p:.1}%"),
        None => "--".to_string(),
    }
}

pub fn format_tps(v: Option<f64>) -> String {
    match v {
        Some(t) => format!("{t:.1} tok/s"),
        None => "--".to_string(),
    }
}

pub fn format_bytes(bytes: u64) -> String {
    if bytes >= 1024 * 1024 * 1024 {
        format!("{:.1} GB", bytes as f64 / (1024.0 * 1024.0 * 1024.0))
    } else if bytes >= 1024 * 1024 {
        format!("{:.1} MB", bytes as f64 / (1024.0 * 1024.0))
    } else if bytes >= 1024 {
        format!("{:.1} KB", bytes as f64 / 1024.0)
    } else {
        format!("{bytes} B")
    }
}

fn truncate_str(s: &str, max_chars: usize) -> String {
    let count = s.chars().count();
    if count <= max_chars {
        s.to_string()
    } else if max_chars <= 1 {
        "…".to_string()
    } else {
        let mut out: String = s.chars().take(max_chars - 1).collect();
        out.push('…');
        out
    }
}

fn pad_right(s: &str, width: usize) -> String {
    let len = s.chars().count();
    if len >= width {
        s.to_string()
    } else {
        format!("{s}{}", " ".repeat(width - len))
    }
}

fn pad_left(s: &str, width: usize) -> String {
    let len = s.chars().count();
    if len >= width {
        s.to_string()
    } else {
        format!("{}{s}", " ".repeat(width - len))
    }
}

fn render_table(headers: &[&str], rows: &[Vec<String>], right_align: &[bool]) -> String {
    let cols = headers.len();
    let mut widths: Vec<usize> = headers.iter().map(|h| h.chars().count()).collect();
    for row in rows {
        for (i, cell) in row.iter().enumerate().take(cols) {
            widths[i] = widths[i].max(cell.chars().count());
        }
    }

    let mut out = String::new();
    for (i, h) in headers.iter().enumerate() {
        if i > 0 {
            out.push_str("  ");
        }
        let cell = if right_align.get(i).copied().unwrap_or(false) {
            pad_left(h, widths[i])
        } else {
            pad_right(h, widths[i])
        };
        out.push_str(&cell);
    }
    out.push('\n');

    for (i, &w) in widths.iter().enumerate() {
        if i > 0 {
            out.push_str("  ");
        }
        out.push_str(&"-".repeat(w));
    }
    out.push('\n');

    for row in rows {
        for i in 0..cols {
            if i > 0 {
                out.push_str("  ");
            }
            let val = row.get(i).map(String::as_str).unwrap_or("");
            let cell = if right_align.get(i).copied().unwrap_or(false) {
                pad_left(val, widths[i])
            } else {
                pad_right(val, widths[i])
            };
            out.push_str(&cell);
        }
        out.push('\n');
    }
    out
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionReport {
    pub conversation_id: String,
    pub source: &'static str,
    pub db_path: String,
    pub modified_ms: u64,
    pub size_bytes: u64,
    pub telemetry: SessionTelemetry,
    pub anomaly_count: usize,
    pub error_count: usize,
    pub anomalies: Vec<RequestEvent>,
    pub errors: Vec<RequestEvent>,
    pub requests: Vec<RequestEvent>,
}

pub fn build_session_report(entry: &ConversationEntry) -> SessionReport {
    let telemetry = build_session_telemetry(&entry.data_dir, &entry.id);
    let mut requests = match read_conversation_db(&entry.db_path) {
        Some(db) => build_request_events(&db, &entry.id, entry.source),
        None => Vec::new(),
    };
    annotate_cache_anomalies(&mut requests);
    requests.sort_by_key(|r| r.timestamp_ms.unwrap_or(0));

    let anomalies: Vec<RequestEvent> = requests
        .iter()
        .filter(|r| r.cache_anomaly.is_some())
        .cloned()
        .collect();
    let errors: Vec<RequestEvent> = requests
        .iter()
        .filter(|r| r.status == "error" || !r.retry_errors.is_empty())
        .cloned()
        .collect();

    SessionReport {
        conversation_id: entry.id.clone(),
        source: entry.source,
        db_path: entry.db_path.display().to_string(),
        modified_ms: entry.modified_ms,
        size_bytes: entry.size_bytes,
        telemetry,
        anomaly_count: anomalies.len(),
        error_count: errors.len(),
        anomalies,
        errors,
        requests,
    }
}

pub fn render_session_text(report: &SessionReport, tz_offset_minutes: i32) -> String {
    let mut out = String::new();
    let tz_label = format_tz_label(tz_offset_minutes);
    let _ = writeln!(out, "=== Antigravity Session: {} ===", report.conversation_id);
    let _ = writeln!(
        out,
        "Nguồn: {} | Cập nhật: {} ({}) | DB: {}",
        report.source,
        format_timestamp_ms(report.modified_ms as i64, tz_offset_minutes),
        tz_label,
        format_bytes(report.size_bytes)
    );
    out.push('\n');

    let sp = &report.telemetry.speed;
    let total_tokens = sp.total_input_tokens + sp.output_tokens;
    let _ = writeln!(out, "[Tóm tắt tốc độ & token]");
    let _ = writeln!(
        out,
        "  Requests        : {} (Rớt cache: {}, Lỗi/retry: {})",
        sp.request_count, report.anomaly_count, report.error_count
    );
    let _ = writeln!(
        out,
        "  Tổng tokens     : {} (Input mới: {}, Cache read: {}, Output: {}, Thinking: {})",
        format_tokens(total_tokens),
        format_tokens(sp.new_input_tokens),
        format_tokens(sp.cache_read_tokens),
        format_tokens(sp.output_tokens),
        format_tokens(sp.thinking_tokens)
    );
    let _ = writeln!(
        out,
        "  Cache hit       : {}",
        format_pct(sp.cache_hit_percent)
    );
    let _ = writeln!(
        out,
        "  Tốc độ (TPS)    : TB {} | Gần nhất {}",
        format_tps(sp.avg_tps),
        format_tps(sp.latest_tps)
    );
    let _ = writeln!(
        out,
        "  TTFT            : TB {} | Gần nhất {}",
        format_duration_ms(sp.avg_ttft_ms),
        format_duration_ms(sp.latest_ttft_ms)
    );
    let _ = writeln!(
        out,
        "  Chi phí ước tính: {} (ước lượng theo bảng giá tham chiếu)",
        format_cost(sp.estimated_cost_usd)
    );

    if let Some(ctx) = &report.telemetry.context {
        out.push('\n');
        let _ = writeln!(out, "[Context hiện tại]");
        let max_str = ctx
            .max_tokens
            .map(format_tokens)
            .unwrap_or_else(|| "?".to_string());
        let _ = writeln!(
            out,
            "  Đã dùng         : {} / {} ({}) | Compactions: {}",
            format_tokens(ctx.used_tokens),
            max_str,
            format_pct(ctx.used_percent),
            ctx.compactions
        );
        if !ctx.categories.is_empty() {
            let rows: Vec<Vec<String>> = ctx
                .categories
                .iter()
                .map(|c| {
                    vec![
                        c.label.clone(),
                        format_tokens(c.tokens),
                        format_pct(c.percent),
                    ]
                })
                .collect();
            out.push_str(&render_table(
                &["Thành phần", "Tokens", "Tỷ lệ"],
                &rows,
                &[false, true, true],
            ));
        }
        if !ctx.orchestrator_models.is_empty() {
            let _ = writeln!(out, "  Models trong phiên:");
            for m in &ctx.orchestrator_models {
                let marker = if m.is_current { "*" } else { " " };
                let role = if m.role.is_empty() {
                    String::new()
                } else {
                    format!("[{}] ", m.role)
                };
                let _ = writeln!(
                    out,
                    "   {marker} {role}{}: {} / {} ({}) · compactions: {}",
                    m.full_name,
                    format_tokens(m.used_tokens),
                    m.max_tokens
                        .map(format_tokens)
                        .unwrap_or_else(|| "?".to_string()),
                    format_pct(m.used_percent),
                    m.compactions
                );
            }
        }
    }

    if !report.anomalies.is_empty() {
        out.push('\n');
        let _ = writeln!(
            out,
            "[Cảnh báo rớt Cache bất thường ({})]",
            report.anomalies.len()
        );
        let rows: Vec<Vec<String>> = report
            .anomalies
            .iter()
            .map(|r| {
                let anom = r.cache_anomaly.as_ref().unwrap();
                let ts = r
                    .timestamp_ms
                    .map(|t| format_timestamp_ms(t, tz_offset_minutes))
                    .unwrap_or_else(|| "--".to_string());
                vec![
                    ts,
                    truncate_str(&r.short_model, 18),
                    anom.kind.to_ascii_uppercase(),
                    format!("{:.1}s", anom.gap_ms as f64 / 1000.0),
                    format!("{:.1}% -> {:.1}%", anom.prev_hit, anom.cur_hit),
                    format!(
                        "{} -> {}",
                        format_tokens(anom.prev_cache),
                        format_tokens(anom.cur_cache)
                    ),
                ]
            })
            .collect();
        out.push_str(&render_table(
            &["Thời gian", "Model", "Loại", "Gap", "Hit %", "Cache tokens"],
            &rows,
            &[false, false, false, true, true, true],
        ));
    }

    if !report.errors.is_empty() {
        out.push('\n');
        let _ = writeln!(out, "[Lỗi / Retry ({})]", report.errors.len());
        for r in report.errors.iter().take(10) {
            let ts = r
                .timestamp_ms
                .map(|t| format_timestamp_ms(t, tz_offset_minutes))
                .unwrap_or_else(|| "--".to_string());
            let mut msgs = Vec::new();
            if !r.error.is_empty() {
                msgs.push(r.error.as_str());
            }
            for re in &r.retry_errors {
                msgs.push(re.as_str());
            }
            let _ = writeln!(
                out,
                "  - {} | {} | retries={} | {}",
                ts,
                r.short_model,
                r.retries,
                truncate_str(&msgs.join(" ; "), 110)
            );
        }
        if report.errors.len() > 10 {
            let _ = writeln!(out, "  ... và {} lỗi khác (xem bằng --json)", report.errors.len() - 10);
        }
    }

    if !report.telemetry.turns.is_empty() {
        out.push('\n');
        let total_turns = report.telemetry.turns.len();
        let show_from = total_turns.saturating_sub(15);
        let _ = writeln!(
            out,
            "[Các lượt gần nhất ({}/{})]",
            total_turns - show_from,
            total_turns
        );
        let rows: Vec<Vec<String>> = report.telemetry.turns[show_from..]
            .iter()
            .map(|t| {
                vec![
                    format!("#{}", t.turn_number),
                    truncate_str(
                        if t.model.is_empty() { "--" } else { &t.model },
                        24,
                    ),
                    format_duration_ms(t.duration_ms),
                    format!(
                        "{} (R:{} E:{} C:{} S:{})",
                        t.tool_count, t.reads, t.edits, t.commands, t.searches
                    ),
                    format_tps(t.tps),
                    format_pct(t.cache_hit_percent),
                    format_cost(t.cost_usd),
                ]
            })
            .collect();
        out.push_str(&render_table(
            &["Lượt", "Model", "Thời lượng", "Tools", "TPS", "Cache %", "Chi phí"],
            &rows,
            &[true, false, true, false, true, true, true],
        ));
    }

    out
}

pub fn render_dashboard_text(payload: &DashboardPayload, tz_offset_minutes: i32) -> String {
    let mut out = String::new();
    let range_label = if payload.range_days == 0 {
        "Tất cả thời gian".to_string()
    } else {
        format!("{} ngày gần nhất", payload.range_days)
    };
    let tz_label = format_tz_label(tz_offset_minutes);
    let _ = writeln!(out, "=== Antigravity Usage Dashboard ({range_label}) ===");
    let _ = writeln!(
        out,
        "Tạo lúc: {} ({})",
        format_timestamp_ms(payload.updated_at_ms as i64, tz_offset_minutes),
        tz_label
    );
    out.push('\n');

    let s = &payload.summary;
    let _ = writeln!(out, "[Tổng quan]");
    let _ = writeln!(
        out,
        "  Requests        : {} (Desktop: {}, CLI: {})",
        s.total_requests, s.desktop_requests, s.cli_requests
    );
    let _ = writeln!(
        out,
        "  Tổng tokens     : {} (Input mới: {}, Cache read: {}, Output: {}, Thinking: {})",
        format_tokens(s.total_tokens),
        format_tokens(s.input_tokens),
        format_tokens(s.cache_read_tokens),
        format_tokens(s.output_tokens),
        format_tokens(s.thinking_tokens)
    );
    let _ = writeln!(
        out,
        "  Cache hit TB    : {}",
        format_pct(s.cache_hit_percent)
    );
    let _ = writeln!(
        out,
        "  Tốc độ TB / TTFT: {} | TTFT {}",
        format_tps(s.avg_tps),
        format_duration_ms(s.avg_ttft_ms)
    );
    let _ = writeln!(
        out,
        "  Chi phí ước tính: {} (ước lượng, không phải hóa đơn chính thức)",
        format_cost(s.total_cost_usd)
    );
    let _ = writeln!(
        out,
        "  Cảnh báo        : Rớt cache {} | Lỗi/retry {}",
        s.anomaly_count, s.error_count
    );

    if !payload.models.is_empty() {
        out.push('\n');
        let _ = writeln!(out, "[Phân bổ theo Model]");
        let rows: Vec<Vec<String>> = payload
            .models
            .iter()
            .map(|m| {
                vec![
                    truncate_str(&m.model, 32),
                    format!("{:.1}%", m.share_percent),
                    m.requests.to_string(),
                    format_tokens(m.input_tokens),
                    format_tokens(m.cache_read_tokens),
                    format_tokens(m.output_tokens),
                    format_pct(m.cache_hit_percent),
                    format_tps(m.avg_tps),
                    format_cost(m.cost_usd),
                ]
            })
            .collect();
        out.push_str(&render_table(
            &[
                "Model", "Tỷ lệ", "Reqs", "In mới", "Cache", "Output", "Cache %", "Avg TPS",
                "Chi phí",
            ],
            &rows,
            &[false, true, true, true, true, true, true, true, true],
        ));
    }

    // Active days (last 10 non-zero days from heatmap)
    let active_days: Vec<_> = payload
        .heatmap
        .iter()
        .filter(|d| d.requests > 0)
        .rev()
        .take(10)
        .collect();
    if !active_days.is_empty() {
        out.push('\n');
        let _ = writeln!(out, "[Hoạt động gần nhất (tối đa 10 ngày có dữ liệu)]");
        let rows: Vec<Vec<String>> = active_days
            .into_iter()
            .map(|d| {
                let bar = "#".repeat((d.level as usize).max(1) * 2);
                vec![
                    d.date.clone(),
                    d.requests.to_string(),
                    format_tokens(d.tokens),
                    format_cost(if d.cost_usd > 0.0 {
                        Some(d.cost_usd)
                    } else {
                        None
                    }),
                    bar,
                ]
            })
            .collect();
        out.push_str(&render_table(
            &["Ngày", "Reqs", "Tokens", "Chi phí", "Mức"],
            &rows,
            &[false, true, true, true, false],
        ));
    }

    // Cache anomalies preview
    let anomalies: Vec<_> = payload
        .requests
        .iter()
        .filter(|r| r.cache_anomaly.is_some())
        .take(10)
        .collect();
    if !anomalies.is_empty() {
        out.push('\n');
        let _ = writeln!(
            out,
            "[Rớt Cache gần nhất ({} trong {} req mới nhất / {} tổng trong khoảng)]",
            anomalies.len(),
            payload.requests.len(),
            s.anomaly_count
        );
        let rows: Vec<Vec<String>> = anomalies
            .into_iter()
            .map(|r| {
                let anom = r.cache_anomaly.as_ref().unwrap();
                let ts = r
                    .timestamp_ms
                    .map(|t| format_timestamp_ms(t, tz_offset_minutes))
                    .unwrap_or_else(|| "--".to_string());
                vec![
                    ts,
                    truncate_str(&r.conversation_id, 10),
                    truncate_str(&r.short_model, 14),
                    anom.kind.to_ascii_uppercase(),
                    format!("{:.1}% -> {:.1}%", anom.prev_hit, anom.cur_hit),
                    format!("{} -> {}", format_tokens(anom.prev_cache), format_tokens(anom.cur_cache)),
                ]
            })
            .collect();
        out.push_str(&render_table(
            &["Thời gian", "Session", "Model", "Loại", "Hit %", "Cache tokens"],
            &rows,
            &[false, false, false, false, true, true],
        ));
    }

    out
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConversationListItem {
    pub id: String,
    pub source: &'static str,
    pub modified_ms: u64,
    pub size_bytes: u64,
    pub requests: usize,
    pub total_tokens: u64,
    pub cache_hit_percent: Option<f64>,
    pub estimated_cost_usd: Option<f64>,
    pub anomaly_count: usize,
    pub error_count: usize,
    pub primary_model: String,
}

pub fn summarize_conversations(
    entries: &[ConversationEntry],
    limit: usize,
) -> Vec<ConversationListItem> {
    entries
        .iter()
        .take(limit)
        .map(|entry| {
            let mut events = match read_conversation_db(&entry.db_path) {
                Some(db) => build_request_events(&db, &entry.id, entry.source),
                None => Vec::new(),
            };
            annotate_cache_anomalies(&mut events);

            let mut in_tok = 0u64;
            let mut cache_tok = 0u64;
            let mut out_tok = 0u64;
            let mut cost = 0.0f64;
            let mut priced = 0usize;
            let mut anomalies = 0usize;
            let mut errors = 0usize;
            let mut model_counts: HashMap<String, usize> = HashMap::new();

            for ev in &events {
                in_tok += ev.input_tokens;
                cache_tok += ev.cache_read_tokens;
                out_tok += ev.output_tokens;
                if let Some(c) = ev.cost_usd {
                    cost += c;
                    priced += 1;
                }
                if ev.cache_anomaly.is_some() {
                    anomalies += 1;
                }
                if ev.status == "error" || !ev.retry_errors.is_empty() {
                    errors += 1;
                }
                if !ev.short_model.is_empty() {
                    *model_counts.entry(ev.short_model.clone()).or_insert(0) += 1;
                }
            }

            let primary_model = model_counts
                .into_iter()
                .max_by(|a, b| a.1.cmp(&b.1).then_with(|| b.0.cmp(&a.0)))
                .map(|(m, _)| m)
                .unwrap_or_else(|| "--".to_string());

            let total_in = in_tok + cache_tok;
            let cache_hit_percent = if total_in > 0 {
                Some(((cache_tok as f64 / total_in as f64) * 1000.0).round() / 10.0)
            } else {
                None
            };

            ConversationListItem {
                id: entry.id.clone(),
                source: entry.source,
                modified_ms: entry.modified_ms,
                size_bytes: entry.size_bytes,
                requests: events.len(),
                total_tokens: total_in + out_tok,
                cache_hit_percent,
                estimated_cost_usd: if priced > 0 { Some(cost) } else { None },
                anomaly_count: anomalies,
                error_count: errors,
                primary_model,
            }
        })
        .collect()
}

pub fn render_list_text(
    items: &[ConversationListItem],
    total_found: usize,
    tz_offset_minutes: i32,
) -> String {
    let mut out = String::new();
    let tz_label = format_tz_label(tz_offset_minutes);
    let _ = writeln!(
        out,
        "=== Danh sách hội thoại gần nhất ({}/{} hội thoại · {}) ===",
        items.len(),
        total_found,
        tz_label
    );
    out.push('\n');

    if items.is_empty() {
        out.push_str("Không có hội thoại nào.\n");
        return out;
    }

    let rows: Vec<Vec<String>> = items
        .iter()
        .map(|it| {
            vec![
                truncate_str(&it.id, 12),
                it.source.to_string(),
                format_timestamp_ms(it.modified_ms as i64, tz_offset_minutes),
                truncate_str(&it.primary_model, 16),
                it.requests.to_string(),
                format_tokens(it.total_tokens),
                format_pct(it.cache_hit_percent),
                format_cost(it.estimated_cost_usd),
                it.anomaly_count.to_string(),
                format_bytes(it.size_bytes),
            ]
        })
        .collect();

    out.push_str(&render_table(
        &[
            "ID (prefix)",
            "Nguồn",
            "Cập nhật",
            "Model chính",
            "Reqs",
            "Tokens",
            "Cache %",
            "Chi phí",
            "RớtC",
            "DB",
        ],
        &rows,
        &[
            false, false, false, false, true, true, true, true, true, true,
        ],
    ));
    let _ = writeln!(
        out,
        "\nMẹo: chạy `agy-stats session <prefix>` để xem chi tiết một hội thoại."
    );
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_tz_offset_strings() {
        assert_eq!(parse_tz_z_str("+0700"), Some(420));
        assert_eq!(parse_tz_z_str("-0530"), Some(-330));
        assert_eq!(parse_tz_z_str("+0000"), Some(0));
        assert_eq!(parse_tz_z_str("bad"), None);
    }

    #[test]
    fn formats_tokens_cost_and_timestamp() {
        assert_eq!(format_tokens(950), "950");
        assert_eq!(format_tokens(12_450), "12.4k");
        assert_eq!(format_tokens(2_340_000), "2.34M");
        assert_eq!(format_cost(None), "--");
        assert_eq!(format_cost(Some(0.045)), "$0.045");
        assert_eq!(format_cost(Some(1.234)), "$1.23");
        // 2026-12-06 00:00:00 UTC in UTC+7 => 2026-12-06 07:00:00
        let ts_ms = 1_796_515_200_000i64;
        assert_eq!(format_timestamp_ms(ts_ms, 0), "2026-12-06 00:00:00");
        assert_eq!(format_timestamp_ms(ts_ms, 420), "2026-12-06 07:00:00");
    }
}
