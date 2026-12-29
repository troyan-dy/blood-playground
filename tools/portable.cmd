@echo off
setlocal
cd /d "%~dp0"
set "NAME=blood-playground-portable"
if /I "%~1"=="stop" (
    for /f "delims=" %%i in ('docker ps -q --filter "label=blood.playground.archive=1" --filter "name=^/%NAME%$"') do docker stop %%i
    exit /b
)
docker run --rm --detach --name "%NAME%" --label blood.playground.archive=1 --publish 127.0.0.1:8788:8787 --env PLAYGROUND_DOCKER=1 --workdir /app --read-only --cap-drop=ALL --user 65534:65534 --mount "type=bind,source=%~dp0server-linux-x64,target=/app/site,readonly" --mount "type=bind,source=%~dp0web,target=/app/web,readonly" debian:trixie-slim /app/site || exit /b 1
curl.exe -fsS --retry 6 --retry-all-errors --retry-delay 1 --max-time 3 http://127.0.0.1:8788/health || exit /b 1
echo.
echo Blood Playground   http://127.0.0.1:8788/
echo To stop, run: launch.cmd stop
if "%~1"=="" start "" "http://127.0.0.1:8788/"
exit /b 0
