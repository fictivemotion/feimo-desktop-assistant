param([string]$Executable,[string]$Runner,[string]$Config,[string]$Event,[string]$Source)
# Resolve only a known rename in this installation, never another edition
# or a program found via PATH. Existing executable paths take precedence.
if (-not [IO.File]::Exists($Executable)) {
    $ErrorActionPreference = 'Stop'
    if (-not [IO.Path]::IsPathRooted($Executable) -or
        [IO.Path]::GetFullPath($Runner) -ne (Join-Path $PSScriptRoot 'agent-hook-client.js') -or
        [IO.Path]::GetFullPath($Config) -ne (Join-Path (Split-Path -Parent $PSScriptRoot) 'feimo-hook.json')) { exit 1 }
    $bridge = [IO.File]::ReadAllText($Config) | ConvertFrom-Json
    $oldPath = [IO.Path]::GetFullPath($Executable)
    if ($oldPath -ne [IO.Path]::GetFullPath($bridge.previousExecutable) -or
        [IO.Path]::GetDirectoryName($oldPath) -ne [IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($bridge.executable)) -or
        -not [IO.File]::Exists($bridge.executable)) { exit 1 }
    $Executable = $bridge.executable
}
$env:ELECTRON_RUN_AS_NODE='1'
& $Executable $Runner $Config $Event $Source '--feimo-hook'
exit $LASTEXITCODE
