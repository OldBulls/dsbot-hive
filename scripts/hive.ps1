$ErrorActionPreference='Stop'
# 稳定版受管安装入口（Windows）。仅由助手核验官方来源后探测；正常入口从标准输入读取学员原句。
# 缺可信稳定清单即安全停止，不写任何文件。调用统一用一次性 -ExecutionPolicy Bypass，不改系统策略。
$base = Split-Path -Parent $MyInvocation.MyCommand.Path
$prompt = [Console]::In.ReadLine()
if ([string]::IsNullOrEmpty($prompt) -or $prompt -notlike '*https://github.com/OldBulls/dsbot-hive*') {
  Write-Output '官方原句待核，保持原状，不装旧版'; exit 1
}
$stable = Join-Path (Split-Path -Parent $base) 'stable.json'
if (-not (Test-Path -LiteralPath $stable -PathType Leaf)) {
  Write-Output '官方稳定清单缺失，保持原状，不装旧版'; exit 1
}
function Get-PythonCandidates {
  $list = @()
  try {
    $py0 = & py -0p 2>$null
    foreach ($line in $py0) {
      $tok = ($line -split '\s+' | Where-Object { $_ } | Select-Object -Last 1)
      if ($tok -and $tok -match '^[A-Za-z]:\\' -and $tok -match '\.exe$') { $list += $tok }
    }
  } catch {}
  try {
    $cmds = Get-Command python.exe -All -ErrorAction SilentlyContinue
    foreach ($c in $cmds) { $list += $c.Source }
  } catch {}
  $list | Where-Object { $_ -and $_ -notmatch '\\Microsoft\\WindowsApps\\' } | Sort-Object -Unique
}
$chosen = $null
foreach ($cand in (Get-PythonCandidates)) {
  if (-not (Test-Path -LiteralPath $cand -PathType Leaf)) { continue }
  try {
    $out = & $cand -I -B -c 'import sys;print("%d.%d"%sys.version_info[:2])' 2>$null
    if ($LASTEXITCODE -ne 0) { continue }
    if ($out -match '^(\d+)\.(\d+)$') {
      $maj = [int]$Matches[1]; $min = [int]$Matches[2]
      if ($maj -gt 3 -or ($maj -eq 3 -and $min -ge 10)) { $chosen = $cand; break }
    }
  } catch { continue }
}
if (-not $chosen) { Write-Output '缺 Python 3.10 及以上解释器（已排除应用商店空壳），保持原状'; exit 1 }
$passArgs = @('-X','utf8','-IBu', (Join-Path $base 'hive.py')) + @($args)
$prompt | & $chosen @passArgs
exit $LASTEXITCODE
