<#
dsbot-hive: Windows 零依赖 PowerShell 多路径深度探测与作业验真脚本
用法（单次执行，严禁修改系统全局 ExecutionPolicy）：
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\probe.ps1
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\probe.ps1 -Verify -Nonce DEMO-2026 -Vault D:\MyAIKB
安全边界：只读探测，绝不读取 $env:DSH_SECRET_*，绝不修改宿主配置或系统策略；输出 JSON 自动加盐脱敏家目录与用户名。
#>
param(
    [switch]$Verify,
    [string]$Nonce = "",
    [string]$Vault = "",
    [int]$MinNotes = 1,
    [string]$ProofPrefix = "",
    [string]$CheckDocs = ""
)

$ErrorActionPreference = "SilentlyContinue"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

function Get-Sha256String([string]$Text) {
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        $bytes = [System.Text.Encoding]::UTF8.GetBytes($Text)
        $hash = $sha.ComputeHash($bytes)
        return ([BitConverter]::ToString($hash) -replace '-', '').ToLowerInvariant()
    } finally {
        $sha.Dispose()
    }
}

function Get-Sha256File([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return "" }
    try {
        return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
    } catch {
        return ""
    }
}

$userHome = $env:USERPROFILE
$homeHash = (Get-Sha256String ("dsbot-hive-v1:" + $userHome)).Substring(0, 12)
$userName = $env:USERNAME
$hasNonAsciiUser = [bool]($userName -match '[^\x00-\x7F]')

function Sanitize-Path([string]$P) {
    if ([string]::IsNullOrEmpty($P)) { return "" }
    if (-not [string]::IsNullOrEmpty($userHome) -and $P.StartsWith($userHome, [System.StringComparison]::OrdinalIgnoreCase)) {
        return "%USERPROFILE%" + $P.Substring($userHome.Length)
    }
    return $P
}

function Test-SyncDangerZone([string]$P) {
    return ($P -match '(?i)(OneDrive|Dropbox|Nutstore|坚果云|iCloudDrive)')
}

