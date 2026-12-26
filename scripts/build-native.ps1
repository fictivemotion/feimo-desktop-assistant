param([switch]$SkipCat)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path $PSScriptRoot)
if (-not (Get-Command cmake -ErrorAction SilentlyContinue)) {
  $vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
  $cm = & $vswhere -latest -products '*' -find 'Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin\cmake.exe' | Select-Object -First 1
  if (!$cm) { throw 'Install CMake or Visual Studio C++ build tools with CMake.' }
  $env:Path = (Split-Path $cm) + ';' + $env:Path
}
$targets = [ordered]@{'desktop'='desktop-native'; 'cursor-theme'='desktop-cursor'}
foreach ($name in 'memory','devices','library','notifications','stage','tray') { $targets["desktop/$name"]="desktop-$name" }
foreach ($name in 'ocr','region') { $targets["capture/$name"]="capture-$name" }
foreach ($entry in $targets.GetEnumerator()) {
  $dir = ".native-build/$($entry.Value)-build"
  cmake -G 'Visual Studio 17 2022' -S "native/$($entry.Key)" -B $dir -A x64
  if ($LASTEXITCODE) { throw "Configure failed for $dir" }
  cmake --build $dir --config Release --parallel 4
  if ($LASTEXITCODE) { throw "Compile failed for $dir" }
}
if (!$SkipCat) {
  if ($env:KEYBOARD_SOURCE_ARCHIVE) { & "$PWD/native/keyboard-cat/build.ps1" -Archive $env:KEYBOARD_SOURCE_ARCHIVE }
  else { & "$PWD/native/keyboard-cat/build.ps1" -Download }
}
