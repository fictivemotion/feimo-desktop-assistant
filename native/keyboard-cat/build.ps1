#Requires -Version 5.1
[CmdletBinding(DefaultParameterSetName='Local')]
param(
    [Parameter(ParameterSetName='Local')][string]$Archive,
    [Parameter(ParameterSetName='Online', Mandatory=$true)][switch]$Download,
    [string]$WorkRoot = (Join-Path $PSScriptRoot 'out')
)
$ErrorActionPreference = 'Stop'
$sha256 = 'ca44e4097b7beeae4eb508ceb4e9e1cb0454f4567254b9930040d07e441b14b5'
$sourceUrl = 'https://codeload.github.com/chanke17/KuroCat/zip/refs/tags/v1.8.0'
if (!$Download -and !$Archive) { throw 'Provide -Archive <KuroCat-1.8.0.zip> or opt in to -Download.' }
if ($Archive) { $Archive = (Resolve-Path -LiteralPath $Archive).ProviderPath }
$node = (Get-Command node.exe -ErrorAction Stop).Source
$vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio/Installer/vswhere.exe'
$vs = & $vswhere -latest -products '*' -version '[17.0,18.0)' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (!$vs) { throw 'Install Visual Studio 2022 with the C++ x64 toolchain.' }
$cmake = Join-Path $vs 'Common7/IDE/CommonExtensions/Microsoft/CMake/CMake/bin/cmake.exe'
if (!(Test-Path -LiteralPath $cmake -PathType Leaf)) {
    $cmake = (Get-Command cmake.exe -ErrorAction Stop).Source
}

$work = (New-Item -ItemType Directory -Path (Join-Path $WorkRoot ('build-' + [Guid]::NewGuid().ToString('N')))).FullName
$source = Join-Path $work 'KuroCat-1.8.0'
# Fetch only the Windows and shared sources. Never compile an unchecked tag.
if ($Download -and (Get-Command git.exe -ErrorAction SilentlyContinue)) {
    & $node (Join-Path $PSScriptRoot 'fetch-source.cjs') $source
    if ($LASTEXITCODE -ne 0) { throw 'Source retrieval failed. See RELEASE.md for the verified ZIP option.' }
} else {
    if ($Download) {
        $Archive = Join-Path $work 'KuroCat-1.8.0.zip'
        Invoke-WebRequest -Uri $sourceUrl -OutFile $Archive -UseBasicParsing -TimeoutSec 120
    }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    # Lock the archive between verification and extraction. Only Windows source
    # and shared headers are needed. No upstream plugins or demo bundles.
    $stream = [IO.File]::Open($Archive, 'Open', 'Read', 'Read')
    try {
        if ((Get-FileHash -InputStream $stream -Algorithm SHA256).Hash -ne $sha256) {
            throw 'Unexpected KuroCat archive SHA-256. Verify the upstream tag before upgrading.'
        }
        $zip = [IO.Compression.ZipFile]::OpenRead($Archive)
        try {
            foreach ($entry in $zip.Entries) {
                if (!$entry.Name -or $entry.FullName -notmatch '^KuroCat-1\.8\.0/(windows|shared)/') { continue }
                $target = Join-Path $work $entry.FullName
                [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target)) | Out-Null
                [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $target)
            }
        } finally { $zip.Dispose() }
    } finally { $stream.Dispose() }
}

$build = Join-Path $work 'cmake'
& $node (Join-Path $PSScriptRoot 'integrate.cjs') $source
if ($LASTEXITCODE -ne 0) { throw 'KuroCat integration failed.' }
& $cmake -S "$source/windows" -B $build -G 'Visual Studio 17 2022' -A x64
if ($LASTEXITCODE -ne 0) { throw 'KuroCat CMake configure failed.' }
& $cmake --build $build --config Release
if ($LASTEXITCODE -ne 0) { throw 'KuroCat CMake build failed.' }
$out = Join-Path $PSScriptRoot 'out'
[IO.Directory]::CreateDirectory($out) | Out-Null
Copy-Item -LiteralPath "$build/Release/KuroCat.exe" -Destination "$out/FeiMoKeyboard.exe" -Force
Get-FileHash -LiteralPath "$out/FeiMoKeyboard.exe" -Algorithm SHA256
