@echo off
setlocal
cd /d "%~dp0"
if /I "%~1"=="stop" (
  node tools\serve.mjs stop
  exit /b
)
if /I "%~1"=="bench" (
  docker build --platform linux/amd64 --tag blood-playground:wrk --file tools\wrk.Dockerfile . || exit /b 1
  node tools\bench.mjs || exit /b 1
  exit /b 0
)
if /I "%~1"=="serve" goto serve
if not exist ".local" mkdir ".local" || exit /b 1
if not exist "node_modules\esbuild\package.json" (
  call npm ci --ignore-scripts --no-audit --no-fund || exit /b 1
)
call blood.cmd pkg fetch || exit /b 1
call blood.cmd --frozen build firn --target wasm32 --emit cdylib --release -o web/ride.wasm || exit /b 1
call blood.cmd --frozen build pool --target wasm32 --emit cdylib --release --opt 3 -o web/pool.wasm || exit /b 1
call blood.cmd --frozen build playground --target wasm32 --emit cdylib --release --opt s -o .local/pulse.wasm || exit /b 1
call blood.cmd --frozen build playground.main --release --opt 3 -o .local/site || exit /b 1
call npm run build || exit /b 1
node tools\offline.mjs || exit /b 1
if /I "%~1"=="build" exit /b 0
:serve
node tools\serve.mjs || exit /b 1
if "%~1"=="" start "" "http://127.0.0.1:8787/"
exit /b 0
