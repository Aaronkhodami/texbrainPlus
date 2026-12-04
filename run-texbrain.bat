@echo off
setlocal EnableExtensions

cd /d "%~dp0"
title TeXbrain Local

set "NO_OPEN=0"
if not defined ENGINE set "ENGINE=pdf"
if not defined PORT set "PORT=7333"

:parse_args
if "%~1"=="" goto :args_done
if /i "%~1"=="--no-open" (
    set "NO_OPEN=1"
    shift
    goto :parse_args
)
if /i "%~1"=="pdf" (
    set "ENGINE=pdf"
    shift
    goto :parse_args
)
if /i "%~1"=="pdflatex" (
    set "ENGINE=pdf"
    shift
    goto :parse_args
)
if /i "%~1"=="xelatex" (
    set "ENGINE=xelatex"
    shift
    goto :parse_args
)
if /i "%~1"=="lualatex" (
    set "ENGINE=lualatex"
    shift
    goto :parse_args
)
if /i "%~1"=="--diag" (
    set "DIAG=1"
    shift
    goto :parse_args
)
if /i "%~1"=="--repair" (
    echo [INFO] Wiping node_modules for a clean reinstall...
    if exist node_modules rmdir /s /q node_modules
    shift
    goto :parse_args
)
if /i "%~1"=="--help" goto :usage
if /i "%~1"=="-h" goto :usage
if "%~1"=="/?" goto :usage

echo [ERROR] Unknown option: %~1
echo.
goto :usage

:args_done
where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Node.js was not found on PATH.
    echo Please install Node.js 20 or newer from https://nodejs.org/
    pause
    exit /b 1
)

if "%DIAG%"=="1" call :diagnose

call :check_deps
if errorlevel 1 (
    echo [INFO] Dependencies missing or broken: %DEP_PROBLEM%
    echo [INFO] Repairing node_modules ^(one-time, may take a minute^)...
    if exist "node_modules\@rollup" rmdir /s /q "node_modules\@rollup" >nul 2>nul
    call :install_deps
    if errorlevel 1 (
        echo [ERROR] Failed to install dependencies. Check your network, then run: %~nx0 --repair
        pause
        exit /b 1
    )
    call :check_deps
    if errorlevel 1 (
        echo [ERROR] Still broken after install: %DEP_PROBLEM%
        echo         Try: %~nx0 --repair   ^(wipes node_modules and reinstalls^)
        pause
        exit /b 1
    )
)

echo ============================================================
echo   TeXbrain Local
echo   Editor:         http://127.0.0.1:5173/editor
echo   Compile server: http://127.0.0.1:%PORT% (engine: %ENGINE%)
echo   Browser tip:    Use Chrome or Edge to save to disk. Brave needs
echo                   brave://flags/#file-system-access-api = Enabled
echo   Stop:           Press Ctrl+C
echo ============================================================

set "TEX_BIN=%ENGINE%"
if /i "%ENGINE%"=="pdf" set "TEX_BIN=pdflatex"

where "%TEX_BIN%" >nul 2>nul
if errorlevel 1 (
    echo [WARN] "%TEX_BIN%" was not found on PATH.
    echo        TeXbrain will fall back to the in-browser compiler.
) else (
    where synctex >nul 2>nul
    if errorlevel 1 (
        echo [NOTE] Local TeX found, but "synctex" is not on PATH -- run "tlmgr install synctex" for click-to-source.
    )
)
echo.

if not "%NO_OPEN%"=="1" (
    start "" /b node -e "const u='http://127.0.0.1:5173/editor';(async()=>{for(let i=0;i<50;i++){await new Promise(r=>setTimeout(r,400));try{const r=await fetch(u);if(r.ok){const fs=require('fs'),cp=require('child_process'),e=process.env;const c=[e['ProgramFiles(x86)']+'\\Microsoft\\Edge\\Application\\msedge.exe',e.ProgramFiles+'\\Google\\Chrome\\Application\\chrome.exe',e['ProgramFiles(x86)']+'\\Google\\Chrome\\Application\\chrome.exe',e.LOCALAPPDATA+'\\Google\\Chrome\\Application\\chrome.exe'].find(p=>fs.existsSync(p));if(c)cp.spawn(c,[u],{detached:true,stdio:'ignore'}).unref();else cp.spawn('cmd',['/c','start','',u],{detached:true,stdio:'ignore'}).unref();break}}catch{}}})()"
)

node local-compile/dev-all.mjs
if errorlevel 1 (
    echo.
    echo [ERROR] TeXbrain exited with an error.
    pause
    exit /b 1
)
exit /b 0

:check_deps
rem Verifies every dependency is present AND that native binaries (rollup/esbuild) actually load.
set "DEP_PROBLEM="
for /f "usebackq delims=" %%L in (`node -e "const fs=require('fs'),p=require('./package.json');const m=Object.keys({...p.dependencies,...p.devDependencies}).filter(d=>!fs.existsSync('node_modules/'+d+'/package.json'));if(m.length){console.log('missing '+m.join(', '));process.exit()}try{require('./node_modules/rollup/dist/native.js')}catch(e){console.log('rollup native binary: '+String(e.message).split('\n')[0]);process.exit()}try{require('./node_modules/esbuild')}catch(e){console.log('esbuild: '+String(e.message).split('\n')[0])}" 2^>^&1`) do set "DEP_PROBLEM=%%L"
if defined DEP_PROBLEM exit /b 1
exit /b 0

:install_deps
where pnpm >nul 2>nul
if not errorlevel 1 (
    call pnpm install --config.node-linker=hoisted --config.confirm-modules-dir=false
) else (
    call npx --yes pnpm@9 install --config.node-linker=hoisted --config.confirm-modules-dir=false
)
exit /b %errorlevel%

:diagnose
echo ---------------- Diagnostics ----------------
echo Folder:  %CD%
for /f "delims=" %%V in ('node -v') do echo Node:    %%V
where pnpm >nul 2>nul && (for /f "delims=" %%V in ('pnpm -v') do echo pnpm:    %%V) || echo pnpm:    not installed ^(will use npx pnpm@9^)
where pdflatex >nul 2>nul && (echo pdflatex: found) || echo pdflatex: NOT on PATH
where xelatex  >nul 2>nul && (echo xelatex:  found) || echo xelatex:  NOT on PATH
where lualatex >nul 2>nul && (echo lualatex: found) || echo lualatex: NOT on PATH
where synctex  >nul 2>nul && (echo synctex:  found) || echo synctex:  NOT on PATH
call :check_deps
if errorlevel 1 (echo Deps:    BROKEN - %DEP_PROBLEM%) else (echo Deps:    OK)
for %%P in (5173 %PORT%) do (
    netstat -ano | findstr /r /c:":%%P .*LISTENING" >nul && echo Port %%P: IN USE ^(another instance running?^) || echo Port %%P: free
)
echo ---------------------------------------------
echo.
exit /b 0

:usage
echo Usage: %~nx0 [pdf^|xelatex^|lualatex] [--no-open] [--diag] [--repair]
echo.
echo   --diag      Print environment/dependency/port diagnostics before starting
echo   --repair    Delete node_modules and reinstall from scratch
echo.
echo Examples:
echo   %~nx0                  Start TeXbrain (pdfLaTeX) and open browser
echo   %~nx0 xelatex          Start TeXbrain using XeLaTeX
echo   %~nx0 lualatex         Start TeXbrain using LuaLaTeX
echo   %~nx0 --no-open        Start servers without opening a browser tab
exit /b 0