if ($Verify) {
    if ([string]::IsNullOrWhiteSpace($Nonce) -or [string]::IsNullOrWhiteSpace($Vault)) {
        Write-Error '{"ok":false,"error":"-Verify requires -Nonce and -Vault"}'
        exit 2
    }
    if (-not (Test-Path -LiteralPath $Vault -PathType Container)) {
        @{ ok = $false; nonce = $Nonce; error = "vault directory not found" } | ConvertTo-Json -Depth 5
        exit 1
    }
    $vaultReal = (Resolve-Path -LiteralPath $Vault).Path
    $vaultName = Split-Path -Leaf $vaultReal
    $reqDirs = @("00_Inbox", "10_Wiki", "20_Projects", "30_Sources", "90_System", "95_Deprecated", "assets")
    $missing = @()
    $present = 0
    foreach ($d in $reqDirs) {
        if (Test-Path -LiteralPath (Join-Path $vaultReal $d) -PathType Container) { $present++ } else { $missing += $d }
    }
    # 大小写不敏感拦截 Clippings / clippings
    $hasClippings = [bool](Get-ChildItem -LiteralPath $vaultReal -Force -ErrorAction SilentlyContinue |
        Where-Object { $_.Name.ToLowerInvariant() -eq "clippings" } | Select-Object -First 1)
    $inSync = Test-SyncDangerZone $vaultReal
    $idxPath = Join-Path $vaultReal "00. 顶层：索引与导航.md"
    $idxSha = Get-Sha256File $idxPath
    $giSha = Get-Sha256File (Join-Path $vaultReal ".gitignore")

    # 全量递归统计 .md 文件数（排除 .obsidian / .git / node_modules，三端统一口径）
    $mdCount = 0
    $queue = New-Object System.Collections.Generic.Queue[string]
    $queue.Enqueue($vaultReal)
    while ($queue.Count -gt 0) {
        $cur = $queue.Dequeue()
        foreach ($item in (Get-ChildItem -LiteralPath $cur -Force -ErrorAction SilentlyContinue)) {
            if ($item.PSIsContainer) {
                if ($item.Name -in @(".obsidian", ".git", "node_modules")) { continue }
                $queue.Enqueue($item.FullName)
            } elseif ($item.Extension -ieq ".md") {
                $mdCount++
            }
        }
    }
    $noteCount = if (-not [string]::IsNullOrEmpty($idxSha) -and $mdCount -gt 0) { $mdCount - 1 } else { $mdCount }
    $receiptDigest = Get-Sha256String ("$Nonce|$homeHash|$idxSha|$giSha|$noteCount")

    $proofFiles = @()
    if (-not [string]::IsNullOrWhiteSpace($ProofPrefix)) {
        $sysDir = Join-Path $vaultReal "90_System"
        if (Test-Path -LiteralPath $sysDir -PathType Container) {
            foreach ($pf in (Get-ChildItem -LiteralPath $sysDir -File -Filter "$ProofPrefix*" -ErrorAction SilentlyContinue)) {
                $proofFiles += [ordered]@{ filename = $pf.Name; sha256 = (Get-Sha256File $pf.FullName) }
            }
        }
    }

    $errors = @()
    if ($present -ne 7) { $errors += "missing_required_dirs" }
    if ($inSync) { $errors += "in_sync_danger_zone" }
    if ($hasClippings) { $errors += "forbidden_clippings_dir" }
    if ([string]::IsNullOrEmpty($idxSha)) { $errors += "missing_index_file" }
    if ([string]::IsNullOrEmpty($giSha)) { $errors += "missing_gitignore" }
    if ($noteCount -lt $MinNotes) { $errors += "insufficient_notes" }
    if ((-not [string]::IsNullOrWhiteSpace($ProofPrefix)) -and ($proofFiles.Count -eq 0)) {
        $errors += "proof_files_missing"
    }
    $ok = ($errors.Count -eq 0)

    $out = [ordered]@{
        mode = "verify"
        ok = $ok
        errors = $errors
        nonce = $Nonce
        receiptDigest = $receiptDigest
        timestampUtc = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
        homeHash = $homeHash
        vault = [ordered]@{
            name = $vaultName
            pathSanitized = (Sanitize-Path $vaultReal)
            inSyncDangerZone = $inSync
            requiredDirsPresent = $present
            missingDirs = $missing
            hasForbiddenClippingsDir = $hasClippings
            markdownFileCount = $mdCount
            noteCount = $noteCount
            minNotesRequired = $MinNotes
            coreFileSha256 = [ordered]@{
                "00. 顶层：索引与导航.md" = $idxSha
                ".gitignore" = $giSha
            }
            proofFiles = $proofFiles
        }
    }
    $out | ConvertTo-Json -Depth 6
    if (-not $ok) { exit 1 }
    exit 0
}

