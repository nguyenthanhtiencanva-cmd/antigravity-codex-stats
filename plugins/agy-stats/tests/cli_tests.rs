use rusqlite::Connection;
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

fn pb_varint(field: u32, val: u64) -> Vec<u8> {
    let mut out = Vec::new();
    let mut k = ((field as u64) << 3) | 0;
    loop {
        let b = (k & 0x7F) as u8;
        k >>= 7;
        if k == 0 {
            out.push(b);
            break;
        } else {
            out.push(b | 0x80);
        }
    }
    let mut v = val;
    loop {
        let b = (v & 0x7F) as u8;
        v >>= 7;
        if v == 0 {
            out.push(b);
            break;
        } else {
            out.push(b | 0x80);
        }
    }
    out
}

fn pb_bytes(field: u32, data: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    let mut k = ((field as u64) << 3) | 2;
    loop {
        let b = (k & 0x7F) as u8;
        k >>= 7;
        if k == 0 {
            out.push(b);
            break;
        } else {
            out.push(b | 0x80);
        }
    }
    let mut len = data.len() as u64;
    loop {
        let b = (len & 0x7F) as u8;
        len >>= 7;
        if len == 0 {
            out.push(b);
            break;
        } else {
            out.push(b | 0x80);
        }
    }
    out.extend_from_slice(data);
    out
}

fn pb_ts(field: u32, secs: u64, nanos: u64) -> Vec<u8> {
    let mut inner = pb_varint(1, secs);
    inner.extend_from_slice(&pb_varint(2, nanos));
    pb_bytes(field, &inner)
}

fn create_fixture_dir() -> PathBuf {
    let uniq = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let root = std::env::temp_dir().join(format!("agy_stats_cli_test_{uniq}"));
    let conv_dir = root.join("conversations");
    fs::create_dir_all(&conv_dir).unwrap();
    let db_path = conv_dir.join("abcdef12-3456-7890-abcd-ef1234567890.db");

    let now_secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs();

    let conn = Connection::open(&db_path).unwrap();
    conn.execute_batch(
        "CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB);
         CREATE TABLE steps (idx INTEGER PRIMARY KEY, step_type INTEGER, status INTEGER, metadata BLOB, step_payload BLOB);",
    )
    .unwrap();

    let meta0 = pb_ts(1, now_secs - 40, 0);
    let meta1 = pb_ts(1, now_secs - 10, 0);
    conn.execute(
        "INSERT INTO steps (idx, step_type, status, metadata) VALUES (0, 1, 3, ?1), (1, 2, 3, ?2)",
        rusqlite::params![meta0, meta1],
    )
    .unwrap();

    // Gen 0: good cache hit (input=1000, cache=9000, output=150)
    let mut usage0 = pb_varint(2, 1000);
    usage0.extend_from_slice(&pb_varint(5, 9000));
    usage0.extend_from_slice(&pb_varint(3, 150));
    let mut ctx0 = pb_varint(1, 10_000);
    ctx0.extend_from_slice(&pb_varint(4, 1_000_000));
    let start0 = pb_bytes(10, &ctx0);
    let mut chat0 = pb_bytes(21, b"Gemini 4 Neon (Medium)");
    chat0.extend_from_slice(&pb_bytes(4, &usage0));
    chat0.extend_from_slice(&pb_bytes(9, &start0));
    chat0.extend_from_slice(&pb_ts(11, 1, 0));
    chat0.extend_from_slice(&pb_ts(12, 2, 0));
    let mut gen0 = pb_bytes(1, &chat0);
    gen0.extend_from_slice(&pb_varint(2, 0));

    // Gen 1: cache cleared (input=10000, cache=0, output=100)
    let mut usage1 = pb_varint(2, 10_000);
    usage1.extend_from_slice(&pb_varint(5, 0));
    usage1.extend_from_slice(&pb_varint(3, 100));
    let mut chat1 = pb_bytes(21, b"Gemini 4 Neon (Medium)");
    chat1.extend_from_slice(&pb_bytes(4, &usage1));
    chat1.extend_from_slice(&pb_ts(11, 1, 0));
    chat1.extend_from_slice(&pb_ts(12, 1, 0));
    let mut gen1 = pb_bytes(1, &chat1);
    gen1.extend_from_slice(&pb_varint(2, 1));

    conn.execute(
        "INSERT INTO gen_metadata (idx, data) VALUES (0, ?1), (1, ?2)",
        rusqlite::params![gen0, gen1],
    )
    .unwrap();

    root
}

#[test]
fn cli_end_to_end_session_list_and_dashboard_html() {
    let fixture = create_fixture_dir();
    let bin = env!("CARGO_BIN_EXE_agy-stats");
    let html_path = fixture.join("out.html");

    // 1. list --json
    let list_out = Command::new(bin)
        .args(["list", "--data-dir"])
        .arg(&fixture)
        .args(["--json"])
        .output()
        .expect("run list");
    assert!(list_out.status.success(), "{:?}", list_out);
    let list_json: serde_json::Value = serde_json::from_slice(&list_out.stdout).unwrap();
    assert_eq!(list_json.as_array().unwrap().len(), 1);
    assert_eq!(list_json[0]["anomalyCount"], 1);

    // 2. session with unique prefix + --json
    let sess_out = Command::new(bin)
        .args(["session", "abcdef12", "--data-dir"])
        .arg(&fixture)
        .args(["--json"])
        .output()
        .expect("run session");
    assert!(sess_out.status.success(), "{:?}", sess_out);
    let sess_json: serde_json::Value = serde_json::from_slice(&sess_out.stdout).unwrap();
    assert_eq!(sess_json["anomalyCount"], 1);
    assert_eq!(sess_json["telemetry"]["speed"]["requestCount"], 2);

    // 3. session default (latest) text output
    let sess_txt = Command::new(bin)
        .args(["session", "--data-dir"])
        .arg(&fixture)
        .args(["--tz", "420"])
        .output()
        .expect("run session text");
    assert!(sess_txt.status.success());
    let stdout = String::from_utf8_lossy(&sess_txt.stdout);
    assert!(stdout.contains("abcdef12-3456-7890-abcd-ef1234567890"));
    assert!(stdout.contains("CLEARED"));

    // 4. dashboard --days 7 --html
    let dash_out = Command::new(bin)
        .args(["dashboard", "--days", "7", "--data-dir"])
        .arg(&fixture)
        .args(["--tz", "420", "--html"])
        .arg(&html_path)
        .output()
        .expect("run dashboard html");
    assert!(dash_out.status.success(), "{:?}", dash_out);
    let html = fs::read_to_string(&html_path).unwrap();
    assert!(html.contains("<!DOCTYPE html>"));
    assert!(html.contains("Antigravity Stats"));
    assert!(html.contains("Gemini 4 Neon (Medium)"));

    let _ = fs::remove_dir_all(&fixture);
}
