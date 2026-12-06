use crate::telemetry::is_valid_conversation_id;
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

pub fn user_home_dir() -> PathBuf {
    #[cfg(windows)]
    {
        env::var_os("USERPROFILE")
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
            .or_else(|| {
                env::var_os("HOME")
                    .filter(|v| !v.is_empty())
                    .map(PathBuf::from)
            })
            .unwrap_or_else(|| PathBuf::from("."))
    }
    #[cfg(not(windows))]
    {
        env::var_os("HOME")
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("."))
    }
}

/// Primary Antigravity Desktop app data directory (`$ANTIGRAVITY_APP_DATA_DIR` or `~/.gemini/antigravity`).
pub fn resolve_antigravity_data_dir() -> PathBuf {
    if let Some(custom) = env::var_os("ANTIGRAVITY_APP_DATA_DIR").filter(|v| !v.is_empty()) {
        return PathBuf::from(custom);
    }
    user_home_dir().join(".gemini").join("antigravity")
}

/// Returns `(source_label, data_dir)` pairs for both Antigravity Desktop and Antigravity CLI.
pub fn resolve_usage_data_dirs(primary_dir: &Path) -> Vec<(&'static str, PathBuf)> {
    let mut dirs = Vec::with_capacity(2);
    dirs.push(("desktop", primary_dir.to_path_buf()));

    let cli_dir = env::var_os("ANTIGRAVITY_CLI_DATA_DIR")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .or_else(|| {
            primary_dir
                .file_name()
                .and_then(|n| n.to_str())
                .filter(|n| n.eq_ignore_ascii_case("antigravity"))
                .and_then(|_| primary_dir.parent())
                .map(|p| p.join("antigravity-cli"))
        });

    if let Some(cli) = cli_dir {
        if cli != primary_dir {
            dirs.push(("cli", cli));
        }
    }
    dirs
}

#[derive(Debug, Clone)]
pub struct ConversationEntry {
    pub id: String,
    pub source: &'static str,
    pub data_dir: PathBuf,
    pub db_path: PathBuf,
    pub modified_ms: u64,
    pub size_bytes: u64,
}

fn file_mtime_ms(path: &Path) -> u64 {
    fs::metadata(path)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn nonempty_file_mtime_ms(path: &Path) -> u64 {
    let Ok(meta) = fs::metadata(path) else {
        return 0;
    };
    if meta.len() == 0 {
        return 0;
    }
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Lists all valid conversation SQLite DBs across Desktop & CLI dirs, newest first.
pub fn list_conversations(primary_dir: &Path) -> Vec<ConversationEntry> {
    let mut entries = Vec::new();
    for (source, dir) in resolve_usage_data_dirs(primary_dir) {
        let conv_dir = dir.join("conversations");
        let Ok(read_dir) = fs::read_dir(&conv_dir) else {
            continue;
        };
        for item in read_dir.flatten() {
            let path = item.path();
            if path.extension().and_then(|e| e.to_str()) != Some("db") {
                continue;
            }
            let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
                continue;
            };
            if !is_valid_conversation_id(stem) {
                continue;
            }
            let size_bytes = item.metadata().map(|m| m.len()).unwrap_or(0);
            let db_mtime = file_mtime_ms(&path);
            let mut wal = path.as_os_str().to_os_string();
            wal.push("-wal");
            let wal_mtime = nonempty_file_mtime_ms(Path::new(&wal));
            entries.push(ConversationEntry {
                id: stem.to_string(),
                source,
                data_dir: dir.clone(),
                db_path: path,
                modified_ms: db_mtime.max(wal_mtime),
                size_bytes,
            });
        }
    }
    entries.sort_by(|a, b| {
        b.modified_ms
            .cmp(&a.modified_ms)
            .then_with(|| a.id.cmp(&b.id))
    });
    entries
}

/// Resolves a conversation by exact ID, unique prefix, or latest modified when `query` is `None`.
pub fn resolve_conversation(
    primary_dir: &Path,
    query: Option<&str>,
) -> Result<ConversationEntry, String> {
    let all = list_conversations(primary_dir);
    if all.is_empty() {
        return Err(format!(
            "Không tìm thấy file hội thoại (*.db) nào trong {}",
            primary_dir.join("conversations").display()
        ));
    }
    let Some(q) = query.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(all.into_iter().next().unwrap());
    };

    if let Some(exact) = all.iter().find(|e| e.id == q) {
        return Ok(exact.clone());
    }
    let q_lower = q.to_ascii_lowercase();
    let matches: Vec<&ConversationEntry> = all
        .iter()
        .filter(|e| e.id.to_ascii_lowercase().starts_with(&q_lower))
        .collect();

    match matches.len() {
        0 => Err(format!(
            "Không tìm thấy hội thoại khớp với '{q}'. Chạy `agy-stats list` để xem danh sách."
        )),
        1 => Ok(matches[0].clone()),
        _ => {
            let preview = matches
                .iter()
                .take(5)
                .map(|m| m.id.as_str())
                .collect::<Vec<_>>()
                .join(", ");
            Err(format!(
                "Prefix '{q}' khớp với {} hội thoại ({preview}...). Hãy nhập thêm ký tự.",
                matches.len()
            ))
        }
    }
}