# ==================== 分区与推荐非 C 盘 ====================
$drives = @()
$bestNonC = $null
foreach ($d in (Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" 2>$null)) {
    $totalGb = [math]::Round($d.Size / 1GB, 1)
    $freeGb = [math]::Round($d.FreeSpace / 1GB, 1)
    $item = [ordered]@{ drive = $d.DeviceID; totalGb = $totalGb; freeGb = $freeGb }
    $drives += $item
    if ($d.DeviceID -ne "C:" -and $freeGb -ge 10) {
        if ($null -eq $bestNonC -or $freeGb -gt $bestNonC.freeGb) { $bestNonC = $item }
    }
}

$memBytes = (Get-CimInstance Win32_ComputerSystem 2>$null).TotalPhysicalMemory
$memGb = if ($memBytes) { [math]::Round($memBytes / 1GB, 1) } else { 0 }

# Windows 系统/芯片最低门槛判定（对齐 references/00 与 09）
$osCim = Get-CimInstance Win32_OperatingSystem 2>$null
$osVerStr = if ($osCim) { "$($osCim.Caption) ($($osCim.Version))" } else { [System.Environment]::OSVersion.VersionString }
$osBuildNum = if ($osCim -and $osCim.BuildNumber) { [int]$osCim.BuildNumber } else { [int][System.Environment]::OSVersion.Version.Build }
$is64Bit = [System.Environment]::Is64BitOperatingSystem
$compatStatus = "supported"
$compatRoute = "desktop"
$compatEgoLite = $true
$compatAdvisories = @()
if (-not $is64Bit -or $osBuildNum -lt 19041) {
    $compatStatus = "blocked"
    $compatRoute = "tier0-only"
    $compatEgoLite = $false
    $compatAdvisories += "检测到 32 位系统或过旧 Windows 版本（Build $osBuildNum < 19041），请升级到 Windows 11 64 位；当前仅支持 Tier 0 纯 Obsidian 底座"
} elseif ($osBuildNum -lt 22000) {
    $compatStatus = "supported-with-advisory"
    $compatRoute = "desktop"
    $compatEgoLite = $true
    $compatAdvisories += "当前为 Windows 10（Build $osBuildNum），可用但 Win10 已结束常规支持，建议升级至 Windows 11 64 位"
}

$osCompatibility = [ordered]@{
    status = $compatStatus
    arch = $env:PROCESSOR_ARCHITECTURE
    osVersion = $osVerStr
    osBuild = "$osBuildNum"
    glibcVersion = ""
    kernelVersion = [System.Environment]::OSVersion.Version.ToString()
    recommendedRoute = $compatRoute
    skipMlx = $true
    egoLiteSupported = $compatEgoLite
    advisories = $compatAdvisories
}

# 长 .md 入口只读防截断检测（> 12,000 字符或 > 400 行）
$longDocsWarnings = @()
$docCandidates = @("$userHome\.claude\CLAUDE.md", "$userHome\.dsh\MEMORY.md")
if (-not [string]::IsNullOrWhiteSpace($CheckDocs) -and (Test-Path -LiteralPath $CheckDocs -PathType Container)) {
    foreach ($dn in @("CLAUDE.md", "AGENTS.md", "GEMINI.md", "MEMORY.md")) {
        $docCandidates += (Join-Path $CheckDocs $dn)
    }
}
$seenDocs = @{}
foreach ($df in $docCandidates) {
    if (-not (Test-Path -LiteralPath $df -PathType Leaf)) { continue }
    $k = $df.ToLowerInvariant()
    if ($seenDocs.ContainsKey($k)) { continue }
    $seenDocs[$k] = $true
    $txt = Get-Content -LiteralPath $df -Raw -Encoding UTF8
    $chars = if ($null -eq $txt) { 0 } else { $txt.Length }
    if ([string]::IsNullOrEmpty($txt)) {
        $lines = 0
    } else {
        $trimmed = if ($txt.EndsWith("`n")) { $txt.Substring(0, $txt.Length - 1) } else { $txt }
        $lines = ($trimmed -split "`r?`n").Count
    }
    if ($chars -gt 12000 -or $lines -gt 400) {
        $longDocsWarnings += [ordered]@{
            path = (Sanitize-Path $df)
            chars = $chars
            lines = $lines
            suggestion = "超过 12,000 字符或 400 行，建议按 better-notes 拆分为主索引 + 分册防上下文截断"
        }
    }
}

$syncZones = @()
foreach ($cand in @("$userHome\OneDrive", "$userHome\Dropbox", "$userHome\Nutstore", "$userHome\坚果云")) {
    if (Test-Path -LiteralPath $cand -PathType Container) {
        $syncZones += [ordered]@{ name = (Split-Path -Leaf $cand); path = (Sanitize-Path $cand) }
    }
}

$searchDirs = New-Object System.Collections.Generic.List[string]
foreach ($base in @(
    "$env:LOCALAPPDATA\Programs",
    "$env:APPDATA\npm",
    "$userHome\scoop\shims",
    "$userHome\.nvm",
    "$userHome\.local\bin",
    "$userHome\.cargo\bin",
    "$userHome\miniconda3",
    "$userHome\anaconda3",
    "C:\Program Files\nodejs",
    "C:\Program Files\Git\cmd",
    "C:\Program Files\GitHub CLI"
)) {
    if (Test-Path -LiteralPath $base) { $searchDirs.Add($base) }
}
foreach ($drv in $drives) {
    if ($drv.drive -ne "C:") {
        foreach ($sub in @("Programs", "Software", "Dev", "Tools", "DevTools", "nodejs", "Python", "Git\cmd")) {
            $p = "$($drv.drive)\$sub"
            if (Test-Path -LiteralPath $p) { $searchDirs.Add($p) }
        }
    }
}

function Find-AllExe([string]$ExeName) {
    $seen = @{}
    $results = @()
    $cmd = Get-Command $ExeName -ErrorAction SilentlyContinue
    if ($cmd -and $cmd.Source -and (Test-Path -LiteralPath $cmd.Source)) {
        $seen[$cmd.Source.ToLowerInvariant()] = $true
        $results += $cmd.Source
    }
    foreach ($dir in $searchDirs) {
        $direct = Join-Path $dir $ExeName
        if (Test-Path -LiteralPath $direct -PathType Leaf) {
            $k = $direct.ToLowerInvariant()
            if (-not $seen.ContainsKey($k)) { $seen[$k] = $true; $results += $direct }
        }
        foreach ($sub in (Get-ChildItem -LiteralPath $dir -Directory -ErrorAction SilentlyContinue | Select-Object -First 30)) {
            $nested = Join-Path $sub.FullName $ExeName
            if (Test-Path -LiteralPath $nested -PathType Leaf) {
                $k = $nested.ToLowerInvariant()
                if (-not $seen.ContainsKey($k)) { $seen[$k] = $true; $results += $nested }
            }
        }
    }
    return $results
}

$defaultNode = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
$nodeList = @()
foreach ($nb in (Find-AllExe "node.exe")) {
    $ver = (& $nb -v 2>$null | Out-String).Trim()
    if (-not $ver) { continue }
    $clean = $ver.TrimStart('v')
    $parts = $clean.Split('.')
    $maj = [int]$parts[0]; $min = [int]$parts[1]
    $nodeList += [ordered]@{
        path = (Sanitize-Path $nb)
        version = $ver
        isDefault = ($nb -eq $defaultNode)
        meetsPluginMin = ($maj -gt 22 -or ($maj -eq 22 -and $min -ge 19))
        isLtsRecommended = (($maj -eq 22 -and $min -ge 19) -or $maj -eq 24)
    }
}

$defaultPy = (Get-Command python.exe -ErrorAction SilentlyContinue).Source
$pyList = @()
foreach ($pb in (Find-AllExe "python.exe")) {
    if ($pb -match 'WindowsApps\\python\.exe$') { continue }
    $verOut = (& $pb --version 2>&1 | Out-String).Trim()
    if ($verOut -match '(\d+\.\d+\.\d+)') {
        $v = $Matches[1]
        $mm = ($v.Split('.')[0..1] -join '.')
        $pyList += [ordered]@{
            path = (Sanitize-Path $pb)
            version = $v
            isDefault = ($pb -eq $defaultPy)
            isRecommended = ($mm -in @("3.11", "3.12"))
            isAvoid = ($mm -in @("3.14", "3.15"))
        }
    }
}

$gitBin = (Find-AllExe "git.exe" | Select-Object -First 1)
$gitVer = if ($gitBin) { ((& $gitBin --version 2>$null | Out-String).Trim() -replace '^git version\s*', '') } else { "" }
$pwshBin = (Find-AllExe "pwsh.exe" | Select-Object -First 1)

$pnpmBin = (Get-Command pnpm -ErrorAction SilentlyContinue).Source
$pnpmVer = if ($pnpmBin) { (& $pnpmBin --version 2>$null | Out-String).Trim() } else { "" }

$uvBin = (Find-AllExe "uv.exe" | Select-Object -First 1)
$uvVer = if ($uvBin -and ((& $uvBin --version 2>$null | Out-String).Trim() -match '(\d+\.\d+\.\d+)')) { $Matches[1] } else { "" }

$sqliteBin = (Find-AllExe "sqlite3.exe" | Select-Object -First 1)
$sqliteVer = ""; $sqliteFts5 = $false
if ($sqliteBin) {
    $sqOut = (& $sqliteBin --version 2>$null | Out-String).Trim()
    if ($sqOut -match '(\d+\.\d+\.\d+)') { $sqliteVer = $Matches[1] }
    $ftsOut = (& $sqliteBin ":memory:" "CREATE VIRTUAL TABLE t USING fts5(c, tokenize='trigram'); INSERT INTO t VALUES('测试知识库'); SELECT count(*) FROM t WHERE t MATCH '知识库';" 2>$null | Out-String).Trim()
    if ($ftsOut -eq "1") { $sqliteFts5 = $true }
}

$obsCom = (Find-AllExe "Obsidian.com" | Select-Object -First 1)
if (-not $obsCom) {
    foreach ($cand in @("$env:LOCALAPPDATA\Programs\obsidian\Obsidian.com", "D:\Programs\obsidian\Obsidian.com")) {
        if (Test-Path -LiteralPath $cand -PathType Leaf) { $obsCom = $cand; break }
    }
}
$obsCliOk = $false; $obsCliVer = ""
if ($obsCom) {
    $obsOut = (& $obsCom version 2>&1 | Out-String).Trim()
    if ($obsOut -match '(\d+\.\d+\.\d+)') { $obsCliOk = $true; $obsCliVer = $Matches[1] }
}

$resticBin = (Find-AllExe "restic.exe" | Select-Object -First 1)
$resticVer = if ($resticBin -and ((& $resticBin version 2>$null | Out-String).Trim() -match '(\d+\.\d+\.\d+)')) { $Matches[1] } else { "" }

$defuddleBin = (Get-Command defuddle -ErrorAction SilentlyContinue).Source
$defuddleVer = if ($defuddleBin) { (& $defuddleBin --version 2>$null | Out-String).Trim() } else { "" }

$knapBin = (Get-Command knap -ErrorAction SilentlyContinue).Source
$knapVer = if ($knapBin) { (& $knapBin --version 2>$null | Out-String).Trim() } else { "" }

$ghBin = (Find-AllExe "gh.exe" | Select-Object -First 1)
$ghVer = ""; $ghAuth = $false
if ($ghBin) {
    $ghOut = (& $ghBin --version 2>$null | Out-String).Trim()
    if ($ghOut -match '(\d+\.\d+\.\d+)') { $ghVer = $Matches[1] }
    & $ghBin auth status *> $null
    if ($LASTEXITCODE -eq 0) { $ghAuth = $true }
}

$egoLiteViaWinget = $false
if (Get-Command winget -ErrorAction SilentlyContinue) {
    $wgOut = (& winget list --id CitroLabs.EgoLite 2>$null | Out-String)
    if ($wgOut -match 'CitroLabs\.EgoLite') { $egoLiteViaWinget = $true }
}
$egoLite = [bool]((Get-Command ego-browser -ErrorAction SilentlyContinue) -or (Test-Path -LiteralPath "C:\Program Files\Citro Labs\ego lite\Application\ego.exe") -or $egoLiteViaWinget)

$cliNames = @(
    "codebuddy","codebuddy-code","qodercli","qoder","qoderclicn","qodercn","qoder-cn","qwen","kimi","glm-acp-agent","mcode","iflow",
    "claude","codex","agy","gemini","cursor-agent","opencode","copilot","devin","cline","kilo","kilocode","goose","grok","kiro-cli","droid","auggie","vibe-acp","junie","ollama"
)
$dshRoot = if ($env:DSH_HOME) { $env:DSH_HOME } else { "$userHome\.dsh" }
$enginesJs = @(
    "$dshRoot\profiles\desktop\node_modules\ds-bot\src\host\local-agents\engines.js",
    "$dshRoot\profiles\desktop\node_modules\ds-bot\src\local-agents\engines.js",
    "$dshRoot\profiles\web\node_modules\ds-bot\src\host\local-agents\engines.js",
    "$dshRoot\profiles\web\node_modules\ds-bot\src\local-agents\engines.js",
    "$userHome\.dsh\profiles\desktop\node_modules\ds-bot\src\host\local-agents\engines.js",
    "$userHome\.dsh\profiles\web\node_modules\ds-bot\src\host\local-agents\engines.js",
    "$userHome\.ds-bot\node_modules\ds-bot\src\host\local-agents\engines.js",
    "$userHome\.ds-bot\node_modules\ds-bot\src\local-agents\engines.js"
) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if ($enginesJs) {
    $raw = Get-Content -LiteralPath $enginesJs -Raw -Encoding UTF8
    foreach ($m in [regex]::Matches($raw, "command:\s*['""]([a-zA-Z0-9._-]+)['""]")) {
        $cliNames += $m.Groups[1].Value
    }
}
$cliFound = @()
foreach ($cn in ($cliNames | Sort-Object -Unique)) {
    $hit = (Get-Command $cn -ErrorAction SilentlyContinue).Source
    if ($hit) {
        $cliFound += [ordered]@{ name = $cn; path = (Sanitize-Path $hit) }
    }
}

$dshBin = (Get-Command dsh -ErrorAction SilentlyContinue).Source
$dshVer = if ($dshBin) { (& $dshBin --version 2>$null | Out-String).Trim() } else { "" }

$report = [ordered]@{
    mode = "probe"
    timestampUtc = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    system = [ordered]@{
        os = "windows"
        arch = $env:PROCESSOR_ARCHITECTURE
        memoryGb = $memGb
        homeHash = $homeHash
        hasNonAsciiUsername = $hasNonAsciiUser
        drives = $drives
        recommendedNonCDrive = if ($bestNonC) { $bestNonC.drive } else { $null }
    }
    syncDangerZones = $syncZones
    osCompatibility = $osCompatibility
    longDocsWarnings = $longDocsWarnings
    runtimes = [ordered]@{
        node = $nodeList
        python = $pyList
        git = [ordered]@{ installed = [bool]$gitBin; version = $gitVer }
        pwsh = [ordered]@{ installed = [bool]$pwshBin }
        pnpm = [ordered]@{ installed = [bool]$pnpmBin; version = $pnpmVer }
        uv = [ordered]@{ installed = [bool]$uvBin; version = $uvVer }
        sqlite3 = [ordered]@{ version = $sqliteVer; fts5Trigram = $sqliteFts5 }
    }
    tools = [ordered]@{
        obsidianCli = [ordered]@{ installed = $obsCliOk; version = $obsCliVer; binary = if ($obsCom) { Sanitize-Path $obsCom } else { "" } }
        restic = [ordered]@{ installed = [bool]$resticBin; version = $resticVer }
        defuddle = [ordered]@{ installed = [bool]$defuddleBin; version = $defuddleVer }
        knap = [ordered]@{ installed = [bool]$knapBin; version = $knapVer }
        gh = [ordered]@{ installed = [bool]$ghBin; version = $ghVer; authenticated = $ghAuth }
        egoLite = $egoLite
    }
    host = [ordered]@{
        dsh = [ordered]@{ installed = [bool]$dshBin; version = $dshVer }
        routeADataDir = (Test-Path -LiteralPath "$userHome\.ds-bot" -PathType Container)
        routeBDataDir = (Test-Path -LiteralPath "$userHome\.dsh" -PathType Container)
        enginesJsDetected = [bool]$enginesJs
    }
    agentClis = $cliFound
}

$report | ConvertTo-Json -Depth 6
