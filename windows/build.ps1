# Run from an x64 Windows 10/11 checkout with Node, Python, .NET SDK and Inno Setup 6.
[CmdletBinding()]
param([switch]$SkipInstaller, [switch]$Smoke)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Set-Location -LiteralPath $root

function Assert-XutuExit([string]$stage) {
    if ($LASTEXITCODE -ne 0) { throw "$stage failed with exit code $LASTEXITCODE" }
}
function Test-XutuBuild([string]$application) {
    $stdout = Join-Path $env:TEMP 'xutu-ci-stdout.txt'
    $stderr = Join-Path $env:TEMP 'xutu-ci-stderr.txt'
    $p = Start-Process -FilePath $application -ArgumentList '--smoke-test' -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
    if (-not $p.WaitForExit(95000)) {
        Stop-Process -Id $p.Id -ErrorAction SilentlyContinue
        throw 'The isolated WebView2 launch timed out.'
    }
    $p.WaitForExit()
    Get-Content -LiteralPath $stdout, $stderr
    if ($p.ExitCode -ne 0) { throw "WebView2 smoke test exit code $($p.ExitCode)" }
    Write-Host "PASS launch and switch themes via WebView2 in $application"
}

npm.cmd ci --no-fund --no-audit
Assert-XutuExit 'npm ci'
npm.cmd run build
Assert-XutuExit 'Web build'
node --test tests/windows/server.test.mjs
Assert-XutuExit 'Local host tests'
dotnet restore windows/Xutu.csproj --locked-mode --source https://api.nuget.org/v3/index.json
Assert-XutuExit 'NuGet restore'
dotnet build windows/Xutu.csproj --configuration Release --no-restore
Assert-XutuExit 'Windows build'
python windows/pack.py
Assert-XutuExit 'Portable package'
$staging = Join-Path $root ('release\staging-' + [Guid]::NewGuid().ToString('N'))
Expand-Archive -LiteralPath (Join-Path $root 'release\xutu-codex-windows-x64.zip') -DestinationPath $staging
if ($Smoke) { Test-XutuBuild (Join-Path $staging 'Xutu\Xutu.exe') }
if (-not $SkipInstaller) {
    $compiler = Join-Path $env:ProgramFiles 'Inno Setup 6\ISCC.exe'
    if (-not (Test-Path -LiteralPath $compiler)) { $compiler = Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Inno Setup 6\ISCC.exe' }
    if (-not (Test-Path -LiteralPath $compiler)) { $compiler = (Get-Command ISCC.exe -ErrorAction Stop).Source }
    & $compiler /Qp "/DBuildSource=$staging\Xutu" windows/Xutu.iss
    Assert-XutuExit 'Inno Setup'
    $setup = Join-Path $root 'release\Xutu-Setup-Windows-x64.exe'
    if ($Smoke) {
        if ($env:GITHUB_ACTIONS -ne 'true') { throw 'The installer smoke-test requires a disposable GitHub runner. Use -SkipInstaller for local smoke-tests.' }
        $install = Join-Path $env:RUNNER_TEMP 'Xutu Setup Test'
        $argsForSetup = @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', ('/DIR="' + $install + '"'))
        $task = Start-Process -FilePath $setup -ArgumentList $argsForSetup -Wait -PassThru
        if ($task.ExitCode) { throw "Installer failed: $($task.ExitCode)" }
        $exe = Join-Path $install 'Xutu.exe'
        Test-XutuBuild $exe
        $task = Start-Process -FilePath (Join-Path $install 'unins000.exe') -ArgumentList '/VERYSILENT /NORESTART' -Wait -PassThru
        if ($task.ExitCode -ne 0 -or (Test-Path -LiteralPath $exe)) { throw 'Uninstall check failed.' }
        Write-Host 'PASS per-user install, start and uninstall'
    }
}
Get-FileHash -Algorithm SHA256 -Path (Join-Path $root 'release\*windows*x64*') | Format-List
