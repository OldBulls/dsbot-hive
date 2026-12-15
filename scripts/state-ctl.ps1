<#
dsbot-hive: state-ctl 薄包装（Windows PowerShell）
用法（单次执行，严禁修改全局 ExecutionPolicy）：
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\state-ctl.ps1 read
#>
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$nodeCmd = Get-Command node.exe -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
    Write-Error '{"ok":false,"error":"Node.js not found; install Node >= 22.19 or run dev-env-setup.ps1"}'
    exit 127
}
& $nodeCmd.Source (Join-Path $scriptDir "state-ctl.mjs") @args
exit $LASTEXITCODE
