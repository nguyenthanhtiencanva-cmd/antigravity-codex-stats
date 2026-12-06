use agy_stats::format::{
    build_session_report, detect_local_tz_offset_minutes, render_dashboard_text, render_list_text,
    render_session_text, summarize_conversations,
};
use agy_stats::html::render_dashboard_html;
use agy_stats::paths::{list_conversations, resolve_antigravity_data_dir, resolve_conversation};
use agy_stats::telemetry::DashboardCache;
use std::env;
use std::fs;
use std::path::PathBuf;
use std::process::{self, Command};

const VERSION: &str = env!("CARGO_PKG_VERSION");

fn print_help() {
    println!(
        "\
agy-stats {VERSION} — Thống kê token, cache & chi phí Antigravity (chỉ đọc, không CDP, không daemon)

Cách dùng:
  agy-stats session [<id-hoặc-prefix>] [tùy chọn]
      Xem thống kê chi tiết một hội thoại (context, TPS, TTFT, cache, cảnh báo rớt cache, chi phí).
      Bỏ trống <id> để lấy hội thoại mới nhất.

  agy-stats dashboard [tùy chọn]
      Tổng hợp nhiều ngày cho cả Antigravity Desktop & CLI.
      --days <n>       Số ngày gần nhất (mặc định: 7; 0 = tất cả)
      --html <path>    Xuất dashboard HTML tương tác (một file duy nhất, chạy offline)
      --open           Mở file HTML sau khi xuất (chỉ dùng cùng --html)

  agy-stats list [tùy chọn]
      Liệt kê các hội thoại gần nhất kèm số request, token, cache %, chi phí.
      --limit <n>      Số lượng hiển thị (mặc định: 15)

Tùy chọn chung:
  --json               Xuất JSON ra stdout
  --data-dir <path>    Thư mục dữ liệu Antigravity (mặc định: ~/.gemini/antigravity)
  --tz <phút>          Múi giờ tính theo phút lệch UTC (mặc định: tự nhận diện, VD +420 cho UTC+7)
  -h, --help           Hiển thị trợ giúp
  -V, --version        Hiển thị phiên bản"
    );
}

struct CommonOpts {
    json: bool,
    data_dir: PathBuf,
    tz_offset_minutes: i32,
}

fn parse_next_arg(args: &[String], i: &mut usize, flag: &str) -> Result<String, String> {
    *i += 1;
    args.get(*i)
        .cloned()
        .ok_or_else(|| format!("Thiếu giá trị cho tùy chọn {flag}"))
}

fn parse_common(
    args: &[String],
    i: &mut usize,
    opts: &mut CommonOpts,
) -> Result<bool, String> {
    match args[*i].as_str() {
        "--json" => {
            opts.json = true;
            Ok(true)
        }
        "--data-dir" => {
            let val = parse_next_arg(args, i, "--data-dir")?;
            opts.data_dir = PathBuf::from(val);
            Ok(true)
        }
        "--tz" => {
            let val = parse_next_arg(args, i, "--tz")?;
            opts.tz_offset_minutes = val
                .parse::<i32>()
                .map_err(|_| format!("Giá trị --tz không hợp lệ: '{val}'"))?;
            Ok(true)
        }
        _ => Ok(false),
    }
}

fn run_session(args: &[String]) -> Result<(), String> {
    let mut opts = CommonOpts {
        json: false,
        data_dir: resolve_antigravity_data_dir(),
        tz_offset_minutes: detect_local_tz_offset_minutes(),
    };
    let mut query: Option<String> = None;
    let mut i = 0;
    while i < args.len() {
        if args[i] == "-h" || args[i] == "--help" {
            print_help();
            return Ok(());
        }
        if parse_common(args, &mut i, &mut opts)? {
            i += 1;
            continue;
        }
        if args[i].starts_with('-') {
            return Err(format!("Tùy chọn không hỗ trợ cho `session`: {}", args[i]));
        }
        if query.is_some() {
            return Err(format!("Thừa tham số: {}", args[i]));
        }
        query = Some(args[i].clone());
        i += 1;
    }

    let entry = resolve_conversation(&opts.data_dir, query.as_deref())?;
    let report = build_session_report(&entry);

    if opts.json {
        let json = serde_json::to_string_pretty(&report)
            .map_err(|e| format!("Lỗi serialize JSON: {e}"))?;
        println!("{json}");
    } else {
        print!("{}", render_session_text(&report, opts.tz_offset_minutes));
    }
    Ok(())
}

