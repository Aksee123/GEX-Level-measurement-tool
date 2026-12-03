# Start the FastAPI backend (:8000) and the Vite frontend (:5173) together on Windows.
# Works in Windows PowerShell 5.1 and PowerShell 7.
#
#   powershell -ExecutionPolicy Bypass -File scripts\dev.ps1
#
# Creates backend\.venv and installs dependencies on the first run.
# Waits until the API answers before it says the app is ready.
# Ctrl+C stops both servers.
#
# Note: native programs (py, python, pip, npm) are never run with their stderr
# redirected into PowerShell. In Windows PowerShell 5.1 that turns any stderr
# line into an error, which stopped the old script before the API started.

$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$Backend = Join-Path $Root "backend"
$Frontend = Join-Path $Root "frontend"
$VenvPython = Join-Path $Backend ".venv\Scripts\python.exe"
$ApiHealth = "http://127.0.0.1:8000/api/health"

# Run a native program, wait, return its exit code. Output goes to temp files, not to PowerShell streams.
function Invoke-Quiet([string]$Exe, [string[]]$ArgList) {
    $out = [System.IO.Path]::GetTempFileName()
    $err = [System.IO.Path]::GetTempFileName()
    try {
        $p = Start-Process -FilePath $Exe -ArgumentList $ArgList -NoNewWindow -Wait -PassThru `
            -RedirectStandardOutput $out -RedirectStandardError $err
        return $p.ExitCode
    } catch {
        return 9999
    } finally {
        Remove-Item $out, $err -ErrorAction SilentlyContinue
    }
}

# Run a native program in this console and stop the script if it fails.
function Invoke-Checked([string]$Exe, [string[]]$ArgList, [string]$What) {
    $p = Start-Process -FilePath $Exe -ArgumentList $ArgList -NoNewWindow -Wait -PassThru
    if ($p.ExitCode -ne 0) { throw "$What failed (exit code $($p.ExitCode))." }
}

function Find-Python {
    $candidates = @()
    if ($env:PYTHON) { $candidates += ,@($env:PYTHON) }
    $candidates += ,@("py", "-3.13"), ,@("py", "-3.12"), ,@("py", "-3.11"), ,@("py", "-3"), ,@("python"), ,@("python3")
    $check = "-c", "`"import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)`""
    foreach ($c in $candidates) {
        $cmd = Get-Command $c[0] -ErrorAction SilentlyContinue
        if (-not $cmd) { continue }
        $extra = @($c | Select-Object -Skip 1)
        if ((Invoke-Quiet $cmd.Source ($extra + $check)) -eq 0) { return ,(@($cmd.Source) + $extra) }
    }
    return $null
}

# ---- Backend environment ---------------------------------------------------
if (-not (Test-Path $VenvPython)) {
    $py = Find-Python
    if (-not $py) {
        throw "Python 3.11 or newer was not found. Install it from python.org (tick 'Add to PATH'), or set `$env:PYTHON to the full path of python.exe."
    }
    $exe = $py[0]
    $extra = @($py | Select-Object -Skip 1)
    Write-Host "Creating backend\.venv with $($py -join ' ')"
    Invoke-Checked $exe ($extra + @("-m", "venv", "`"$(Join-Path $Backend '.venv')`"")) "Creating the virtual environment"
    Invoke-Checked $VenvPython @("-m", "pip", "install", "-q", "--upgrade", "pip") "Upgrading pip"
    Invoke-Checked $VenvPython @("-m", "pip", "install", "-q", "-e", "`"$Backend[dev]`"") "Installing backend dependencies"
} elseif ((Invoke-Quiet $VenvPython @("-c", "`"import fastapi, uvicorn, numpy, gex_engine, app`"")) -ne 0) {
    Write-Host "Installing backend dependencies"
    Invoke-Checked $VenvPython @("-m", "pip", "install", "-q", "-e", "`"$Backend[dev]`"") "Installing backend dependencies"
}

# ---- Frontend dependencies ----------------------------------------------------
if (-not (Test-Path (Join-Path $Frontend "node_modules"))) {
    Write-Host "Installing frontend dependencies (npm ci)"
    $p = Start-Process -FilePath "cmd.exe" -ArgumentList "/c", "npm ci" -WorkingDirectory $Frontend -NoNewWindow -Wait -PassThru
    if ($p.ExitCode -ne 0) { throw "npm ci failed (exit code $($p.ExitCode)). Node.js 20.19+ or 22.12+ is required." }
}

# ---- Start both servers -------------------------------------------------------
$api = Start-Process -FilePath $VenvPython -WorkingDirectory $Backend -NoNewWindow -PassThru `
    -ArgumentList "-m", "uvicorn", "app.main:app", "--reload", "--host", "127.0.0.1", "--port", "8000"
$web = $null

try {
    # Wait for the API (up to 60 s). If it dies, say so clearly instead of starting a UI with no data.
    Write-Host "Waiting for the API on $ApiHealth ..."
    $ready = $false
    for ($i = 0; $i -lt 60; $i++) {
        if ($api.HasExited) { break }
        try {
            $r = Invoke-WebRequest -Uri $ApiHealth -UseBasicParsing -TimeoutSec 2
            if ($r.StatusCode -eq 200) { $ready = $true; break }
        } catch { Start-Sleep -Seconds 1 }
    }
    if (-not $ready) {
        throw "The Python API did not start. Read the error printed above (port 8000 busy? missing package?). Then run scripts\dev.ps1 again."
    }
    Write-Host "API is up."

    $web = Start-Process -FilePath "cmd.exe" -WorkingDirectory $Frontend -NoNewWindow -PassThru `
        -ArgumentList "/c", "npm run dev -- --port 5173 --strictPort"

    Write-Host ""
    Write-Host "App:  http://localhost:5173   (add ?mock=1 for in-browser mock data)"
    Write-Host "API:  $ApiHealth"
    Write-Host "Press Ctrl+C to stop both."

    while (-not $api.HasExited -and -not $web.HasExited) { Start-Sleep -Seconds 1 }
    if ($api.HasExited) { Write-Host "The API stopped. Stopping the frontend too." }
} finally {
    Write-Host "Stopping servers"
    foreach ($p in @($api, $web)) {
        if ($p -and -not $p.HasExited) {
            # /T also stops child processes (uvicorn reload worker, node).
            Start-Process -FilePath "taskkill.exe" -ArgumentList "/PID", $p.Id, "/T", "/F" -NoNewWindow -Wait | Out-Null
        }
    }
}
