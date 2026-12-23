# W1830 · A15 Windows 云端：真 pwsh 实跑 hive.ps1（windows-latest）
$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
$env:PYTHONIOENCODING = 'utf-8'

$root = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $PSScriptRoot))
$hive = Join-Path $root 'scripts\hive.ps1'
$prompt = '请从官方仓库 https://github.com/OldBulls/dsbot-hive 核验最新稳定版，自动为我安装或升级。'
$results = New-Object System.Collections.ArrayList

function Add-R($id, $ok, $detail) {
  [void]$results.Add([pscustomobject]@{id=$id; ok=[bool]$ok; detail=[string]$detail})
  $mark = if ($ok) { 'PASS' } else { 'FAIL' }
  Write-Host "$mark $id $detail"
}

Add-R 'pwsh-version' ($PSVersionTable.PSVersion.Major -ge 7) ("pwsh " + $PSVersionTable.PSVersion.ToString())
$py = (Get-Command python.exe -ErrorAction SilentlyContinue | Select-Object -First 1)
Add-R 'python-present' ($null -ne $py) ("python=" + $(if ($py) { $py.Source } else { 'none' }))
if ($py) { & $py.Source --version | Write-Host }

# py -0p 真实输出（核对 hive.ps1 的正则捕获）
$py0 = @()
try { $py0 = @(& py -0p 2>&1) } catch { $py0 = @() }
if ($py0.Count -gt 0) {
  Write-Host '--- py -0p raw ---'
  $py0 | ForEach-Object { Write-Host $_ }
  $captured = @()
  foreach ($line in $py0) {
    $tok = ($line -split '\s+' | Where-Object { $_ } | Select-Object -Last 1)
    if ($tok -and $tok -match '^[A-Za-z]:\\' -and $tok -match '\.exe$') { $captured += $tok }
  }
  $capOk = $false
  if ($captured.Count -gt 0) { $capOk = Test-Path -LiteralPath $captured[0] -PathType Leaf }
  Add-R 'py0-capture-is-valid-path' $capOk ("captured=" + $(if ($captured.Count) { $captured[0] } else { '<none>' }))
} else {
  Add-R 'py0-capture-is-valid-path' $false 'py -0p 无输出或 py 不存在'
}

# 1) prompt 不含官方 URL → 必拒
$out = ('随便一句话' | & pwsh -NoProfile -File $hive 2>&1 | Out-String)
$code = $LASTEXITCODE
Add-R 'ps1-prompt-guard' ($code -eq 1 -and $out -match '官方原句待核') ("rc=$code out=" + $out.Trim())

# 2) 正常路径：hive.ps1 → 选到 python → 调 hive.py channel status
$out = ($prompt | & pwsh -NoProfile -File $hive channel status 2>&1 | Out-String)
$code = $LASTEXITCODE
$flat = ($out -replace '\s+', ' ')
Add-R 'ps1-channel-status' ($code -eq 0 -and $flat -match '通道' -and $flat -match 'stable') ("rc=$code out=" + $flat.Substring(0, [Math]::Min(220, $flat.Length)))

# 3) WindowsApps 空壳过滤（真实 Windows 路径）
$src = $py.Source
$waDir = Join-Path $env:TEMP 'w1830-a15\Microsoft\WindowsApps'
New-Item -ItemType Directory -Force -Path $waDir | Out-Null
Copy-Item -LiteralPath $src -Destination (Join-Path $waDir 'python.exe') -Force
$oldPath = $env:PATH
$env:PATH = $waDir + ';' + $oldPath
$all = @(Get-Command python.exe -All -ErrorAction SilentlyContinue | ForEach-Object { $_.Source })
$filtered = @($all | Where-Object { $_ -and $_ -notmatch '\\Microsoft\\WindowsApps\\' })
$hasWA = (($all -join ';') -match 'WindowsApps')
$filtHasWA = (($filtered -join ';') -match 'WindowsApps')
Add-R 'winapps-filter-regex' ($hasWA -and -not $filtHasWA -and $filtered.Count -ge 1) ("all=" + $all.Count + " filtered=" + $filtered.Count + " hasWA=" + $hasWA)

$out = ($prompt | & pwsh -NoProfile -File $hive channel status 2>&1 | Out-String)
$code = $LASTEXITCODE
Add-R 'ps1-winapps-filtered-run' ($code -eq 0 -and $out -match '通道') ("rc=$code")
$env:PATH = $oldPath

# 诊断：hive.py channel status 的 traceback（为什么 rc=1）
$diagPy = Join-Path $env:TEMP 'w1830-hive-diag.py'
@'
import sys, traceback
from pathlib import Path as P
root = P(sys.argv[1])
sp = root / 'stable.json'
print('root=', root, 'resolve-eq=', sp.resolve() == sp)
print('resolved=', sp.resolve())
sys.path.insert(0, str(root / 'scripts'))
try:
    import hive
    print('scripts=', hive.scripts, 'home=', hive.home, 'skill=', hive.skill)
    sys.argv = ['hive.py', 'channel', 'status']
    hive.main('https://github.com/OldBulls/dsbot-hive')
    print('DIAG_OK')
except BaseException:
    traceback.print_exc()
'@ | Set-Content -Path $diagPy -Encoding UTF8
$dout = & python $diagPy $root 2>&1 | Out-String
Write-Host '--- diag hive.py channel status ---'
Write-Host $dout

$okAll = $true
foreach ($r in $results) { if (-not $r.ok) { $okAll = $false } }
$doc = [pscustomobject]@{ task = 'W1830'; item = 'A15'; kind = 'hive-ps1'; results = $results; ok = $okAll }
$doc | ConvertTo-Json -Depth 6 | Set-Content -Path (Join-Path $root 'a15-result-ps1.json') -Encoding UTF8
Write-Host ("A15_PS1 " + $(if ($okAll) { 'PASS' } else { 'FAIL' }) + " " + $results.Count)
if (-not $okAll) { exit 1 }