fn run_dashboard(args: &[String]) -> Result<(), String> {
    let mut opts = CommonOpts {
        json: false,
        data_dir: resolve_antigravity_data_dir(),
        tz_offset_minutes: detect_local_tz_offset_minutes(),
    };
    let mut days: u32 = 7;
    let mut html_out: Option<PathBuf> = None;
    let mut open_after = false;

    let mut i = 0;
    while i < args.len() {
        if args[i] == "-h" || args[i] == "--help" {
            print_help();
            return Ok(());
        }
        if parse_common(args, &mut i, &mut opts)? {
            i += 1;
            continue;
        }
        match args[i].as_str() {
            "--days" => {
                let val = parse_next_arg(args, &mut i, "--days")?;
                days = val
                    .parse::<u32>()
                    .map_err(|_| format!("Giá trị --days không hợp lệ: '{val}'"))?;
            }
            "--html" => {
                let val = parse_next_arg(args, &mut i, "--html")?;
                html_out = Some(PathBuf::from(val));
            }
            "--open" => {
                open_after = true;
            }
            other => {
                return Err(format!("Tùy chọn không hỗ trợ cho `dashboard`: {other}"));
            }
        }
        i += 1;
    }

    let mut cache = DashboardCache::default();
    let payload = cache.build_dashboard(&opts.data_dir, days, opts.tz_offset_minutes, true);

    if let Some(ref html_path) = html_out {
        if let Some(parent) = html_path.parent().filter(|p| !p.as_os_str().is_empty()) {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Không tạo được thư mục {}: {e}", parent.display()))?;
        }
        let html = render_dashboard_html(&payload, opts.tz_offset_minutes, &opts.data_dir);
        fs::write(html_path, html)
            .map_err(|e| format!("Không ghi được file HTML {}: {e}", html_path.display()))?;
        if !opts.json {
            println!("Đã xuất dashboard HTML: {}", html_path.display());
        }
        if open_after {
            #[cfg(target_os = "macos")]
            let _ = Command::new("open").arg(html_path).status();
            #[cfg(all(unix, not(target_os = "macos")))]
            let _ = Command::new("xdg-open").arg(html_path).status();
            #[cfg(windows)]
            let _ = Command::new("cmd")
                .args(["/C", "start", ""])
                .arg(html_path)
                .status();
        }
    }

    if opts.json {
        let json = serde_json::to_string_pretty(&payload)
            .map_err(|e| format!("Lỗi serialize JSON: {e}"))?;
        println!("{json}");
    } else if html_out.is_none() {
        print!("{}", render_dashboard_text(&payload, opts.tz_offset_minutes));
    }
    Ok(())
}

fn run_list(args: &[String]) -> Result<(), String> {
    let mut opts = CommonOpts {
        json: false,
        data_dir: resolve_antigravity_data_dir(),
        tz_offset_minutes: detect_local_tz_offset_minutes(),
    };
    let mut limit: usize = 15;

    let mut i = 0;
    while i < args.len() {
        if args[i] == "-h" || args[i] == "--help" {
            print_help();
            return Ok(());
        }
        if parse_common(args, &mut i, &mut opts)? {
            i += 1;
            continue;
        }
        match args[i].as_str() {
            "--limit" => {
                let val = parse_next_arg(args, &mut i, "--limit")?;
                limit = val
                    .parse::<usize>()
                    .map_err(|_| format!("Giá trị --limit không hợp lệ: '{val}'"))?;
            }
            other => {
                return Err(format!("Tùy chọn không hỗ trợ cho `list`: {other}"));
            }
        }
        i += 1;
    }

    let entries = list_conversations(&opts.data_dir);
    let total_found = entries.len();
    let items = summarize_conversations(&entries, limit);

    if opts.json {
        let json = serde_json::to_string_pretty(&items)
            .map_err(|e| format!("Lỗi serialize JSON: {e}"))?;
        println!("{json}");
    } else {
        print!(
            "{}",
            render_list_text(&items, total_found, opts.tz_offset_minutes)
        );
    }
    Ok(())
}

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    if args.is_empty() || args[0] == "-h" || args[0] == "--help" {
        print_help();
        return;
    }
    if args[0] == "-V" || args[0] == "--version" {
        println!("agy-stats {VERSION}");
        return;
    }

    let result = match args[0].as_str() {
        "session" => run_session(&args[1..]),
        "dashboard" => run_dashboard(&args[1..]),
        "list" => run_list(&args[1..]),
        other => Err(format!(
            "Lệnh không hợp lệ: '{other}'. Dùng `session`, `dashboard`, `list`, hoặc `--help`."
        )),
    };

    if let Err(err) = result {
        eprintln!("[Lỗi] {err}");
        process::exit(1);
    }
}
