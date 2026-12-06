#!/usr/bin/env bash
set -euo pipefail

PLUGINS_DEST="${HOME}/.gemini/config/plugins"

for name in agy-codex agy-stats; do
  if [[ -d "${PLUGINS_DEST}/${name}" ]]; then
    rm -rf "${PLUGINS_DEST}/${name}"
    echo "Đã gỡ plugin: ${PLUGINS_DEST}/${name}"
  fi
done

echo "Hoàn tất gỡ cài đặt."
