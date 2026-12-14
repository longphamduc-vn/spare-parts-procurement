<#
==============================================================================
 Ops Platform - Unified Runner & Setup Script (Windows / PowerShell)
 Usage:
   .\run.ps1 [start]          Start all 5 services locally (auto-setups if needed)
   .\run.ps1 start -Profile real   Real EMS and SSO (default: sample = ems-simulation + seed data)
   .\run.ps1 setup            Run environment & dependency setup only
   .\run.ps1 docker [args]    Run with Docker Compose (default: up --build)
   .\run.ps1 help             Show this help message
==============================================================================
#>

[CmdletBinding()]
param(
    [Parameter(Position = 0)]
    [string]$Command = "start",
    # Data profile: sample (ems-simulation, seed data) or real (real EMS / SSO). Default: OPS_PROFILE
    # in .env, else sample. ($Profile itself is a PowerShell automatic variable, hence the alias.)
    [Alias("Profile")]
    [ValidateSet("", "sample", "real")]
    [string]$DataProfile = "",
    [switch]$Docker,
    [switch]$NoBrowser,
    [switch]$SkipNpm,
    [switch]$SkipPython,
    [switch]$ForceReinstall,
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$ExtraArgs
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $ScriptDir

# True when a frontend's packages must be (re)installed: no node_modules yet, or package.json /
# package-lock.json changed after the last npm install (npm writes node_modules\.package-lock.json).
# A pull that adds a package (e.g. jspreadsheet-ce) is then installed, not only a fresh clone.
function Test-NpmStale([string]$Dir) {
    $stamp = Join-Path $Dir "node_modules\.package-lock.json"
    if (-not (Test-Path $stamp)) { return $true }
    $installed = (Get-Item $stamp).LastWriteTimeUtc
    foreach ($f in @("package.json", "package-lock.json")) {
        $path = Join-Path $Dir $f
        if ((Test-Path $path) -and ((Get-Item $path).LastWriteTimeUtc -gt $installed)) { return $true }
    }
    return $false
}

# True when a backend's venv must be (re)installed: no venv yet, or pyproject.toml changed after the
# last successful pip install (stamp .venv\.installed). An import check alone misses a new dependency
# (e.g. Pillow) of a package that is already installed.
function Test-PythonStale([string]$Dir) {
    $stamp = Join-Path $Dir ".venv\.installed"
    if (-not (Test-Path (Join-Path $Dir ".venv\Scripts\python.exe")) -or -not (Test-Path $stamp)) { return $true }
    $pyproject = Join-Path $Dir "pyproject.toml"
    return (Test-Path $pyproject) -and ((Get-Item $pyproject).LastWriteTimeUtc -gt (Get-Item $stamp).LastWriteTimeUtc)
}

function Show-Help {
    Write-Host "Ops Platform - Unified Runner" -ForegroundColor Cyan
    Write-Host ""
    Write-Host "Usage:"
    Write-Host "  .\run.ps1 [start]        Start all 5 services locally (auto-setups if needed)"
    Write-Host "      -Profile sample      ems-simulation (EMS + SSO) and sample seed data; own DB files (default)"
    Write-Host "      -Profile real        real EMS and SSO; settings of .env.real on top of .env"
    Write-Host "  .\run.ps1 setup          Run environment & dependency setup only"
    Write-Host "  .\run.ps1 docker [args]  Run via Docker Compose (default: up --build)"
    Write-Host "  .\run.ps1 help           Show this help message"
}

function Invoke-Setup {
    Write-Host ""
    Write-Host "================================================================" -ForegroundColor Cyan
    Write-Host "     OPS PLATFORM - AUTOMATED ENVIRONMENT SETUP (WINDOWS)       " -ForegroundColor Cyan
    Write-Host "================================================================" -ForegroundColor Cyan
    Write-Host "Project directory: $ScriptDir" -ForegroundColor DarkGray
    Write-Host ""

    # ------------------------------------------------------------------------------
    # 1. Detect Node.js & npm paths
    # ------------------------------------------------------------------------------
    Write-Host "[1/5] Checking Node.js & npm environment..." -ForegroundColor Yellow

    $nodePaths = @(
        "C:\Program Files\nodejs",
        "C:\Program Files (x86)\nodejs",
        "$env:LOCALAPPDATA\Programs\nodejs",
        "$env:APPDATA\npm"
    )
    foreach ($np in $nodePaths) {
        if ((Test-Path $np) -and ($env:Path -notlike "*$np*")) {
            $env:Path = "$np;$env:Path"
        }
    }

    $nodeCmd = Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -First 1
    $npmCmd = Get-Command npm.cmd -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -First 1

    if (-not $nodeCmd) {
        Write-Host "  [!] WARNING: node.exe not found in PATH." -ForegroundColor Red
        Write-Host "      Please install Node.js LTS (>= 18) from: https://nodejs.org/" -ForegroundColor Red
        exit 1
    }

    $nodeVer = & $nodeCmd -v
    Write-Host "  [OK] Node.js: $nodeVer ($nodeCmd)" -ForegroundColor Green
    if ($npmCmd) {
        $npmVer = & $npmCmd -v
        Write-Host "  [OK] npm:     v$npmVer ($npmCmd)" -ForegroundColor Green
    } else {
        Write-Host "  [!] WARNING: npm.cmd not found." -ForegroundColor Red
        exit 1
    }

    # ------------------------------------------------------------------------------
    # 2. Detect compatible Python version (Recommended 3.11 - 3.13)
    # ------------------------------------------------------------------------------
    Write-Host "`n[2/5] Checking Python environment..." -ForegroundColor Yellow

    $pythonCmd = $null
    $pythonBaseArgs = @()

    # Check via py launcher
    $pyLauncher = Get-Command py.exe -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -First 1
    if ($pyLauncher) {
        $availPy = & $pyLauncher --list 2>&1 | Out-String
        if ($availPy -match "-3\.12") {
            $pythonCmd = $pyLauncher
            $pythonBaseArgs = @("-3.12")
        } elseif ($availPy -match "-3\.11") {
            $pythonCmd = $pyLauncher
            $pythonBaseArgs = @("-3.11")
        } elseif ($availPy -match "-3\.13") {
            $pythonCmd = $pyLauncher
            $pythonBaseArgs = @("-3.13")
        }
    }

    # Check default directories if preferred version is not detected yet
    if (-not $pythonCmd) {
        $candidates = @(
            "C:\Users\$env:USERNAME\AppData\Local\Programs\Python\Python312\python.exe",
            "C:\Users\$env:USERNAME\AppData\Local\Programs\Python\Python311\python.exe",
            "C:\Program Files\Python312\python.exe",
            "C:\Program Files\Python311\python.exe"
        )
        foreach ($cand in $candidates) {
            if (Test-Path $cand) {
                $pythonCmd = $cand
                $pythonBaseArgs = @()
                break
            }
        }
    }

    # Check python directly in PATH
    if (-not $pythonCmd) {
        $directPy = Get-Command python.exe -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -First 1
        if ($directPy) {
            $pythonCmd = $directPy
            $pythonBaseArgs = @()
        }
    }

    if (-not $pythonCmd) {
        Write-Host "  [!] Python 3.11 or 3.12 not found on the system!" -ForegroundColor Red
        $installer = Get-ChildItem -Path "D:\Installers\Packages\Dev\Python 3.12*.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($installer) {
            Write-Host "  [+] Found offline installer at: $($installer.FullName)" -ForegroundColor Cyan
            Write-Host "  [+] Installing Python 3.12 automatically..." -ForegroundColor Cyan
            Start-Process -FilePath $installer.FullName -ArgumentList "/quiet InstallAllUsers=0 PrependPath=1 Include_test=0" -Wait
            $pyTarget = "C:\Users\$env:USERNAME\AppData\Local\Programs\Python\Python312\python.exe"
            if (Test-Path $pyTarget) {
                Write-Host "  [OK] Python 3.12 installed successfully!" -ForegroundColor Green
                $pythonCmd = $pyTarget
                $pythonBaseArgs = @()
            }
        }
    }

    if (-not $pythonCmd) {
        Write-Host "  [ERROR] Please install Python (3.11 or 3.12) to continue." -ForegroundColor Red
        exit 1
    }

    $pyVer = & $pythonCmd @pythonBaseArgs --version 2>&1
    Write-Host "  [OK] Python interpreter: $pyVer ($pythonCmd $($pythonBaseArgs -join ' '))" -ForegroundColor Green

    # ------------------------------------------------------------------------------
    # 3. Create .env configuration file if it does not exist
    # ------------------------------------------------------------------------------
    Write-Host "`n[3/5] Checking environment configuration (.env)..." -ForegroundColor Yellow

    $envFile = Join-Path $ScriptDir ".env"
    $envExample = Join-Path $ScriptDir ".env.example"

    if (-not (Test-Path $envFile)) {
        if (Test-Path $envExample) {
            Copy-Item $envExample $envFile
            Write-Host "  [OK] Created .env file from .env.example template." -ForegroundColor Green
        } else {
            Write-Host "  [!] WARNING: .env.example not found to create .env!" -ForegroundColor Yellow
        }
    } else {
        Write-Host "  [OK] .env file already exists." -ForegroundColor Green
    }

    if (-not (Test-Path "logs")) {
        New-Item -ItemType Directory -Path "logs" -Force | Out-Null
        Write-Host "  [OK] Created logs/ directory." -ForegroundColor Green
    }

    # ------------------------------------------------------------------------------
    # 4. Install Backend Services (Python Virtual Environments)
    # ------------------------------------------------------------------------------
    if (-not $SkipPython) {
        Write-Host "`n[4/5] Setting up virtual environments and Backend packages..." -ForegroundColor Yellow

        # Creates the venv if needed, then verifies the package actually imports.
        # A venv folder alone is not proof of a good install: an interrupted pip run
        # leaves an empty venv behind, which later runs would otherwise skip.
        # $Shared: local packages of packages/ the service needs (installed first, editable), as
        # "<folder>|<module>" (e.g. "ems-auth|ems_auth"). They are not on a package index.
        function Install-PythonService([string]$Name, [string]$Dir, [string]$Module, [string[]]$Shared = @()) {
            $venv = Join-Path $Dir ".venv"
            $py = Join-Path $venv "Scripts\python.exe"
            Write-Host "  -> Configuring: services/backend/$Name" -ForegroundColor Cyan

            if ($ForceReinstall -and (Test-Path $venv)) {
                Remove-Item -Recurse -Force $venv
            }
            if (-not (Test-Path $py)) {
                Write-Host "     Creating virtualenv at $venv..." -ForegroundColor DarkGray
                & $pythonCmd @pythonBaseArgs -m venv $venv
                if ($LASTEXITCODE -ne 0) { throw "Failed to create virtualenv for $Name." }
            }

            $modules = @($Module) + @($Shared | ForEach-Object { ($_ -split '\|')[1] })
            $importAll = ($modules | ForEach-Object { "import $_" }) -join "; "
            # A failed import prints to stderr, which ErrorActionPreference=Stop would turn into a
            # terminating error in PowerShell 5.1: check with Continue.
            $previous = $ErrorActionPreference
            $ErrorActionPreference = "Continue"
            & $py -c $importAll 2>&1 | Out-Null
            $importExit = $LASTEXITCODE
            $ErrorActionPreference = $previous
            $stampFile = Join-Path $venv ".installed"
            if ($importExit -eq 0 -and -not (Test-PythonStale $Dir)) {
                Write-Host "     Virtualenv already set up." -ForegroundColor DarkGray
            } else {
                Write-Host "     Upgrading pip & installing $Name..." -ForegroundColor DarkGray
                & $py -m pip install --upgrade pip --quiet
                foreach ($pkg in $Shared) {
                    $pkgDir = Join-Path $ScriptDir ("packages\" + ($pkg -split '\|')[0])
                    & $py -m pip install --default-timeout=100 -e $pkgDir --quiet
                    if ($LASTEXITCODE -ne 0) { throw "pip install failed for $pkgDir (needed by $Name)." }
                }
                & $py -m pip install --default-timeout=100 -e $Dir --quiet
                if ($LASTEXITCODE -ne 0) {
                    throw "pip install failed for $Name. Check your network connection and re-run setup."
                }
                & $py -c $importAll
                if ($LASTEXITCODE -ne 0) { throw "$Name installed but '$($modules -join ', ')' still cannot be imported." }
                Set-Content -Path $stampFile -Value (Get-Date -Format o) -Encoding ascii
            }
            Write-Host "  [OK] $Name is ready!" -ForegroundColor Green
        }

        # 4.1 EMS Simulation
        Install-PythonService "ems-simulation" (Join-Path $ScriptDir "services\backend\ems-simulation") "ems_sim"

        # 4.2 Opsflow Engine
        Install-PythonService "ops-workflow" (Join-Path $ScriptDir "services\backend\ops-workflow") "opsflow.cli" @("ems-auth|ems_auth")

        # 4.3 Procurement API
        Install-PythonService "procurement-api" (Join-Path $ScriptDir "services\backend\procurement-api") "procurement_api.cli" @("ems-auth|ems_auth")
    } else {
        Write-Host "`n[4/5] Skipping Backend setup (--SkipPython)." -ForegroundColor DarkGray
    }

    # ------------------------------------------------------------------------------
    # 5. Install Frontend Services (npm dependencies)
    # ------------------------------------------------------------------------------
    if (-not $SkipNpm) {
        Write-Host "`n[5/5] Installing Frontend dependencies..." -ForegroundColor Yellow

        # 5.1 Ops Portal
        $portalDir = Join-Path $ScriptDir "services\frontend\ops-portal"
        Write-Host "  -> Installing: services/frontend/ops-portal" -ForegroundColor Cyan
        if ($ForceReinstall -or (Test-NpmStale $portalDir)) {
            Push-Location $portalDir
            & $npmCmd install --no-audit --no-fund
            if ($LASTEXITCODE -ne 0) { Pop-Location; throw "npm install failed in ops-portal." }
            Pop-Location
        }
        Write-Host "  [OK] ops-portal is ready!" -ForegroundColor Green

        # 5.2 Procurement Web
        $procDir = Join-Path $ScriptDir "services\frontend\procurement-web"
        Write-Host "  -> Installing: services/frontend/procurement-web" -ForegroundColor Cyan
        if ($ForceReinstall -or (Test-NpmStale $procDir)) {
            Push-Location $procDir
            & $npmCmd install --no-audit --no-fund
            if ($LASTEXITCODE -ne 0) { Pop-Location; throw "npm install failed in procurement-web." }
            Pop-Location
        }
        Write-Host "  [OK] procurement-web is ready!" -ForegroundColor Green
    } else {
        Write-Host "`n[5/5] Skipping Frontend setup (--SkipNpm)." -ForegroundColor DarkGray
    }

    # ------------------------------------------------------------------------------
    # Complete
    # ------------------------------------------------------------------------------
    Write-Host ""
    Write-Host "================================================================" -ForegroundColor Green
    Write-Host "               SETUP COMPLETED SUCCESSFULLY!                    " -ForegroundColor Green
    Write-Host "================================================================" -ForegroundColor Green
    Write-Host "To start all 5 services of the system:" -ForegroundColor White
    Write-Host "  Option 1: Double-click on file: start.bat" -ForegroundColor Cyan
    Write-Host "  Option 2: Open PowerShell and run: .\start.ps1" -ForegroundColor Cyan
    Write-Host "  Option 3 (Linux / macOS / WSL):    ./start.sh" -ForegroundColor Cyan
    Write-Host "================================================================" -ForegroundColor Green
    Write-Host ""
}

function Invoke-Start {
    Write-Host ""
    Write-Host "  ___             _____ _                 " -ForegroundColor Cyan
    Write-Host " / _ \ _ __  ___ |  ___| | _____      __ " -ForegroundColor Cyan
    Write-Host "| | | | '_ \/ __|| |_  | |/ _ \ \ /\ / / " -ForegroundColor Cyan
    Write-Host "| |_| | |_) \__ \|  _| | | (_) \ V  V /  " -ForegroundColor Cyan
    Write-Host " \___/| .__/|___/|_|   |_|\___/ \_/\_/   " -ForegroundColor Cyan
    Write-Host "      |_|                                " -ForegroundColor Cyan
    Write-Host ""
    Write-Host "================================================================" -ForegroundColor White
    Write-Host "       OPS PLATFORM - STARTING ALL 5 PROJECT SERVICES           " -ForegroundColor White
    Write-Host "================================================================" -ForegroundColor White

    # 1. Automatically add Node.js paths if not present in PATH
    $nodePaths = @(
        "C:\Program Files\nodejs",
        "C:\Program Files (x86)\nodejs",
        "$env:LOCALAPPDATA\Programs\nodejs",
        "$env:APPDATA\npm"
    )
    foreach ($np in $nodePaths) {
        if ((Test-Path $np) -and ($env:Path -notlike "*$np*")) {
            $env:Path = "$np;$env:Path"
        }
    }

    # 2. Load configuration: .env, then .env.<profile> (sample / real) on top of it.
    function Import-EnvFile([string]$Name) {
        $path = Join-Path $ScriptDir $Name
        if (-not (Test-Path $path)) { return $false }
        Write-Host "[INFO] Loading configuration from $Name..." -ForegroundColor DarkGray
        Get-Content $path | ForEach-Object {
            $line = $_.Trim()
            if ($line -and -not $line.StartsWith("#") -and ($line -match "^(?<key>[A-Za-z_][A-Za-z0-9_]*)=(?<val>.*)$")) {
                $key = $Matches.key
                $val = $Matches.val.Trim().Trim('"').Trim("'")
                [System.Environment]::SetEnvironmentVariable($key, $val, [System.EnvironmentVariableTarget]::Process)
            }
        }
        return $true
    }
    Import-EnvFile ".env" | Out-Null
    $dataProfile = if ($DataProfile) { $DataProfile } elseif ($env:OPS_PROFILE) { $env:OPS_PROFILE.ToLower() } else { "sample" }
    if ($dataProfile -notin @("sample", "real")) { throw "OPS_PROFILE must be sample or real, got '$dataProfile'." }
    $overlay = Import-EnvFile ".env.$dataProfile"
    if ($dataProfile -eq "real" -and -not $overlay) {
        Write-Host "[WARNING] .env.real not found: the real profile uses the hosts in .env (copy .env.real.example)." -ForegroundColor Yellow
    }
    $isSample = $dataProfile -eq "sample"
    # Every profile has its own database files: sample data never mixes with real data.
    $dbSuffix = if ($isSample) { "-sample" } else { "" }
    $dbRoot = $ScriptDir.Replace('\', '/')
    $env:PROCUREMENT_API_PROFILE = $dataProfile
    Write-Host "[INFO] Data profile: $($dataProfile.ToUpper())" -ForegroundColor $(if ($isSample) { "Magenta" } else { "Green" })

    $emsPort = if ($env:EMS_SIM_PORT) { $env:EMS_SIM_PORT } else { "9000" }
    $enginePort = if ($env:OPSFLOW_PORT) { $env:OPSFLOW_PORT } else { "8000" }
    $procApiPort = if ($env:PROCUREMENT_API_PORT) { $env:PROCUREMENT_API_PORT } else { "8100" }
    $portalPort = if ($env:OPS_PORTAL_PORT) { $env:OPS_PORTAL_PORT } else { "5174" }
    $procPort = if ($env:PROCUREMENT_WEB_PORT) { $env:PROCUREMENT_WEB_PORT } else { "5173" }

    # Service paths
    $emsDir = Join-Path $ScriptDir "services\backend\ems-simulation"
    $emsVenvPy = Join-Path $emsDir ".venv\Scripts\python.exe"

    $engineDir = Join-Path $ScriptDir "services\backend\ops-workflow"
    $engineVenvPy = Join-Path $engineDir ".venv\Scripts\python.exe"

    $procApiDir = Join-Path $ScriptDir "services\backend\procurement-api"
    $procApiVenvPy = Join-Path $procApiDir ".venv\Scripts\python.exe"

    $portalDir = Join-Path $ScriptDir "services\frontend\ops-portal"
    $procDir = Join-Path $ScriptDir "services\frontend\procurement-web"

    # 3. Check if setup has been run; if not, run run.ps1 setup automatically
    $needSetup = $false
    # Also after a pull that changed dependencies (package-lock.json / pyproject.toml).
    foreach ($d in @($emsDir, $engineDir, $procApiDir)) { if (Test-PythonStale $d) { $needSetup = $true } }
    foreach ($d in @($portalDir, $procDir)) { if (Test-NpmStale $d) { $needSetup = $true } }

    if ($needSetup) {
        Write-Host "`n[WARNING] Incomplete environment setup detected." -ForegroundColor Yellow
        Write-Host "-> Automatically triggering run.ps1 setup..." -ForegroundColor Cyan
        Invoke-Setup
        Write-Host ""
    }

    # Ensure logs directory exists
    if (-not (Test-Path "logs")) { New-Item -ItemType Directory -Path "logs" -Force | Out-Null }

    # Optional parts (see .env): ops-portal, engine auto-reload, page opened at the end.
    $startPortal = $env:START_OPS_PORTAL -ne "0"
    $engineReload = $env:OPSFLOW_RELOAD -eq "1"
    $browserApp = if ($env:START_BROWSER) { $env:START_BROWSER.ToLower() } else { "procurement-web" }
    $allPorts = @($emsPort, $enginePort, $procApiPort, $portalPort, $procPort)
    $pEms = $null

    # 4. Free the service ports: one netstat call for all of them (Get-NetTCPConnection costs ~0.5 s a port).
    function Free-Ports([string[]]$ports) {
        try {
            $wanted = @{}
            foreach ($p in $ports) { $wanted[":$p"] = $p }
            $byPid = @{}
            foreach ($line in (netstat -ano -p TCP)) {
                $cols = $line.Trim() -split '\s+'
                if ($cols.Count -lt 5 -or $cols[3] -ne 'LISTENING') { continue }
                $local = $cols[1]
                $suffix = $local.Substring($local.LastIndexOf(':'))
                if ($wanted.ContainsKey($suffix) -and [int]$cols[4] -gt 0) { $byPid[[int]$cols[4]] = $wanted[$suffix] }
            }
            foreach ($pidToKill in $byPid.Keys) {
                Write-Host "  [+] Releasing port $($byPid[$pidToKill]) (PID $pidToKill)..." -ForegroundColor DarkGray
                taskkill /PID $pidToKill /T /F 2>&1 | Out-Null
            }
        } catch {}
    }

    Write-Host "[INFO] Checking and cleaning up service ports..." -ForegroundColor DarkGray
    Free-Ports $allPorts

    # Vite is started with node directly: no cmd.exe + npm layers (faster start, clean stop).
    $nodeExe = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
    function Start-Vite([string]$dir, [string]$port, [string]$logName) {
        $vite = Join-Path $dir "node_modules\vite\bin\vite.js"
        $log = Join-Path $ScriptDir "logs\$logName.log"
        $err = Join-Path $ScriptDir "logs\$logName-err.log"
        if ($nodeExe -and (Test-Path $vite)) {
            return Start-Process -FilePath $nodeExe -ArgumentList "`"$vite`" --host 0.0.0.0 --port $port --strictPort" `
                -WorkingDirectory $dir -RedirectStandardOutput $log -RedirectStandardError $err -PassThru -NoNewWindow
        }
        return Start-Process -FilePath "cmd.exe" -ArgumentList "/c npm run dev -- --host 0.0.0.0 --port $port" `
            -WorkingDirectory $dir -RedirectStandardOutput $log -RedirectStandardError $err -PassThru -NoNewWindow
    }

    # List of running processes for cleanup on exit
    $script:RunningProcesses = @()

    function Stop-AllServices {
        Write-Host "`n"
        Write-Host "================================================================" -ForegroundColor Yellow
        Write-Host "    Gracefully stopping all system services...                  " -ForegroundColor Yellow
        Write-Host "================================================================" -ForegroundColor Yellow

        foreach ($proc in $script:RunningProcesses) {
            if ($proc -and -not $proc.HasExited) {
                try {
                    taskkill /PID $proc.Id /T /F 2>&1 | Out-Null
                } catch {}
            }
        }

        Free-Ports $allPorts

        Write-Host "All services have been stopped cleanly." -ForegroundColor Green
    }

    # Calls to SSO / EMS: one JSON line each in logs/procurement-api-calls.log and logs/opsflow-calls.log
    # (python scripts/external_calls_report.py counts them).
    if (-not $env:EXTERNAL_CALL_LOG_DIR) { $env:EXTERNAL_CALL_LOG_DIR = Join-Path $ScriptDir "logs" }

    try {
        # 5. Start [1/5] EMS Simulation (sample profile only: the real profile talks to the real EMS)
        if ($isSample) {
        Write-Host "`n[1/5] Starting EMS Simulation Server (Port $emsPort)..." -ForegroundColor Cyan
        $env:EMS_SIM_DATABASE_URL = "sqlite+aiosqlite:///$dbRoot/ems_simulation.db"
        $emsLog = Join-Path $ScriptDir "logs\ems-simulation.log"
        $pEms = Start-Process -FilePath $emsVenvPy `
            -ArgumentList "-m ems_sim.cli start --host 0.0.0.0 --port $emsPort" `
            -WorkingDirectory $emsDir `
            -RedirectStandardOutput $emsLog `
            -RedirectStandardError (Join-Path $ScriptDir "logs\ems-simulation-err.log") `
            -PassThru -NoNewWindow
        $script:RunningProcesses += $pEms
        } else {
            Write-Host "`n[1/5] EMS Simulation skipped (profile real)." -ForegroundColor DarkGray
        }

        # ems-auth (packages/ems-auth, SSO / EMS login) is not in venvs set up before it existed:
        # install it once after a pull, in ops-workflow (its EMS session) and procurement-api (login).
        # (find_spec writes nothing to stderr: under ErrorActionPreference=Stop, PowerShell 5.1 turns
        # any stderr line of a native command into a terminating error.)
        foreach ($venvPy in @($engineVenvPy, $procApiVenvPy)) {
            & $venvPy -c "import importlib.util, sys; sys.exit(0 if importlib.util.find_spec('ems_auth') else 3)"
            if ($LASTEXITCODE -eq 0) { continue }
            $service = Split-Path (Split-Path (Split-Path (Split-Path $venvPy))) -Leaf
            Write-Host "[INFO] Installing packages/ems-auth into $service (one time)..." -ForegroundColor DarkGray
            $previous = $ErrorActionPreference
            $ErrorActionPreference = "Continue"  # pip may print notices on stderr
            & $venvPy -m pip install --quiet --disable-pip-version-check -e (Join-Path $ScriptDir "packages\ems-auth") 2>&1 | Out-Null
            $pipExit = $LASTEXITCODE
            $ErrorActionPreference = $previous
            if ($pipExit -ne 0) { throw "Cannot install packages/ems-auth into $service. Run setup.bat (needs the network once)." }
        }

        # 6. Start [2/5] Opsflow Core Engine API
        Write-Host "[2/5] Starting Opsflow Core Engine API (Port $enginePort)..." -ForegroundColor Cyan
        $env:OPSFLOW_DATABASE_URL = "sqlite+aiosqlite:///$dbRoot/opsflow$dbSuffix.db"
        $env:OPSFLOW_WORKFLOWS_DIR = Join-Path $engineDir "workflows"
        $env:OPSFLOW_LOG_DIR = Join-Path $ScriptDir "logs"
        $env:OPSFLOW_EMS_SIM_DATABASE_PATH = Join-Path $ScriptDir "ems_simulation.db"
        if (-not $env:EMS_BASE_URL) { $env:EMS_BASE_URL = "http://localhost:$emsPort" }
        $engineLog = Join-Path $ScriptDir "logs\opsflow.log"
        # OPSFLOW_DEV (telemetry) is read from the environment; --dev would also force auto-reload.
        $engineArgs = "-m opsflow.cli api --host 0.0.0.0 --port $enginePort"
        if ($engineReload) { $engineArgs += " --reload" }
        $pEngine = Start-Process -FilePath $engineVenvPy `
            -ArgumentList $engineArgs `
            -WorkingDirectory $engineDir `
            -RedirectStandardOutput $engineLog `
            -RedirectStandardError (Join-Path $ScriptDir "logs\opsflow-err.log") `
            -PassThru -NoNewWindow
        $script:RunningProcesses += $pEngine

        # 6b. Start [3/5] Procurement API (applies pending DB migrations first)
        Write-Host "[3/5] Starting Procurement API (Port $procApiPort)..." -ForegroundColor Cyan
        $env:PROCUREMENT_API_DATABASE_URL = "sqlite+aiosqlite:///$dbRoot/procurement$dbSuffix.db"
        if ($isSample) {
            # First start of the sample profile: load master data and People (skipped when the DB holds data).
            $previous = $ErrorActionPreference
            $ErrorActionPreference = "Continue"  # migrations log on stderr
            Push-Location $procApiDir
            & $procApiVenvPy -m procurement_api.cli seed-sample --if-empty 2>&1 | ForEach-Object { "$_" } | Out-File -Append -Encoding utf8 (Join-Path $ScriptDir "logs\procurement-api-seed.log")
            $seedExit = $LASTEXITCODE
            Pop-Location
            $ErrorActionPreference = $previous
            if ($seedExit -ne 0) { Write-Host "[WARNING] Sample seed failed (see logs/procurement-api-seed.log)." -ForegroundColor Yellow }
        }
        $procApiLog = Join-Path $ScriptDir "logs\procurement-api.log"
        $pProcApi = Start-Process -FilePath $procApiVenvPy `
            -ArgumentList "-m procurement_api.cli serve --host 0.0.0.0 --port $procApiPort" `
            -WorkingDirectory $procApiDir `
            -RedirectStandardOutput $procApiLog `
            -RedirectStandardError (Join-Path $ScriptDir "logs\procurement-api-err.log") `
            -PassThru -NoNewWindow
        $script:RunningProcesses += $pProcApi

        # 7. Start [4/5] Ops-Portal Console UI (START_OPS_PORTAL=0 skips it)
        if ($startPortal) {
            Write-Host "[4/5] Starting Opsflow Console Portal UI (Port $portalPort)..." -ForegroundColor Cyan
            $pPortal = Start-Vite $portalDir $portalPort "ops-portal"
            $script:RunningProcesses += $pPortal
        } else {
            Write-Host "[4/5] Opsflow Console Portal UI skipped (START_OPS_PORTAL=0)." -ForegroundColor DarkGray
        }

        # 8. Start [5/5] Procurement Web UI
        Write-Host "[5/5] Starting Procurement Web UI (Port $procPort)..." -ForegroundColor Cyan
        $pProc = Start-Vite $procDir $procPort "procurement-web"
        $script:RunningProcesses += $pProc

        # 9. Health checks: all pending services polled at once (HttpClient), every 250 ms.
        Write-Host "`n[INFO] Checking connection status (Health Check)..." -ForegroundColor Yellow

        $targets = [ordered]@{
            "engine" = @{ "Name" = "Opsflow Core API (Port $enginePort)"; "Url" = "http://127.0.0.1:$enginePort/health" }
            "procapi" = @{ "Name" = "Procurement API (Port $procApiPort)"; "Url" = "http://127.0.0.1:$procApiPort/ready" }
            "proc" = @{ "Name" = "Procurement Web UI (Port $procPort)"; "Url" = "http://127.0.0.1:$procPort" }
        }
        if ($isSample) {
            $targets["ems"] = @{ "Name" = "EMS Simulation (Port $emsPort)"; "Url" = "http://127.0.0.1:$emsPort/health" }
        }
        if ($startPortal) {
            $targets["portal"] = @{ "Name" = "Ops Portal UI (Port $portalPort)"; "Url" = "http://127.0.0.1:$portalPort" }
        }

        Add-Type -AssemblyName System.Net.Http
        $http = New-Object System.Net.Http.HttpClient
        # Vite's first page can take a few seconds (dependency pre-bundling): do not cut it short.
        $http.Timeout = [TimeSpan]::FromSeconds(4)
        $sw = [System.Diagnostics.Stopwatch]::StartNew()
        $pending = @($targets.Keys)
        $maxSeconds = 30

        while ($pending.Count -gt 0 -and $sw.Elapsed.TotalSeconds -lt $maxSeconds) {
            $tasks = @{}
            foreach ($key in $pending) { $tasks[$key] = $http.GetAsync($targets[$key].Url) }
            try { [System.Threading.Tasks.Task]::WaitAll([System.Threading.Tasks.Task[]]@($tasks.Values), 4100) | Out-Null } catch {}
            $toRemove = @()
            foreach ($key in $pending) {
                $task = $tasks[$key]
                if ($task.Status -eq 'RanToCompletion' -and $task.Result.IsSuccessStatusCode) {
                    Write-Host "  [OK] $($targets[$key].Name) is ready ($([math]::Round($sw.Elapsed.TotalSeconds, 1))s)!" -ForegroundColor Green
                    $toRemove += $key
                }
            }
            if ($toRemove.Count -gt 0) {
                $pending = @($pending | Where-Object { $_ -notin $toRemove })
            }
            if ($pending.Count -gt 0) {
                Start-Sleep -Milliseconds 250
            }
        }
        $http.Dispose()

        if ($pending.Count -gt 0) {
            foreach ($key in $pending) {
                Write-Host "  [!] WARNING: $($targets[$key].Name) is not responding at $($targets[$key].Url) (Check logs)." -ForegroundColor Yellow
            }
        }

        # 10. Dashboard displaying URLs
        Write-Host ""
        Write-Host "================================================================" -ForegroundColor Green
        Write-Host "         ALL 5 SERVICES HAVE STARTED SUCCESSFULLY!              " -ForegroundColor Green
        Write-Host "================================================================" -ForegroundColor Green
        Write-Host "  * Opsflow Web Portal : http://localhost:$portalPort" -ForegroundColor Cyan
        Write-Host "  * Procurement Web UI : http://localhost:$procPort" -ForegroundColor Cyan
        Write-Host "  * Opsflow Core Engine: http://localhost:$enginePort" -ForegroundColor Cyan
        Write-Host "    -> API Docs (Swagger): http://localhost:$enginePort/api/v1/docs" -ForegroundColor DarkCyan
        Write-Host "  * Procurement API    : http://localhost:$procApiPort" -ForegroundColor Cyan
        Write-Host "    -> API Docs (Swagger): http://localhost:$procApiPort/api/v1/docs" -ForegroundColor DarkCyan
        Write-Host "  * EMS Simulation     : http://localhost:$emsPort" -ForegroundColor Cyan
        Write-Host "    -> Health Check    : http://localhost:$emsPort/health" -ForegroundColor DarkCyan
        Write-Host "----------------------------------------------------------------" -ForegroundColor DarkGray
        Write-Host "  Logs are being written directly to:" -ForegroundColor Yellow
        Write-Host "    - logs/ems-simulation.log" -ForegroundColor DarkGray
        Write-Host "    - logs/opsflow.log" -ForegroundColor DarkGray
        Write-Host "    - logs/procurement-api.log" -ForegroundColor DarkGray
        Write-Host "    - logs/ops-portal.log" -ForegroundColor DarkGray
        Write-Host "    - logs/procurement-web.log" -ForegroundColor DarkGray
        Write-Host "----------------------------------------------------------------" -ForegroundColor DarkGray
        Write-Host "  >> Press [Ctrl + C] in this window to stop all 5 services <<" -ForegroundColor Yellow
        Write-Host "================================================================" -ForegroundColor Green
        Write-Host ""

        # Open the browser (START_BROWSER: procurement-web | ops-portal | none) unless -NoBrowser
        if (-not $NoBrowser) {
            if ($browserApp -eq "ops-portal" -and $startPortal) { Start-Process "http://localhost:$portalPort" }
            elseif ($browserApp -ne "none") { Start-Process "http://localhost:$procPort" }
        }

        # Keep process running until stop signal is received
        while ($true) {
            Start-Sleep -Seconds 2
            # Check if any process exited unexpectedly
            if ($pEms -and $pEms.HasExited) { Write-Host "[WARNING] EMS Simulation has stopped." -ForegroundColor Red; break }
            if ($pEngine.HasExited) { Write-Host "[WARNING] Opsflow Engine has stopped." -ForegroundColor Red; break }
            if ($pProcApi.HasExited) { Write-Host "[WARNING] Procurement API has stopped (see logs/procurement-api-err.log)." -ForegroundColor Red; break }
        }
    }
    finally {
        Stop-AllServices
    }
}

if ($Docker) { $Command = "docker" }

switch ($Command.ToLower()) {
    "setup"  { Invoke-Setup }
    "start"  { Invoke-Start }
    "docker" {
        Write-Host "==> Running Docker Compose..." -ForegroundColor Cyan
        if ($ExtraArgs -and $ExtraArgs.Count -gt 0) {
            docker compose @ExtraArgs
        } else {
            docker compose up --build
        }
        exit $LASTEXITCODE
    }
    "help"   { Show-Help }
    "-h"     { Show-Help }
    "--help" { Show-Help }
    default  {
        Write-Host "[ERROR] Unknown command: $Command" -ForegroundColor Red
        Show-Help
        exit 1
    }
}
