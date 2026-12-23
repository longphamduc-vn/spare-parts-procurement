# procurement-system: setup and start of the services (Windows / PowerShell).
# Commands and options: .\run.ps1 help (Show-Help below is the only copy of that text).

[CmdletBinding()]
param(
    [Parameter(Position = 0)]
    [string]$Command = "start",
    [string]$EnvFile = "",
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

$LogDir = Join-Path $ScriptDir "logs"
$PidFile = Join-Path $LogDir "run.pids"
$BackendDir = Join-Path $ScriptDir "services\backend"
$WebDir = Join-Path $ScriptDir "services\frontend\procurement-web"
$AuthDir = Join-Path $ScriptDir "packages\ems-auth"
$HealthSeconds = 60
$script:ExitCode = 0

function Show-Help {
    Write-Host @"
procurement-system runner

Usage: .\run.ps1 [command] [options]      (run.bat takes the same commands and options)

Commands:
  start           Start the services (default); runs setup first when dependencies are missing or changed
  stop            Stop the services started from this folder, from any window
  status          Show the health of each service (exit code 0 = all healthy)
  setup           Install the environment and dependencies only
  sample          Add the sample data to the simulator database (stop the services first)
  docker [args]   Run with Docker Compose (default: up --build)
  help            Show this message

Options:
  -EnvFile <path>   Read this env file on top of .env (e.g. .env.real: real EMS and SSO)
  -NoBrowser        start: do not open the browser
  -SkipPython       setup: leave the backends alone
  -SkipNpm          setup: leave procurement-web alone
  -ForceReinstall   setup: rebuild the virtual environments and run npm install again

Env variables: EMS_SIM_ENABLED=false skips ems-simulation; OPS_DB_NAME_SUFFIX names the DB files.
The web address is this PC's own IP, found at each start.
Logs: logs\<service>.log and -err.log; the run before is kept as *.prev.log.
"@
}

function Write-Title([string]$Text, [string]$Color = "Cyan") {
    $line = "=" * 64
    Write-Host "`n$line`n  $Text`n$line" -ForegroundColor $Color
}

# --- Environment ---------------------------------------------------------------------------------

function Import-EnvFile([string]$Name) {
    $path = if ([System.IO.Path]::IsPathRooted($Name)) { $Name } else { Join-Path $ScriptDir $Name }
    if (-not (Test-Path $path)) { return $false }
    Write-Host "[INFO] Loading configuration from $Name..." -ForegroundColor DarkGray
    foreach ($raw in (Get-Content $path)) {
        if ($raw.Trim() -match '^(?<key>[A-Za-z_][A-Za-z0-9_]*)=(?<val>.*)$') {
            $val = $Matches.val.Trim().Trim('"').Trim("'")
            [System.Environment]::SetEnvironmentVariable($Matches.key, $val, "Process")
        }
    }
    return $true
}

# Reads .env, then the -EnvFile file (if any) on top of it, into the process environment.
# Returns whether ems-simulation runs and the suffix of the DB files.
function Import-RunEnv {
    Import-EnvFile ".env" | Out-Null
    if ($EnvFile -and -not (Import-EnvFile $EnvFile)) {
        throw "Env file '$EnvFile' not found (e.g. copy .env.real.example to .env.real)."
    }
    $simEnabled = $env:EMS_SIM_ENABLED -notin @("false", "0", "no")
    # Real hosts must be named: falling back to the simulator on localhost would bind the real
    # databases to it for good (procurement-api ems_binding).
    if (-not $simEnabled -and -not $env:EMS_BASE_URL) {
        throw "EMS_SIM_ENABLED=false but EMS_BASE_URL is empty: set the real EMS host (e.g. in .env.real)."
    }
    # DB files opsflow<suffix>.db / procurement<suffix>.db in the repo root. The simulator never
    # shares the plain files: without OPS_DB_NAME_SUFFIX it gets "-sim".
    $suffix = if ($env:OPS_DB_NAME_SUFFIX) { $env:OPS_DB_NAME_SUFFIX } elseif ($simEnabled) { "-sim" } else { "" }
    Write-Host "[INFO] EMS simulator: $(if ($simEnabled) { 'on' } else { 'off' }); DB files: opsflow$suffix.db, procurement$suffix.db" -ForegroundColor Magenta
    return @{ SimEnabled = $simEnabled; DbSuffix = $suffix }
}

function Get-DbUrl([string]$FileName) {
    return "sqlite+aiosqlite:///$($ScriptDir.Replace('\', '/'))/$FileName"
}

# This PC's IPv4 addresses, the one other PCs most likely reach first; "localhost" without a network.
function Get-WebHosts {
    $found = @()
    $udp = New-Object System.Net.Sockets.UdpClient
    try {
        # Connecting a UDP socket sends nothing: Windows only picks the address of the default route.
        $udp.Connect("192.0.2.1", 9)
        $found += $udp.Client.LocalEndPoint.Address.ToString()
    } catch [System.Net.Sockets.SocketException] {
        Write-Host "[INFO] No default network route; using the address of a connected adapter." -ForegroundColor DarkGray
    } finally {
        $udp.Close()
    }
    foreach ($nic in [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
        if ($nic.OperationalStatus -ne "Up" -or $nic.NetworkInterfaceType -eq "Loopback") { continue }
        if ($nic.Description -match "Hyper-V|VMware|VirtualBox|Virtual Adapter") { continue }
        foreach ($entry in $nic.GetIPProperties().UnicastAddresses) {
            if ($entry.Address.AddressFamily -eq "InterNetwork") { $found += $entry.Address.ToString() }
        }
    }
    $usable = @($found | Where-Object { $_ -notmatch '^(127\.|169\.254\.|0\.)' } | Select-Object -Unique)
    if ($usable.Count -eq 0) { return @("localhost") }
    return $usable
}

# The services of this run, in start order. Log = name of the log files and of the pid file entry.
function Get-Services($RunEnv) {
    $port = {
        param($Value, $Default)
        if ($Value) { $Value } else { $Default }
    }
    $simPort = & $port $env:EMS_SIM_PORT "9000"
    $enginePort = & $port $env:OPSFLOW_PORT "8000"
    $apiPort = & $port $env:PROCUREMENT_API_PORT "8100"
    $webPort = & $port $env:PROCUREMENT_WEB_PORT "8443"
    # OPSFLOW_DEV (telemetry) is read from the environment; --dev would also force auto-reload.
    $reload = if ($env:OPSFLOW_RELOAD -eq "1") { " --reload" } else { "" }

    $list = @()
    if ($RunEnv.SimEnabled) {
        $list += @{ Log = "ems-simulation"; Port = $simPort; Path = "/health"; Dir = "$BackendDir\ems-simulation"
            Args = "-m ems_sim.cli start --host 0.0.0.0 --port $simPort" }
    }
    $list += @{ Log = "opsflow"; Port = $enginePort; Path = "/health"; Dir = "$BackendDir\ops-workflow"
        Args = "-m opsflow.cli api --host 0.0.0.0 --port $enginePort$reload" }
    $list += @{ Log = "procurement-api"; Port = $apiPort; Path = "/ready"; Dir = "$BackendDir\procurement-api"
        Args = "-m procurement_api.cli serve --host 0.0.0.0 --port $apiPort" }
    # Vite is started with node directly: no cmd.exe + npm layers (faster start, clean stop).
    $list += @{ Log = "procurement-web"; Port = $webPort; Path = "/"; Dir = $WebDir
        Args = "`"$WebDir\node_modules\vite\bin\vite.js`" --host 0.0.0.0 --port $webPort --strictPort" }
    foreach ($s in $list) {
        $s.File = if ($s.Log -eq "procurement-web") { "node.exe" } else { Join-Path $s.Dir ".venv\Scripts\python.exe" }
    }
    return $list
}

# --- Setup ---------------------------------------------------------------------------------------

function Add-NodeToPath {
    foreach ($dir in @("$env:ProgramFiles\nodejs", "${env:ProgramFiles(x86)}\nodejs",
            "$env:LOCALAPPDATA\Programs\nodejs", "$env:APPDATA\npm")) {
        if ((Test-Path $dir) -and ($env:Path -notlike "*$dir*")) { $env:Path = "$dir;$env:Path" }
    }
    foreach ($exe in @("node.exe", "npm.cmd")) {
        if (-not (Get-Command $exe -ErrorAction SilentlyContinue)) {
            throw "$exe not found. Install Node.js LTS (18 or later) from https://nodejs.org/"
        }
    }
}

# Runs a program quietly and returns its exit code. Under ErrorActionPreference=Stop, PowerShell 5.1
# turns any stderr line of a native command into a terminating error, hence Continue here.
function Invoke-Quiet([string]$File, [string[]]$Arguments) {
    $ErrorActionPreference = "Continue"
    & $File @Arguments 2>&1 | Out-Null
    return $LASTEXITCODE
}

function Get-PythonVersion([string]$File, [string[]]$Arguments) {
    $ErrorActionPreference = "Continue"
    $out = & $File @Arguments -c "import sys; print('%d.%d' % sys.version_info[:2])" 2>&1 | Out-String
    return $out.Trim()
}

# The first Python 3.12, 3.11 or 3.13 that really answers with that version (3.12 is the tested one).
function Find-Python {
    $candidates = @()
    if (Get-Command py.exe -ErrorAction SilentlyContinue) {
        foreach ($v in @("3.12", "3.11", "3.13")) { $candidates += @{ File = "py.exe"; Args = @("-$v") } }
    }
    foreach ($root in @("$env:LOCALAPPDATA\Programs\Python", $env:ProgramFiles)) {
        foreach ($v in @("312", "311", "313")) { $candidates += @{ File = "$root\Python$v\python.exe"; Args = @() } }
    }
    foreach ($cmd in @(Get-Command python.exe -All -ErrorAction SilentlyContinue)) {
        $candidates += @{ File = $cmd.Source; Args = @() }
    }
    foreach ($c in $candidates) {
        if (-not (Get-Command $c.File -ErrorAction SilentlyContinue)) { continue }
        $version = Get-PythonVersion $c.File $c.Args
        if ($version -match '^3\.1[1-3]$') {
            Write-Host "  [OK] Python $version ($($c.File) $($c.Args))" -ForegroundColor Green
            return $c
        }
    }
    throw "Python 3.11, 3.12 or 3.13 not found. Install Python 3.12 from https://www.python.org/downloads/"
}

# True when procurement-web's packages must be (re)installed: none yet, or package.json /
# package-lock.json changed after the last npm install (npm writes node_modules\.package-lock.json).
function Test-NpmStale {
    $stamp = Join-Path $WebDir "node_modules\.package-lock.json"
    if (-not (Test-Path $stamp) -or -not (Test-Path "$WebDir\node_modules\vite\bin\vite.js")) { return $true }
    $installed = (Get-Item $stamp).LastWriteTimeUtc
    foreach ($name in @("package.json", "package-lock.json")) {
        if ((Get-Item (Join-Path $WebDir $name)).LastWriteTimeUtc -gt $installed) { return $true }
    }
    return $false
}

# True when a backend's venv must be (re)installed: no venv yet, or its pyproject.toml (or the one of
# ems-auth) changed after the last successful install (stamp .venv\.installed). An import check alone
# misses a new dependency of a package that is already installed.
function Test-PythonStale([string]$Dir) {
    $stamp = Join-Path $Dir ".venv\.installed"
    if (-not (Test-Path (Join-Path $Dir ".venv\Scripts\python.exe")) -or -not (Test-Path $stamp)) { return $true }
    $installed = (Get-Item $stamp).LastWriteTimeUtc
    $projects = @("$Dir\pyproject.toml")
    if ((Split-Path $Dir -Leaf) -ne "ems-simulation") { $projects += "$AuthDir\pyproject.toml" }
    foreach ($p in $projects) { if ((Get-Item $p).LastWriteTimeUtc -gt $installed) { return $true } }
    return $false
}

function Test-SetupNeeded {
    foreach ($name in @("ems-simulation", "ops-workflow", "procurement-api")) {
        if (Test-PythonStale (Join-Path $BackendDir $name)) { return $true }
    }
    return Test-NpmStale
}

# $Service: Name, Module (imported to prove the install works: an interrupted pip run leaves an empty
# venv behind), Extras, Shared ($true = needs packages/ems-auth, which is on no package index).
function Install-PythonService($Service, $Python) {
    $dir = Join-Path $BackendDir $Service.Name
    $venv = Join-Path $dir ".venv"
    $py = Join-Path $venv "Scripts\python.exe"
    if ($ForceReinstall -and (Test-Path $venv)) { Remove-Item -Recurse -Force $venv }
    if (-not (Test-Path $py)) {
        Write-Host "  -> $($Service.Name): creating the virtual environment..." -ForegroundColor DarkGray
        $file = $Python.File
        $baseArgs = $Python.Args
        & $file @baseArgs -m venv $venv
        if ($LASTEXITCODE -ne 0) { throw "Failed to create the virtual environment of $($Service.Name)." }
    }
    # pytest stands for the [dev] tools: scripts/check_py_changed.py needs them.
    $imports = "import $($Service.Module), pytest" + $(if ($Service.Shared) { ", ems_auth" })
    if ((Test-PythonStale $dir) -or (Invoke-Quiet $py @("-c", $imports)) -ne 0) {
        Write-Host "  -> $($Service.Name): installing packages..." -ForegroundColor DarkGray
        & $py -m pip install --upgrade pip --quiet
        $targets = @("-e", "$dir[$($Service.Extras)]")
        if ($Service.Shared) { $targets = @("-e", $AuthDir) + $targets }
        & $py -m pip install --default-timeout=100 --quiet @targets
        if ($LASTEXITCODE -ne 0) { throw "pip install failed for $($Service.Name). Check the network and run setup again." }
        & $py -c $imports
        if ($LASTEXITCODE -ne 0) { throw "$($Service.Name) is installed but cannot be imported ($imports)." }
        Set-Content -Path (Join-Path $venv ".installed") -Value (Get-Date -Format o) -Encoding ascii
    }
    Write-Host "  [OK] $($Service.Name)" -ForegroundColor Green
}

function Install-Web {
    if ($ForceReinstall -or (Test-NpmStale)) {
        Push-Location $WebDir
        try {
            & npm.cmd install --no-audit --no-fund
            if ($LASTEXITCODE -ne 0) { throw "npm install failed in procurement-web." }
        } finally {
            Pop-Location
        }
        # npm leaves the stamp alone when nothing had to change: without this, setup would run at every start.
        (Get-Item "$WebDir\node_modules\.package-lock.json").LastWriteTimeUtc = [DateTime]::UtcNow
    }
    Write-Host "  [OK] procurement-web" -ForegroundColor Green
}

function Invoke-Setup {
    Write-Title "procurement-system: setup"
    Write-Host "[1/4] Node.js" -ForegroundColor Yellow
    Add-NodeToPath
    Write-Host "  [OK] Node.js $(& node.exe -v), npm $(& npm.cmd -v)" -ForegroundColor Green

    Write-Host "[2/4] Configuration" -ForegroundColor Yellow
    # Commits are checked by .githooks/pre-commit. A copy without git (zip) has nothing to configure.
    if (Test-Path ".git") { git.exe config core.hooksPath .githooks }
    if (-not (Test-Path ".env")) {
        Copy-Item ".env.example" ".env"
        Write-Host "  [OK] .env created from .env.example" -ForegroundColor Green
    } else {
        Write-Host "  [OK] .env exists" -ForegroundColor Green
    }

    if ($SkipPython) {
        Write-Host "[3/4] Backends skipped (-SkipPython)" -ForegroundColor DarkGray
    } else {
        Write-Host "[3/4] Backends" -ForegroundColor Yellow
        $python = Find-Python
        Install-PythonService @{ Name = "ems-simulation"; Module = "ems_sim"; Extras = "dev"; Shared = $false } $python
        Install-PythonService @{ Name = "ops-workflow"; Module = "opsflow.cli"; Extras = "dev,edms"; Shared = $true } $python
        Install-PythonService @{ Name = "procurement-api"; Module = "procurement_api.cli"; Extras = "dev"; Shared = $true } $python
    }

    if ($SkipNpm) {
        Write-Host "[4/4] procurement-web skipped (-SkipNpm)" -ForegroundColor DarkGray
    } else {
        Write-Host "[4/4] procurement-web" -ForegroundColor Yellow
        Install-Web
    }
    Write-Host "Setup complete. Start the services with run.bat or .\run.ps1" -ForegroundColor Green
}

# --- Processes and ports -------------------------------------------------------------------------

# Ends a process and its children. cmd.exe swallows taskkill's stderr ("not found" when it just ended).
function Stop-Tree([int]$Id) {
    cmd.exe /c "taskkill /PID $Id /T /F >nul 2>&1"
}

# Listening process id per port: one netstat call (Get-NetTCPConnection costs ~0.5 s a port).
function Get-PortHolders([string[]]$Ports) {
    $holders = @{}
    foreach ($line in (netstat.exe -ano -p TCP)) {
        $cols = $line.Trim() -split '\s+'
        if ($cols.Count -lt 5 -or $cols[2] -notmatch ':0$') { continue }
        $port = $cols[1].Substring($cols[1].LastIndexOf(':') + 1)
        if ($port -in $Ports -and [int]$cols[4] -gt 0) { $holders[$port] = [int]$cols[4] }
    }
    return $holders
}

# The process to end for a port holder: the venv's python.exe starts the real one, and a run.ps1
# window above it would otherwise go on. Name is the holder's own; Ours = started from this folder.
function Get-HolderInfo([int]$Id) {
    $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$Id"
    if (-not $proc) { return $null }
    $info = @{ Name = $proc.Name; Root = $Id; Ours = $false }
    while ($proc -and ($proc.Name -match '^(python|node)' -or $proc.CommandLine -match 'run\.ps1')) {
        $info.Root = [int]$proc.ProcessId
        if ("$($proc.CommandLine)".IndexOf("$ScriptDir\", [StringComparison]::OrdinalIgnoreCase) -ge 0) { $info.Ours = $true }
        $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$($proc.ParentProcessId)"
    }
    return $info
}

function Wait-PortsFree([string[]]$Ports) {
    $limit = (Get-Date).AddSeconds(10)
    while ((Get-PortHolders $Ports).Count -gt 0) {
        if ((Get-Date) -gt $limit) { throw "Ports still in use after 10 s: $((Get-PortHolders $Ports).Keys -join ', ')." }
        Start-Sleep -Milliseconds 250
    }
}

# Frees the ports this run needs. Only python / node are ended; any other program is named, not killed.
function Clear-Ports([string[]]$Ports) {
    $holders = Get-PortHolders $Ports
    foreach ($port in $holders.Keys) {
        $info = Get-HolderInfo $holders[$port]
        if (-not $info) { continue }
        if ($info.Name -notmatch '^(python|node)') {
            throw "Port $port is used by $($info.Name) (PID $($holders[$port])). Stop it, or change the port in .env."
        }
        $from = if ($info.Ours) { "this folder" } else { "another folder" }
        Write-Host "  Port ${port}: stopping $($info.Name) (PID $($holders[$port]), started from $from)" -ForegroundColor Yellow
        Stop-Tree $info.Root
    }
    Wait-PortsFree $Ports
}

# Pid file: one "<name> <pid> <start ticks> <port> <health path>" per line; "runner" is the run.ps1 window.
function Read-PidFile {
    if (-not (Test-Path $PidFile)) { return @() }
    return @(Get-Content $PidFile | ForEach-Object {
            $name, $id, $ticks, $port, $path = $_ -split ' '
            @{ Log = $name; Id = [int]$id; Ticks = $ticks; Port = $port; Path = $path }
        })
}

function Get-PidLine([string]$Name, $Process, [string]$Port, [string]$Path) {
    return "$Name $($Process.Id) $($Process.StartTime.Ticks) $Port $Path"
}

# Windows reuses process ids: the start time tells whether the recorded process is still that one.
function Test-Recorded($Entry) {
    $proc = Get-Process -Id $Entry.Id -ErrorAction SilentlyContinue
    return [bool]($proc -and "$($proc.StartTime.Ticks)" -eq $Entry.Ticks)
}

function Test-OwnPidFile {
    return [bool](Read-PidFile | Where-Object { $_.Log -eq "runner" -and $_.Id -eq $PID })
}

# Ends the services of the pid file. The file goes first: that tells their run.ps1 window it was asked for.
function Stop-Recorded {
    $entries = @(Read-PidFile | Where-Object { $_.Log -ne "runner" })
    if ($entries.Count -eq 0) { return $false }
    $live = @($entries | Where-Object { Test-Recorded $_ })
    Remove-Item $PidFile
    foreach ($e in $live) {
        Write-Host "  Stopping $($e.Log) (PID $($e.Id), port $($e.Port))" -ForegroundColor DarkGray
        Stop-Tree $e.Id
    }
    if ($live.Count -gt 0) { Wait-PortsFree @($live | ForEach-Object { $_.Port }) }
    return $live.Count -gt 0
}

function Invoke-Stop {
    if (Stop-Recorded) {
        Write-Host "[OK] Services stopped." -ForegroundColor Green
        return
    }
    # No usable pid file (e.g. started by an older run.ps1): look at the ports, only for this folder's processes.
    $ports = @(Get-Services (Import-RunEnv) | ForEach-Object { $_.Port })
    $holders = Get-PortHolders $ports
    $ours = @()
    foreach ($port in $holders.Keys) {
        $info = Get-HolderInfo $holders[$port]
        if ($info -and $info.Ours) {
            Write-Host "  Stopping $($info.Name) on port $port" -ForegroundColor DarkGray
            Stop-Tree $info.Root
            $ours += $port
        } elseif ($info) {
            Write-Host "  Port $port is used by $($info.Name) (PID $($holders[$port])), not started from this folder: left alone." -ForegroundColor Yellow
        }
    }
    if ($ours.Count -eq 0) {
        Write-Host "No service of this folder is running." -ForegroundColor Yellow
        return
    }
    Wait-PortsFree $ours
    Write-Host "[OK] Services stopped." -ForegroundColor Green
}

# --- Health --------------------------------------------------------------------------------------

# Names of the services that answer their health address, all asked at once.
function Get-Healthy($Services) {
    Add-Type -AssemblyName System.Net.Http
    $http = New-Object System.Net.Http.HttpClient
    # Vite's first page can take a few seconds (dependency pre-bundling): do not cut it short.
    $http.Timeout = [TimeSpan]::FromSeconds(4)
    $tasks = @{}
    foreach ($s in $Services) { $tasks[$s.Log] = $http.GetAsync("http://127.0.0.1:$($s.Port)$($s.Path)") }
    try {
        [System.Threading.Tasks.Task]::WaitAll([System.Threading.Tasks.Task[]]@($tasks.Values), 4500) | Out-Null
    } catch {
        Write-Verbose "A service refused the connection: it is reported as not healthy below."
    }
    $healthy = @($tasks.Keys | Where-Object { $tasks[$_].Status -eq "RanToCompletion" -and $tasks[$_].Result.IsSuccessStatusCode })
    $http.Dispose()
    return $healthy
}

# Waits until every service is healthy, one of them ends, or the time is up. Returns the ones not healthy.
function Wait-Healthy($Services) {
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $pending = @($Services)
    while ($pending.Count -gt 0 -and $sw.Elapsed.TotalSeconds -lt $HealthSeconds) {
        $healthy = @(Get-Healthy $pending)
        foreach ($s in $pending) {
            if ($s.Log -in $healthy) {
                Write-Host "  [OK] $($s.Log) (port $($s.Port), $([math]::Round($sw.Elapsed.TotalSeconds, 1))s)" -ForegroundColor Green
            }
        }
        $pending = @($pending | Where-Object { $_.Log -notin $healthy })
        if (@($pending | Where-Object { $_.Process.HasExited }).Count -gt 0) { break }
        if ($pending.Count -gt 0) { Start-Sleep -Milliseconds 250 }
    }
    return $pending
}

function Write-Failure($Service, [string]$What) {
    Write-Host "  [FAIL] $($Service.Log) (port $($Service.Port)) $What. Last lines of its log:" -ForegroundColor Red
    foreach ($file in @("logs\$($Service.Log)-err.log", "logs\$($Service.Log).log")) {
        $tail = @(Get-Content $file -Tail 8 -ErrorAction SilentlyContinue)
        if ($tail.Count -gt 0) {
            Write-Host "    $file" -ForegroundColor Yellow
            foreach ($line in $tail) { Write-Host "      $line" -ForegroundColor DarkGray }
        }
    }
}

function Write-WebAddresses([string]$Port) {
    $hosts = @(Get-WebHosts)
    Write-Host "  Web (open this)  : http://$($hosts[0]):$Port" -ForegroundColor Cyan
    foreach ($other in @($hosts | Select-Object -Skip 1)) {
        Write-Host "  Web (other network): http://${other}:$Port" -ForegroundColor DarkCyan
    }
}

function Invoke-Status {
    $services = @(Read-PidFile | Where-Object { $_.Log -ne "runner" })
    if ($services.Count -eq 0) { $services = @(Get-Services (Import-RunEnv)) }
    # A busy PC answers late: ask again while the port is still held, and never call that one down.
    $healthy = @()
    foreach ($try in 1..3) {
        $silent = @($services | Where-Object { $_.Log -notin $healthy })
        if ($silent.Count -eq 0) { break }
        $healthy += @(Get-Healthy $silent)
        $holders = Get-PortHolders @($silent | ForEach-Object { $_.Port })
        if (@($silent | Where-Object { $_.Log -notin $healthy -and $holders.ContainsKey($_.Port) }).Count -eq 0) { break }
    }
    foreach ($s in $services) {
        if ($s.Log -in $healthy) {
            Write-Host "  [OK]   $($s.Log) (port $($s.Port))" -ForegroundColor Green
        } elseif ($holders.ContainsKey($s.Port)) {
            Write-Host "  [SLOW] $($s.Log) (port $($s.Port)): running, but gives no healthy answer" -ForegroundColor Yellow
            $script:ExitCode = 1
        } else {
            Write-Host "  [DOWN] $($s.Log) (port $($s.Port)): see logs\$($s.Log)-err.log" -ForegroundColor Red
            $script:ExitCode = 1
        }
    }
    $web = $services | Where-Object { $_.Log -eq "procurement-web" }
    if ($web -and $web.Log -in $healthy) { Write-WebAddresses $web.Port }
}

# --- Start ---------------------------------------------------------------------------------------

function Set-ServiceEnv($RunEnv, $Services) {
    $sim = $Services | Where-Object { $_.Log -eq "ems-simulation" }
    if ($sim) {
        $env:EMS_SIM_DATABASE_URL = Get-DbUrl "ems_simulation.db"
        if (-not $env:EMS_BASE_URL) { $env:EMS_BASE_URL = "http://127.0.0.1:$($sim.Port)" }
    }
    $env:OPSFLOW_DATABASE_URL = Get-DbUrl "opsflow$($RunEnv.DbSuffix).db"
    $env:OPSFLOW_WORKFLOWS_DIR = "$BackendDir\ops-workflow\workflows"
    $env:OPSFLOW_LOG_DIR = $LogDir
    $env:OPSFLOW_EMS_SIM_DATABASE_PATH = Join-Path $ScriptDir "ems_simulation.db"
    $env:PROCUREMENT_API_DATABASE_URL = Get-DbUrl "procurement$($RunEnv.DbSuffix).db"
    # Calls to SSO / EMS, one JSON line each (python scripts/external_calls_report.py counts them).
    if (-not $env:EXTERNAL_CALL_LOG_DIR) { $env:EXTERNAL_CALL_LOG_DIR = $LogDir }
}

# Keeps the logs of the run before as *.prev.log: a crash can still be read after a restart.
function Save-PreviousLogs($Services) {
    foreach ($s in $Services) {
        foreach ($name in @($s.Log, "$($s.Log)-err")) {
            $log = Join-Path $LogDir "$name.log"
            if (Test-Path $log) { Move-Item $log (Join-Path $LogDir "$name.prev.log") -Force }
        }
    }
}

function Start-Services($Services) {
    $lines = @(Get-PidLine "runner" (Get-Process -Id $PID) "-" "-")
    foreach ($s in $Services) {
        Write-Host "  Starting $($s.Log) (port $($s.Port))" -ForegroundColor Cyan
        $s.Process = Start-Process -FilePath $s.File -ArgumentList $s.Args -WorkingDirectory $s.Dir `
            -RedirectStandardOutput (Join-Path $LogDir "$($s.Log).log") `
            -RedirectStandardError (Join-Path $LogDir "$($s.Log)-err.log") -PassThru -NoNewWindow
        $lines += Get-PidLine $s.Log $s.Process $s.Port $s.Path
        Set-Content -Path $PidFile -Value $lines -Encoding ascii
    }
}

function Write-Dashboard($Services) {
    Write-Title "ALL $($Services.Count) SERVICES HAVE STARTED SUCCESSFULLY" "Green"
    foreach ($s in $Services) {
        switch ($s.Log) {
            "procurement-web" { Write-WebAddresses $s.Port }
            "ems-simulation" { Write-Host "  EMS simulation   : http://localhost:$($s.Port)" -ForegroundColor DarkCyan }
            default { Write-Host "  $($s.Log.PadRight(17)): http://localhost:$($s.Port)/api/v1/docs" -ForegroundColor DarkCyan }
        }
    }
    Write-Host "  Logs: logs\<service>.log, logs\<service>-err.log"
}

# Returns when a service ends: by itself (exit code 1) or because of run.ps1 stop / start elsewhere.
function Watch-Services($Services) {
    while ($true) {
        foreach ($s in $Services) {
            if (-not $s.Process.HasExited) { continue }
            if (Test-OwnPidFile) {
                Write-Failure $s "has stopped"
                $script:ExitCode = 1
            } else {
                Write-Host "Stopped from another window." -ForegroundColor Yellow
            }
            return
        }
        Start-Sleep -Seconds 2
    }
}

function Invoke-Start {
    Write-Title "procurement-system: start"
    Add-NodeToPath
    if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir | Out-Null }
    if (Test-SetupNeeded) {
        Write-Host "Dependencies are missing or changed: running setup." -ForegroundColor Yellow
        Invoke-Setup
    }
    $runEnv = Import-RunEnv
    $services = @(Get-Services $runEnv)
    Set-ServiceEnv $runEnv $services

    Stop-Recorded | Out-Null
    Clear-Ports @($services | ForEach-Object { $_.Port })
    Save-PreviousLogs $services
    try {
        Start-Services $services
        Write-Host "Waiting for the services to answer (up to $HealthSeconds s)..." -ForegroundColor Yellow
        $failed = @(Wait-Healthy $services)
        if ($failed.Count -eq 0) {
            Write-Dashboard $services
            $web = $services | Where-Object { $_.Log -eq "procurement-web" }
            if (-not $NoBrowser -and $env:START_BROWSER -ne "none") { Start-Process "http://$(@(Get-WebHosts)[0]):$($web.Port)" }
        } elseif (@($services | Where-Object { $_.Process.HasExited }).Count -eq 0) {
            # When one has ended, Watch-Services names it at once: the others were only still starting.
            Write-Title "$($failed.Count) OF $($services.Count) SERVICES DID NOT START" "Red"
            foreach ($s in $failed) { Write-Failure $s "does not answer" }
        }
        Write-Host "`n  Press Ctrl+C here, or run .\run.ps1 stop anywhere, to stop all services.`n" -ForegroundColor Yellow
        Watch-Services $services
    } finally {
        # After a stop / start elsewhere the pid file is not ours: leave the new run alone.
        if (Test-OwnPidFile) { Stop-Recorded | Out-Null }
        Write-Host "All services have been stopped." -ForegroundColor Green
    }
}

# Adds the sample data (procurement-api/seed/sample) to the procurement DB that start would use.
# Only missing rows are added; refused when EMS is the real one.
function Invoke-Sample {
    $runEnv = Import-RunEnv
    $py = "$BackendDir\procurement-api\.venv\Scripts\python.exe"
    if (-not (Test-Path $py)) { throw "procurement-api is not set up yet: run .\run.ps1 setup first." }
    $env:PROCUREMENT_API_DATABASE_URL = Get-DbUrl "procurement$($runEnv.DbSuffix).db"
    Write-Host "[INFO] Adding sample data to procurement$($runEnv.DbSuffix).db..." -ForegroundColor Cyan
    & $py -m procurement_api.cli seed-sample
    $script:ExitCode = $LASTEXITCODE
}

function Invoke-Docker {
    if ($ExtraArgs) { docker compose @ExtraArgs } else { docker compose up --build }
    $script:ExitCode = $LASTEXITCODE
}

if ($Docker) { $Command = "docker" }
switch ($Command.ToLower()) {
    "start"  { Invoke-Start }
    "stop"   { Invoke-Stop }
    "status" { Invoke-Status }
    "setup"  { Invoke-Setup }
    "sample" { Invoke-Sample }
    "docker" { Invoke-Docker }
    { $_ -in @("help", "-h", "--help") } { Show-Help }
    default {
        Write-Host "[ERROR] Unknown command: $Command" -ForegroundColor Red
        Show-Help
        $script:ExitCode = 1
    }
}
exit $script:ExitCode
