# Start the FastAPI backend (:8000) and the Vite frontend (:5173) together on Windows.
# Creates backend\.venv and installs dependencies on the first run.
# Ctrl+C stops both.
$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$Backend = Join-Path $Root "backend"
$Frontend = Join-Path $Root "frontend"
$VenvPython = Join-Path $Backend ".venv\Scripts\python.exe"

function Find-Python {
    $candidates = @()
    if ($env:PYTHON) { $candidates += ,@($env:PYTHON) }
    $candidates += ,@("py", "-3.13"), ,@("py", "-3.12"), ,@("py", "-3.11"), ,@("python")
    foreach ($c in $candidates) {
        $exe = $c[0]
        $extra = @($c | Select-Object -Skip 1)
        if (-not (Get-Command $exe -ErrorAction SilentlyContinue)) { continue }
        & $exe @extra -c "import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)" 2>$null
        if ($LASTEXITCODE -eq 0) { return ,$c }
    }
    return $null
}

if (-not (Test-Path $VenvPython)) {
    $py = Find-Python
    if (-not $py) { throw "Python 3.11+ not found. Set `$env:PYTHON to python.exe 3.11 or newer." }
    $exe = $py[0]
    $extra = @($py | Select-Object -Skip 1)
    Write-Host "Creating backend\.venv with $($py -join ' ')"
    & $exe @extra -m venv (Join-Path $Backend ".venv")
    & $VenvPython -m pip install -q --upgrade pip
    & $VenvPython -m pip install -q -e "$Backend[dev]"
} else {
    & $VenvPython -c "import fastapi, uvicorn, gex_engine" 2>$null
    if ($LASTEXITCODE -ne 0) {
        Write-Host "Installing backend dependencies"
        & $VenvPython -m pip install -q -e "$Backend[dev]"
    }
}

if (-not (Test-Path (Join-Path $Frontend "node_modules"))) {
    Write-Host "Installing frontend dependencies (npm ci)"
    Push-Location $Frontend
    try { npm ci } finally { Pop-Location }
}

$api = Start-Process -FilePath $VenvPython -WorkingDirectory $Backend -NoNewWindow -PassThru `
    -ArgumentList "-m", "uvicorn", "app.main:app", "--reload", "--port", "8000"
$web = Start-Process -FilePath "cmd.exe" -WorkingDirectory $Frontend -NoNewWindow -PassThru `
    -ArgumentList "/c", "npm run dev -- --port 5173 --strictPort"

Write-Host "API:  http://localhost:8000/api/health"
Write-Host "App:  http://localhost:5173   (add ?mock=1 for the in-browser mock data)"
Write-Host "Press Ctrl+C to stop both."

try {
    while (-not $api.HasExited -and -not $web.HasExited) { Start-Sleep -Seconds 1 }
} finally {
    Write-Host "Stopping servers"
    foreach ($p in @($api, $web)) {
        if ($p -and -not $p.HasExited) {
            # /T also stops the child processes (uvicorn reloader worker, node).
            & taskkill.exe /PID $p.Id /T /F 2>$null | Out-Null
        }
    }
}
