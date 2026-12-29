@echo off
setlocal
set "IMAGE=blood-playground:0.0.26"
docker image inspect "%IMAGE%" >nul 2>&1
if errorlevel 1 (
    if not exist "%~dp0blood-0.0.26.tar.gz" (
        curl.exe -fLsS --retry 4 --connect-timeout 20 "https://github.com/anomalyco/blood/releases/download/v0.0.26/blood-0.0.26-linux-x86_64.tar.gz" -o "%~dp0blood-0.0.26.tar.gz" --remove-on-error || exit /b 1
    )
    docker build --platform linux/amd64 -t "%IMAGE%" "%~dp0." || exit /b 1
)
set "SDK=%IMAGE%-sdk"
docker image inspect "%SDK%" >nul 2>&1
if errorlevel 1 docker build --platform linux/amd64 -t "%SDK%" -f "%~dp0tools\sdk.Dockerfile" "%~dp0." || exit /b 1
docker run --rm -i --mount "type=bind,source=%~dp0.,target=/workspace" --mount "type=volume,source=blood-playground-cache,target=/root/.cache/blood" "%SDK%" %*
exit /b %errorlevel%
