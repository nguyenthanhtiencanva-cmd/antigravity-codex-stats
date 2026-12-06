#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLUGINS_DEST="${HOME}/.gemini/config/plugins"

INSTALL_CODEX=1
INSTALL_STATS=1

for arg in "$@"; do
  case "$arg" in
    --codex-only) INSTALL_STATS=0 ;;
    --stats-only) INSTALL_CODEX=0 ;;
    -h|--help)
      echo "Cách dùng: ./install.sh [--codex-only | --stats-only]"
      exit 0
      ;;
    *)
      echo "[Lỗi] Tùy chọn không hợp lệ: $arg" >&2
      exit 1
      ;;
  esac
done

export PATH="${HOME}/.cargo/bin:/opt/homebrew/bin:/usr/local/bin:${PATH}"

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "[Lỗi] Cần cài đặt Node.js (v20+) và npm trước khi chạy install.sh." >&2
  exit 1
fi

NODE_BIN="$(command -v node)"
echo "==> Sử dụng Node.js: ${NODE_BIN} ($(node --version))"
mkdir -p "${PLUGINS_DEST}"

# 1. Build & Install agy-codex
if [[ "${INSTALL_CODEX}" -eq 1 ]]; then
  echo ""
  echo "==> [1/2] Đang cài đặt & đóng gói plugin Codex (agy-codex)..."
  cd "${REPO_ROOT}/plugins/agy-codex"
  npm install --no-audit --no-fund
  npm run build

  CODEX_VENDOR_BIN="$(find "${REPO_ROOT}/plugins/agy-codex/node_modules/@openai" -type f -path "*/vendor/*/bin/codex" 2>/dev/null | head -n 1 || true)"
  if [[ -z "${CODEX_VENDOR_BIN}" ]] && command -v codex >/dev/null 2>&1; then
    CODEX_VENDOR_BIN="$(command -v codex)"
  fi

  DEST_CODEX="${PLUGINS_DEST}/agy-codex"
  mkdir -p "${DEST_CODEX}/server" "${DEST_CODEX}/ui" "${DEST_CODEX}/assets"
  cp "${REPO_ROOT}/plugins/agy-codex/plugin.json" "${DEST_CODEX}/plugin.json"
  cp "${REPO_ROOT}/plugins/agy-codex/assets/logo.svg" "${DEST_CODEX}/assets/logo.svg"
  cp "${REPO_ROOT}/plugins/agy-codex/dist/server.cjs" "${DEST_CODEX}/server/server.cjs"
  cp "${REPO_ROOT}/plugins/agy-codex/dist/app.html" "${DEST_CODEX}/ui/app.html"

  CODEX_ARG=""
  if [[ -n "${CODEX_VENDOR_BIN}" ]]; then
    CODEX_ARG=",
        \"--codex-bin=${CODEX_VENDOR_BIN}\""
  fi

  cat > "${DEST_CODEX}/mcp_config.json" <<EOF
{
  "mcpServers": {
    "codex": {
      "command": "${NODE_BIN}",
      "args": [
        "\${PLUGIN_ROOT}/server/server.cjs",
        "--html=\${PLUGIN_ROOT}/ui/app.html",
        "--data-dir=\${PLUGIN_DATA}"${CODEX_ARG}
      ]
    }
  }
}
EOF
  echo "    Đã cài đặt plugin Codex tại: ${DEST_CODEX}"
fi

# 2. Build & Install agy-stats
if [[ "${INSTALL_STATS}" -eq 1 ]]; then
  echo ""
  echo "==> [2/2] Đang biên dịch & đóng gói plugin Usage Stats (agy-stats)..."
  if ! command -v cargo >/dev/null 2>&1; then
    echo "[Lưu ý] Chưa thấy Rust (cargo). Để cài agy-stats, hãy cài Rust trước: https://rustup.rs/" >&2
    exit 1
  fi

  cd "${REPO_ROOT}/plugins/agy-stats"
  cargo build --release

  cd "${REPO_ROOT}/plugins/agy-stats/mcp-app"
  npm install --no-audit --no-fund
  npm run build

  DEST_STATS="${PLUGINS_DEST}/agy-stats"
  mkdir -p "${DEST_STATS}/bin" "${DEST_STATS}/server" "${DEST_STATS}/ui" "${DEST_STATS}/assets"
  cp "${REPO_ROOT}/plugins/agy-stats/mcp-app/plugin.json" "${DEST_STATS}/plugin.json"
  cp "${REPO_ROOT}/plugins/agy-stats/mcp-app/assets/logo.svg" "${DEST_STATS}/assets/logo.svg"
  cp "${REPO_ROOT}/plugins/agy-stats/target/release/agy-stats" "${DEST_STATS}/bin/agy-stats"
  chmod +x "${DEST_STATS}/bin/agy-stats"
  cp "${REPO_ROOT}/plugins/agy-stats/mcp-app/dist/server.cjs" "${DEST_STATS}/server/server.cjs"
  cp "${REPO_ROOT}/plugins/agy-stats/mcp-app/dist/app.html" "${DEST_STATS}/ui/app.html"

  cat > "${DEST_STATS}/mcp_config.json" <<EOF
{
  "mcpServers": {
    "stats": {
      "command": "${NODE_BIN}",
      "args": [
        "\${PLUGIN_ROOT}/server/server.cjs",
        "--bin=\${PLUGIN_ROOT}/bin/agy-stats",
        "--html=\${PLUGIN_ROOT}/ui/app.html"
      ]
    }
  }
}
EOF
  echo "    Đã cài đặt plugin Usage Stats tại: ${DEST_STATS}"
fi

echo ""
echo "==> Hoàn tất! Mở Antigravity -> Sidebar bên trái sẽ xuất hiện mục 'Codex' và 'Usage Stats'."
