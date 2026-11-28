@echo off
chcp 65001 >nul
title Grok Variational 30x 무중단 로컬 서버 (자동 재시작 워치독)
cd /d "%~dp0"

echo ================================================================
echo [Grok Variational 30x] 로컬 서버 상태를 확인합니다...
echo ================================================================

powershell -NoProfile -Command "try { $null = Invoke-WebRequest -Uri 'http://localhost:3000/api/desk/state' -UseBasicParsing -TimeoutSec 2; exit 0 } catch { exit 1 }"
if %ERRORLEVEL% EQU 0 (
    echo 이미 로컬 서버(http://localhost:3000)가 실행 중입니다! 대시보드를 엽니다...
    start "" "http://localhost:3000"
    timeout /t 2 >nul
    exit /b 0
)

echo 무중단 자동 재시작 모드로 로컬 서버를 시작합니다 (http://localhost:3000)...
start "" powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 2; Start-Process 'http://localhost:3000'"

:RESTART_LOOP
echo [%DATE% %TIME%] node server.js 시작...
node server.js
echo [%DATE% %TIME%] 서버 프로세스 종료 감지 (코드 %ERRORLEVEL%) — 2초 후 자동 재시작합니다...
timeout /t 2 /nobreak >nul
goto RESTART_LOOP
