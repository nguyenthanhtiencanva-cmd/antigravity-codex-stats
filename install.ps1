param(
  [switch]$CodexOnly,
  [switch]$StatsOnly
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$PluginsDest = Join-Path $HOME ".gemini\config\plugins"

$NodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $NodeCmd) {
  Write-Error "Can cai dat Node.js (v20+) truoc khi chay install.ps1."
  exit 1
}
$NodeBin = $NodeCmd.Source
Write-Host "==> Su dung Node.js: $NodeBin ($(node --version))"
New-Item -ItemType Directory -Force -Path $PluginsDest | Out-Null

if (-not $StatsOnly) {
  Write-Host "`n==> [1/2] Dang cai dat & dong goi plugin Codex (agy-codex)..."
  Push-Location (Join-Path $RepoRoot "plugins\agy-codex")
  npm install --no-audit --no-fund
  npm run build
  Pop-Location

  $VendorSearch = Get-ChildItem -Path (Join-Path $RepoRoot "plugins\agy-codex\node_modules\@openai") -Recurse -Filter "codex.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
  $CodexBin = if ($VendorSearch) { $VendorSearch.FullName } else { "" }

  $DestCodex = Join-Path $PluginsDest "agy-codex"
  New-Item -ItemType Directory -Force -Path "$DestCodex\server", "$DestCodex\ui", "$DestCodex\assets" | Out-Null
  Copy-Item (Join-Path $RepoRoot "plugins\agy-codex\plugin.json") "$DestCodex\plugin.json" -Force
  Copy-Item (Join-Path $RepoRoot "plugins\agy-codex\assets\logo.svg") "$DestCodex\assets\logo.svg" -Force
  Copy-Item (Join-Path $RepoRoot "plugins\agy-codex\dist\server.cjs") "$DestCodex\server\server.cjs" -Force
  Copy-Item (Join-Path $RepoRoot "plugins\agy-codex\dist\app.html") "$DestCodex\ui\app.html" -Force

  $ArgsList = @(
    '${PLUGIN_ROOT}/server/server.cjs',
    '--html=${PLUGIN_ROOT}/ui/app.html',
    '--data-dir=${PLUGIN_DATA}'
  )
  if ($CodexBin) { $ArgsList += "--codex-bin=$CodexBin" }

  $McpCfg = @{
    mcpServers = @{
      codex = @{
        command = $NodeBin
        args = $ArgsList
      }
    }
  } | ConvertTo-Json -Depth 5
  Set-Content -Path "$DestCodex\mcp_config.json" -Value $McpCfg -Encoding UTF8
  Write-Host "    Da cai dat plugin Codex tai: $DestCodex"
}

if (-not $CodexOnly) {
  Write-Host "`n==> [2/2] Dang bien dich & dong goi plugin Usage Stats (agy-stats)..."
  if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
    Write-Error "Chua thay Rust (cargo). Tai Rust tai https://rustup.rs/ hoac chay .\install.ps1 -CodexOnly"
    exit 1
  }

  Push-Location (Join-Path $RepoRoot "plugins\agy-stats")
  cargo build --release
  Pop-Location

  Push-Location (Join-Path $RepoRoot "plugins\agy-stats\mcp-app")
  npm install --no-audit --no-fund
  npm run build
  Pop-Location

  $DestStats = Join-Path $PluginsDest "agy-stats"
  New-Item -ItemType Directory -Force -Path "$DestStats\bin", "$DestStats\server", "$DestStats\ui", "$DestStats\assets" | Out-Null
  Copy-Item (Join-Path $RepoRoot "plugins\agy-stats\mcp-app\plugin.json") "$DestStats\plugin.json" -Force
  Copy-Item (Join-Path $RepoRoot "plugins\agy-stats\mcp-app\assets\logo.svg") "$DestStats\assets\logo.svg" -Force
  Copy-Item (Join-Path $RepoRoot "plugins\agy-stats\target\release\agy-stats.exe") "$DestStats\bin\agy-stats.exe" -Force
  Copy-Item (Join-Path $RepoRoot "plugins\agy-stats\mcp-app\dist\server.cjs") "$DestStats\server\server.cjs" -Force
  Copy-Item (Join-Path $RepoRoot "plugins\agy-stats\mcp-app\dist\app.html") "$DestStats\ui\app.html" -Force

  $StatsCfg = @{
    mcpServers = @{
      stats = @{
        command = $NodeBin
        args = @(
          '${PLUGIN_ROOT}/server/server.cjs',
          '--bin=${PLUGIN_ROOT}/bin/agy-stats.exe',
          '--html=${PLUGIN_ROOT}/ui/app.html'
        )
      }
    }
  } | ConvertTo-Json -Depth 5
  Set-Content -Path "$DestStats\mcp_config.json" -Value $StatsCfg -Encoding UTF8
  Write-Host "    Da cai dat plugin Usage Stats tai: $DestStats"
}

Write-Host "`n==> Hoan tat! Mo Antigravity -> Sidebar ben trai se co muc 'Codex' va 'Usage Stats'."
