<#
dsbot-hive: Windows 开发环境自动诊断与非 C 盘安装脚本
用法（单次执行，严禁修改系统全局 ExecutionPolicy）：
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\dev-env-setup.ps1
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\dev-env-setup.ps1 -Apply
安全红线：默认 Dry-Run 只输出诊断、非 C 盘迁移计划与回滚命令，仅显式传 -Apply 才执行；
严禁触碰 <DSH_HOME>\profiles、cordis.patch.yml、bot\state.json 或运行 ds-bot doctor --fix。
#>
param(
    [switch]$Apply,
    [string]$TargetDrive = ""
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

$npmRegistry = "https://registry.npmmirror.com"
$pipIndex = "https://pypi.tuna.tsinghua.edu.cn/simple"

# 自动选择剩余空间最大的非 C 盘
if ([string]::IsNullOrWhiteSpace($TargetDrive)) {
    $nonC = Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" -ErrorAction SilentlyContinue |
        Where-Object { $_.DeviceID -ne "C:" -and ($_.FreeSpace / 1GB) -ge 10 } |
        Sort-Object FreeSpace -Descending | Select-Object -First 1
    $TargetDrive = if ($nonC) { $nonC.DeviceID } else { "C:" }
}

$devRoot = "$TargetDrive\DevTools"
$npmPrefix = "$TargetDrive\dev\npm-global"
$cacheRoot = "$TargetDrive\DevCache"
$npmCache = "$cacheRoot\npm-cache"
$uvCache = "$cacheRoot\uv-cache"
$pipCache = "$cacheRoot\pip-cache"

Write-Host "=== dsbot-hive dev-env-setup (mode=$(if ($Apply) {'APPLY'} else {'DRY-RUN'}), targetDrive=$TargetDrive) ==="

$hasNode = [bool](Get-Command node.exe -ErrorAction SilentlyContinue)
$hasGit = [bool](Get-Command git.exe -ErrorAction SilentlyContinue)
$hasUv = [bool](Get-Command uv.exe -ErrorAction SilentlyContinue)
$hasWinget = [bool](Get-Command winget.exe -ErrorAction SilentlyContinue)

Write-Host "当前状态: Node=$hasNode, Git=$hasGit, uv=$hasUv, winget=$hasWinget"
Write-Host ""
Write-Host "--- 计划变更 ---"
Write-Host "1) 缓存与 npm 全局目录迁至非 C 盘（如存在非 C 盘）：$cacheRoot / $npmPrefix"
Write-Host "   npm prefix=$npmPrefix（并追加到用户级 Path，无需管理员）"
Write-Host "   npm_config_cache=$npmCache | UV_CACHE_DIR=$uvCache | PIP_CACHE_DIR=$pipCache"
Write-Host "2) 国内镜像：npm=$npmRegistry | pip=$pipIndex"
if (-not $hasNode) { Write-Host "3) winget install OpenJS.NodeJS.LTS --location $devRoot\nodejs" }
if (-not $hasGit)  { Write-Host "4) winget install Git.Git --location $devRoot\Git" }
if (-not $hasUv)   { Write-Host "5) winget install astral-sh.uv" }

Write-Host ""
Write-Host "--- 回滚命令参考 ---"
Write-Host "  npm config delete registry"
Write-Host "  npm config delete cache"
Write-Host "  npm config delete prefix"
Write-Host "  # 从用户级 Path 中移除 $npmPrefix："
Write-Host "  `$p = ([Environment]::GetEnvironmentVariable('Path','User') -split ';' | Where-Object { `$_ -and `$_ -ne '$npmPrefix' }) -join ';'; [Environment]::SetEnvironmentVariable('Path', `$p, 'User')"
Write-Host "  [Environment]::SetEnvironmentVariable('UV_CACHE_DIR', `$null, 'User')"
Write-Host "  [Environment]::SetEnvironmentVariable('PIP_CACHE_DIR', `$null, 'User')"

if (-not $Apply) {
    Write-Host ""
    Write-Host "[DRY-RUN] 未执行任何修改。确认后请运行：powershell -NoProfile -ExecutionPolicy Bypass -File scripts\dev-env-setup.ps1 -Apply"
    exit 0
}

New-Item -ItemType Directory -Force -Path $devRoot, $npmPrefix, $npmCache, $uvCache, $pipCache | Out-Null
[Environment]::SetEnvironmentVariable("UV_CACHE_DIR", $uvCache, "User")
[Environment]::SetEnvironmentVariable("PIP_CACHE_DIR", $pipCache, "User")
[Environment]::SetEnvironmentVariable("PIP_INDEX_URL", $pipIndex, "User")

$userPath = [Environment]::GetEnvironmentVariable("Path", "User")
$pathParts = if ($userPath) { $userPath -split ";" | Where-Object { $_ } } else { @() }
if (-not ($pathParts -contains $npmPrefix)) {
    $newUserPath = (@($pathParts) + $npmPrefix) -join ";"
    [Environment]::SetEnvironmentVariable("Path", $newUserPath, "User")
}

if ($hasWinget) {
    if (-not $hasNode) { winget install -e --id OpenJS.NodeJS.LTS --location "$devRoot\nodejs" --accept-package-agreements --accept-source-agreements }
    if (-not $hasGit)  { winget install -e --id Git.Git --location "$devRoot\Git" --accept-package-agreements --accept-source-agreements }
    if (-not $hasUv)   { winget install -e --id astral-sh.uv --accept-package-agreements --accept-source-agreements }
} else {
    Write-Warning "未检测到 winget，请手动将 Node.js 22 LTS / Git 安装到 $devRoot 目录下。"
}

if (Get-Command npm.cmd -ErrorAction SilentlyContinue) {
    npm.cmd config set registry $npmRegistry
    npm.cmd config set cache $npmCache
    npm.cmd config set prefix $npmPrefix
}

Write-Host "[DONE] dev-env-setup -Apply 执行完毕。请新开终端后运行 npm config get prefix 与 scripts\probe.ps1 验真（如 dsh.ps1 被执行策略拦截，改用 dsh.cmd）。"
