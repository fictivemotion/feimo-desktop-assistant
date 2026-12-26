@echo off
setlocal
set "VC=%ProgramFiles(x86)%\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
if not defined VSCMD_VER call "%VC%" >nul
if errorlevel 1 exit /B 1
set "OUT=%~dp0..\..\.native-build\desktop-cursor-build\Release"
if not exist "%OUT%" mkdir "%OUT%"
pushd "%OUT%"
cl /nologo /MT /O2 /std:c++17 /EHsc /utf-8 /W4 /DNDEBUG "%~dp0pointer.cpp" /Fe:FeimoPointer.exe /link /DYNAMICBASE /NXCOMPAT user32.lib gdi32.lib advapi32.lib
set "ERR=%ERRORLEVEL%"
popd
exit /B %ERR%