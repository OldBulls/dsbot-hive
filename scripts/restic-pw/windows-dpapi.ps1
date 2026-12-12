<#
dsbot-hive: Windows restic --password-command 包装脚本（DPAPI 当前用户加密，绝不明文落盘）
用法（单次执行，严禁修改全局 ExecutionPolicy）：
  首次加密保存口令：
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts\restic-pw\windows-dpapi.ps1 -Init
  restic 调用：
    restic -r D:\Backup\kb-restic --password-command "powershell -NoProfile -ExecutionPolicy Bypass -File scripts\restic-pw\windows-dpapi.ps1" snapshots
#>
param(
    [switch]$Init,
    [string]$StorePath = "$env:LOCALAPPDATA\dsbot-hive\restic-pw.dpapi"
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

if ($Init) {
    $dir = Split-Path -Parent $StorePath
    if (-not (Test-Path -LiteralPath $dir)) {
        New-Item -ItemType Directory -Force -Path $dir | Out-Null
    }
    $sec = Read-Host -Prompt "Enter restic repository password (will be encrypted via Windows DPAPI)" -AsSecureString
    $enc = ConvertFrom-SecureString -SecureString $sec
    Set-Content -LiteralPath $StorePath -Value $enc -Encoding UTF8
    Write-Host "Encrypted password saved via Windows DPAPI to: $StorePath"
    exit 0
}

if (-not (Test-Path -LiteralPath $StorePath -PathType Leaf)) {
    Write-Error "DPAPI password file not found: $StorePath. Run with -Init first."
    exit 1
}

$encText = (Get-Content -LiteralPath $StorePath -Raw -Encoding UTF8).Trim()
if ([string]::IsNullOrWhiteSpace($encText)) {
    Write-Error "DPAPI password file is empty."
    exit 1
}

$secure = ConvertTo-SecureString -String $encText
$bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
    $plain = [System.Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
    [Console]::Out.WriteLine($plain)
} finally {
    [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
}
