param(
  [string]$ConfigPath = "$PSScriptRoot\relaydesk-config.json",
  [string]$AgentPath = "",
  [string]$RealtimeAgentPath = "",
  [switch]$Uninstall,
  [switch]$NoFailurePause
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$installDirectory = Join-Path $env:LOCALAPPDATA "RelayDesk"
$startupDirectory = [Environment]::GetFolderPath("Startup")
$shortcutPath = Join-Path $startupDirectory "RelayDesk Agent.lnk"
$realtimeShortcutPath = Join-Path $startupDirectory "RelayDesk Realtime.lnk"
$supportShortcutPath = Join-Path ([Environment]::GetFolderPath("Programs")) "RelayDesk Remote Support.lnk"
$controlShortcutPath = Join-Path ([Environment]::GetFolderPath("Programs")) "RelayDesk Control Agent.lnk"
$installedAgentPath = Join-Path $installDirectory "relaydesk-agent.mjs"
$installedConfigPath = Join-Path $installDirectory "config.json"
$installedInstallerPath = Join-Path $installDirectory "install-relaydesk.ps1"
$controlLauncherPath = Join-Path $installDirectory "start-control-agent.vbs"
$realtimeLauncherPath = Join-Path $installDirectory "start-video-agent.vbs"
$legacyRealtimeLauncherPath = Join-Path $installDirectory "start-realtime-agent.vbs"
$installedRealtimePath = Join-Path $installDirectory "realtime-agent"
$electronDirectory = Join-Path $installDirectory "electron"
$electronPath = Join-Path $electronDirectory "electron.exe"
$electronVersion = "44.5.0"
$statusPath = Join-Path $installDirectory "relaydesk-status.json"
$realtimeStatusPath = Join-Path $installDirectory "relaydesk-realtime-status.json"
$pausePath = Join-Path $installDirectory "relaydesk-paused"
$logPath = Join-Path $installDirectory "relaydesk-agent.log"
$setupLogPath = Join-Path $installDirectory "relaydesk-setup.log"
$uninstallKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\RelayDesk"
$startupTaskName = "RelayDesk Background Agent"
$realtimeTaskName = "RelayDesk Auto HD Agent"
$runKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"
$runValueName = "RelayDesk"
$realtimeRunValueName = "RelayDeskAutoHD"

trap {
  $message = $_.Exception.Message
  New-Item -ItemType Directory -Path $installDirectory -Force -ErrorAction SilentlyContinue | Out-Null
  Add-Content -Path $setupLogPath -Value ("{0:u} ERROR {1}" -f (Get-Date), $message) -ErrorAction SilentlyContinue
  Write-Host ""
  Write-Host "RelayDesk setup stopped: $message" -ForegroundColor Red
  Write-Host "Setup details were saved to $setupLogPath"
  if (-not $NoFailurePause) { Read-Host "Press Enter to close this window" | Out-Null }
  exit 1
}

$windowsPrincipal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $windowsPrincipal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  $elevationArguments = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -ConfigPath `"$ConfigPath`""
  if (-not [string]::IsNullOrWhiteSpace($AgentPath)) { $elevationArguments += " -AgentPath `"$AgentPath`"" }
  if (-not [string]::IsNullOrWhiteSpace($RealtimeAgentPath)) { $elevationArguments += " -RealtimeAgentPath `"$RealtimeAgentPath`"" }
  if ($Uninstall) { $elevationArguments += " -Uninstall" }
  if ($NoFailurePause) { $elevationArguments += " -NoFailurePause" }
  $elevated = Start-Process -FilePath powershell.exe -Verb RunAs -ArgumentList $elevationArguments -Wait -PassThru
  exit $elevated.ExitCode
}

function Invoke-RelayDeskDownload([string]$Uri, [string]$Destination, [long]$MinimumBytes = 1) {
  $lastError = $null
  for ($attempt = 1; $attempt -le 3; $attempt += 1) {
    Remove-Item $Destination -Force -ErrorAction SilentlyContinue
    try {
      $curl = Get-Command curl.exe -ErrorAction SilentlyContinue
      if ($curl) {
        & $curl.Source --fail --location --silent --show-error --retry 2 --connect-timeout 20 --output $Destination $Uri
        if ($LASTEXITCODE -ne 0) { throw "curl exited with code $LASTEXITCODE" }
      } else {
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        Invoke-WebRequest -UseBasicParsing -Uri $Uri -OutFile $Destination -TimeoutSec 180
      }
      if (-not (Test-Path $Destination)) { throw "The downloaded file was not created." }
      if ((Get-Item $Destination).Length -lt $MinimumBytes) { throw "The download was incomplete." }
      return
    } catch {
      $lastError = $_.Exception.Message
      if ($attempt -lt 3) {
        Write-Warning "Download attempt $attempt failed. Retrying..."
        Start-Sleep -Seconds (2 * $attempt)
      }
    }
  }
  throw "Could not download $Uri after three attempts: $lastError"
}

function Stop-RelayDeskAgent {
  Stop-ScheduledTask -TaskName $startupTaskName -ErrorAction SilentlyContinue
  Stop-ScheduledTask -TaskName $realtimeTaskName -ErrorAction SilentlyContinue
  Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
    Where-Object {
      $_.CommandLine -like "*RelayDesk*relaydesk-agent.mjs*" -or
      $_.CommandLine -like "*RelayDesk*relaydesk-agent.js*"
    } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Get-CimInstance Win32_Process |
    Where-Object {
      $_.Name -eq "electron.exe" -and $_.CommandLine -like "*RelayDesk*realtime-agent*"
    } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Get-CimInstance Win32_Process |
    Where-Object {
      $_.Name -eq "wscript.exe" -and (
        $_.CommandLine -like "*RelayDesk*start-control-agent.vbs*" -or
        $_.CommandLine -like "*RelayDesk*start-video-agent.vbs*" -or
        $_.CommandLine -like "*RelayDesk*start-realtime-agent.vbs*"
      )
    } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

function Write-HiddenLauncher([string]$Path, [string]$Executable, [string]$Arguments, [string]$ProcessFragment) {
  $command = ('"{0}" {1}' -f $Executable, $Arguments).Replace('"', '""')
  $workingDirectory = $installDirectory.Replace('"', '""')
  $pauseFile = (Join-Path $installDirectory "relaydesk-paused").Replace('"', '""')
  $content = @"
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
shell.CurrentDirectory = "$workingDirectory"
Function IsRunning(fragment)
  IsRunning = False
  On Error Resume Next
  Set processes = GetObject("winmgmts:").InstancesOf("Win32_Process")
  For Each item In processes
    If Not IsNull(item.CommandLine) Then
      If InStr(1, LCase(item.CommandLine), LCase(fragment), 1) > 0 Then IsRunning = True: Exit Function
    End If
  Next
  On Error GoTo 0
End Function
Do
  If Not fso.FileExists("$pauseFile") Then
    If Not IsRunning("$ProcessFragment") Then
      shell.Run "$command", 0, False
    End If
  End If
  WScript.Sleep 8000
Loop
"@
  Set-Content -Path $Path -Value $content -Encoding Unicode
}

function Register-RelayDeskStartup([string]$TaskName, [string]$LauncherPath, [string]$RunLevel, [string]$RunValueName) {
  $wscriptPath = Join-Path $env:WINDIR "System32\wscript.exe"
  $registered = $false
  try {
    $currentUser = [Security.Principal.WindowsIdentity]::GetCurrent().Name
    $action = New-ScheduledTaskAction -Execute $wscriptPath -Argument "`"$LauncherPath`"" -WorkingDirectory $installDirectory
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $currentUser
    $principal = New-ScheduledTaskPrincipal -UserId $currentUser -LogonType Interactive -RunLevel $RunLevel
    $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
    Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description "Start RelayDesk in the signed-in Windows session" -Force | Out-Null
    Start-ScheduledTask -TaskName $TaskName
    $registered = $true
  } catch {
    Add-Content -Path $setupLogPath -Value ("{0:u} STARTUP TASK WARNING {1}: {2}" -f (Get-Date), $TaskName, $_.Exception.Message) -ErrorAction SilentlyContinue
  }

  New-Item -Path $runKey -Force | Out-Null
  if ($registered) {
    Remove-ItemProperty -Path $runKey -Name $RunValueName -Force -ErrorAction SilentlyContinue
  } else {
    Set-ItemProperty -Path $runKey -Name $RunValueName -Value ('"{0}" "{1}"' -f $wscriptPath, $LauncherPath)
  }
}

if ($Uninstall) {
  Stop-RelayDeskAgent
  Remove-Item $shortcutPath -Force -ErrorAction SilentlyContinue
  Remove-Item $realtimeShortcutPath -Force -ErrorAction SilentlyContinue
  Remove-Item $supportShortcutPath -Force -ErrorAction SilentlyContinue
  Remove-Item $controlShortcutPath -Force -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $startupTaskName -Confirm:$false -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $realtimeTaskName -Confirm:$false -ErrorAction SilentlyContinue
  Remove-ItemProperty -Path $runKey -Name $runValueName -Force -ErrorAction SilentlyContinue
  Remove-ItemProperty -Path $runKey -Name $realtimeRunValueName -Force -ErrorAction SilentlyContinue
  Remove-Item $uninstallKey -Recurse -Force -ErrorAction SilentlyContinue
  Remove-Item $installDirectory -Recurse -Force -ErrorAction SilentlyContinue
  Write-Host "RelayDesk Agent was removed from this Windows account."
  exit 0
}

$node = Get-Command node.exe -ErrorAction SilentlyContinue
if (-not $node) {
  throw "Node.js 20 or later is required. Install Node.js, then run this installer again."
}
if (-not (Test-Path $ConfigPath) -and (Test-Path $installedConfigPath)) {
  $ConfigPath = $installedConfigPath
}
if ([string]::IsNullOrWhiteSpace($AgentPath)) {
  $moduleDownload = Join-Path $PSScriptRoot "relaydesk-agent.mjs"
  $legacyDownload = Join-Path $PSScriptRoot "relaydesk-agent.js"
  if (Test-Path $moduleDownload) { $AgentPath = $moduleDownload }
  elseif (Test-Path $legacyDownload) { $AgentPath = $legacyDownload }
  elseif (Test-Path $installedAgentPath) { $AgentPath = $installedAgentPath }
  else { throw "Agent file not found. Download relaydesk-agent.mjs and place it beside this installer." }
}
if (-not (Test-Path $AgentPath)) { throw "Agent file not found: $AgentPath" }
if (-not (Test-Path $ConfigPath)) { throw "Configuration file not found: $ConfigPath" }
if ([string]::IsNullOrWhiteSpace($RealtimeAgentPath) -and (Test-Path (Join-Path $installedRealtimePath "main.cjs"))) {
  $RealtimeAgentPath = $installedRealtimePath
}
$realtimeAvailable = -not [string]::IsNullOrWhiteSpace($RealtimeAgentPath) -and (Test-Path (Join-Path $RealtimeAgentPath "main.cjs"))
if (-not $realtimeAvailable) { Write-Warning "Realtime files were not supplied. The agent will use the lower-frame-rate compatibility viewer." }

$version = (& $node.Source --version).TrimStart("v").Split(".")[0]
if ([int]$version -lt 20) { throw "Node.js 20 or later is required." }

Stop-RelayDeskAgent
New-Item -ItemType Directory -Path $installDirectory -Force | Out-Null
Remove-Item $legacyRealtimeLauncherPath -Force -ErrorAction SilentlyContinue
if ([IO.Path]::GetFullPath($AgentPath) -ne [IO.Path]::GetFullPath($installedAgentPath)) {
  Copy-Item $AgentPath $installedAgentPath -Force
}
if ([IO.Path]::GetFullPath($ConfigPath) -ne [IO.Path]::GetFullPath($installedConfigPath)) {
  Copy-Item $ConfigPath $installedConfigPath -Force
}
if ($realtimeAvailable) {
  if ([IO.Path]::GetFullPath($RealtimeAgentPath) -ne [IO.Path]::GetFullPath($installedRealtimePath)) {
    Remove-Item $installedRealtimePath -Recurse -Force -ErrorAction SilentlyContinue
    Copy-Item $RealtimeAgentPath $installedRealtimePath -Recurse -Force
  }
}
if ([IO.Path]::GetFullPath($PSCommandPath) -ne [IO.Path]::GetFullPath($installedInstallerPath)) {
  Copy-Item $PSCommandPath $installedInstallerPath -Force
}
Remove-Item $statusPath -Force -ErrorAction SilentlyContinue
Remove-Item $realtimeStatusPath -Force -ErrorAction SilentlyContinue
Remove-Item $logPath -Force -ErrorAction SilentlyContinue
Remove-Item $pausePath -Force -ErrorAction SilentlyContinue

$shell = New-Object -ComObject WScript.Shell
$agentArguments = "`"$installedAgentPath`" `"$installedConfigPath`""
Write-HiddenLauncher $controlLauncherPath $node.Source $agentArguments "relaydesk-agent.mjs"
Remove-Item $controlShortcutPath -Force -ErrorAction SilentlyContinue

# Start the console-based compatibility process without creating a terminal window.
$agentStartInfo = New-Object System.Diagnostics.ProcessStartInfo
$agentStartInfo.FileName = $node.Source
$agentStartInfo.Arguments = $agentArguments
$agentStartInfo.WorkingDirectory = $installDirectory
$agentStartInfo.UseShellExecute = $false
$agentStartInfo.CreateNoWindow = $true
$agentStartInfo.WindowStyle = [System.Diagnostics.ProcessWindowStyle]::Hidden
$agentProcess = [System.Diagnostics.Process]::Start($agentStartInfo)

Write-Host "Waiting for RelayDesk Agent to connect..."
$deadline = (Get-Date).AddSeconds(25)
$connected = $false
$startupError = $null
do {
  Start-Sleep -Milliseconds 500
  $agentProcess.Refresh()
  if (Test-Path $statusPath) {
    try {
      $runtimeStatus = Get-Content $statusPath -Raw | ConvertFrom-Json
      if ($runtimeStatus.state -eq "connected") {
        $connected = $true
        break
      }
      if ($runtimeStatus.state -eq "error") {
        $startupError = $runtimeStatus.detail
        break
      }
    } catch {
      # The agent may be replacing the small status file while we read it.
    }
  }
  if ($agentProcess.HasExited) { break }
} while ((Get-Date) -lt $deadline)

if (-not $connected) {
  if ($realtimeAvailable -and $realtimeProcess -and -not $realtimeProcess.HasExited) { Stop-Process -Id $realtimeProcess.Id -Force -ErrorAction SilentlyContinue }
  if (-not $agentProcess.HasExited) { Stop-Process -Id $agentProcess.Id -Force -ErrorAction SilentlyContinue }
  if ([string]::IsNullOrWhiteSpace($startupError)) {
    $startupError = "The agent exited or could not contact the RelayDesk server."
  }
  throw "RelayDesk Agent failed to start: $startupError Check $logPath for details."
}

$realtimeReady = $false
$realtimeInstallError = $null
if ($realtimeAvailable) {
  try {
    $runtimeVersionPath = Join-Path $electronDirectory ".relaydesk-version"
    $runtimeCurrent = (Test-Path $electronPath) -and (Test-Path $runtimeVersionPath) -and ((Get-Content $runtimeVersionPath -Raw).Trim() -eq $electronVersion)
    if (-not $runtimeCurrent) {
      Write-Host "The control agent is online. Downloading the realtime video runtime (about 130 MB)..."
      $runtimeZip = Join-Path ([IO.Path]::GetTempPath()) ("RelayDesk-Electron-" + [Guid]::NewGuid().ToString("N") + ".zip")
      $checksumFile = Join-Path ([IO.Path]::GetTempPath()) ("RelayDesk-Electron-" + [Guid]::NewGuid().ToString("N") + ".sha256")
      try {
        $archiveName = "electron-v$electronVersion-win32-x64.zip"
        $releaseBase = "https://github.com/electron/electron/releases/download/v$electronVersion"
        Invoke-RelayDeskDownload "$releaseBase/$archiveName" $runtimeZip 50000000
        Invoke-RelayDeskDownload "$releaseBase/SHASUMS256.txt" $checksumFile 100
        $checksums = Get-Content $checksumFile -Raw
        $checksumLine = ($checksums -split "`n" | Where-Object { $_.Trim() -match ("^[a-fA-F0-9]{64}\s+\*?" + [Regex]::Escape($archiveName) + "$") } | Select-Object -First 1)
        if (-not $checksumLine) { throw "The official runtime checksum was not found." }
        $expectedHash = ($checksumLine.Trim() -split "\s+")[0]
        if ((Get-FileHash -Path $runtimeZip -Algorithm SHA256).Hash -ne $expectedHash) { throw "The runtime download failed SHA256 verification." }
        Remove-Item $electronDirectory -Recurse -Force -ErrorAction SilentlyContinue
        New-Item -ItemType Directory -Path $electronDirectory -Force | Out-Null
        Write-Host "Installing the realtime video runtime..."
        Expand-Archive -Path $runtimeZip -DestinationPath $electronDirectory -Force
        if (-not (Test-Path $electronPath)) { throw "The Electron runtime archive is incomplete." }
        # The release archive is authenticated with Electron's published SHA-256
        # manifest above. Electron distributions do not guarantee that the inner
        # executable reports Valid through Authenticode on every Windows policy.
        Set-Content -Path $runtimeVersionPath -Value $electronVersion -Encoding ASCII
      } finally {
        Remove-Item $runtimeZip -Force -ErrorAction SilentlyContinue
        Remove-Item $checksumFile -Force -ErrorAction SilentlyContinue
      }
    }

    $supportShortcut = $shell.CreateShortcut($supportShortcutPath)
    $supportShortcut.TargetPath = $electronPath
    $supportShortcut.Arguments = "`"$installedRealtimePath`" `"$installedConfigPath`" --show-status"
    $supportShortcut.WorkingDirectory = $installDirectory
    $supportShortcut.Description = "Open RelayDesk remote support status"
    $supportShortcut.WindowStyle = 1
    $supportShortcut.Save()

    $realtimeArguments = "`"$installedRealtimePath`" `"$installedConfigPath`" --background"
    Write-HiddenLauncher $realtimeLauncherPath $electronPath $realtimeArguments "realtime-agent"
    Register-RelayDeskStartup $realtimeTaskName $realtimeLauncherPath "Limited" $realtimeRunValueName
    Write-Host "Waiting for the RelayDesk realtime engine..."
    $realtimeDeadline = (Get-Date).AddSeconds(25)
    do {
      Start-Sleep -Milliseconds 500
      if (Test-Path $realtimeStatusPath) {
        try {
          $realtimeStatus = Get-Content $realtimeStatusPath -Raw | ConvertFrom-Json
          if ($realtimeStatus.state -in @("ready", "waiting", "connecting", "streaming")) {
            $realtimeReady = $true
            break
          }
          if ($realtimeStatus.state -eq "error") { throw $realtimeStatus.detail }
        } catch {
          if ($_.Exception.Message -notlike "*Unexpected character*") { $realtimeStartupError = $_.Exception.Message }
        }
      }
    } while ((Get-Date) -lt $realtimeDeadline)
    if (-not $realtimeReady) {
      Get-CimInstance Win32_Process | Where-Object { $_.Name -eq "electron.exe" -and $_.CommandLine -like "*RelayDesk*realtime-agent*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
      if ([string]::IsNullOrWhiteSpace($realtimeStartupError)) { $realtimeStartupError = "The realtime engine did not become ready." }
      throw $realtimeStartupError
    }
  } catch {
    $realtimeInstallError = $_.Exception.Message
    Add-Content -Path $setupLogPath -Value ("{0:u} REALTIME ERROR {1}" -f (Get-Date), $realtimeInstallError) -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $realtimeTaskName -Confirm:$false -ErrorAction SilentlyContinue
    Remove-ItemProperty -Path $runKey -Name $realtimeRunValueName -Force -ErrorAction SilentlyContinue
    Remove-Item $realtimeLauncherPath -Force -ErrorAction SilentlyContinue
    Remove-Item $realtimeShortcutPath -Force -ErrorAction SilentlyContinue
    Remove-Item $supportShortcutPath -Force -ErrorAction SilentlyContinue
  }
}

Write-HiddenLauncher $controlLauncherPath $node.Source $agentArguments "relaydesk-agent.mjs"
Remove-Item $shortcutPath -Force -ErrorAction SilentlyContinue
Remove-Item $realtimeShortcutPath -Force -ErrorAction SilentlyContinue
Register-RelayDeskStartup $startupTaskName $controlLauncherPath "Highest" $runValueName

if ($realtimeReady) {
  Write-Host "RelayDesk Agent is online and the up-to-60-FPS realtime engine is ready." -ForegroundColor Green
  Write-Host "It will now stay in the background. Use the RelayDesk tray icon to pause, view status, or exit."
} elseif ($realtimeAvailable) {
  Write-Host "RelayDesk Agent is online in compatibility mode." -ForegroundColor Yellow
  Write-Host "The realtime video component could not be installed: $realtimeInstallError" -ForegroundColor Yellow
  Write-Host "Details were saved to $setupLogPath"
  Read-Host "Press Enter to finish setup" | Out-Null
} else {
  Write-Host "RelayDesk compatibility agent is installed and online for this Windows account." -ForegroundColor Green
}
New-Item -Path $uninstallKey -Force | Out-Null
Set-ItemProperty -Path $uninstallKey -Name "DisplayName" -Value "RelayDesk Remote Support"
Set-ItemProperty -Path $uninstallKey -Name "DisplayVersion" -Value "1.9.0"
Set-ItemProperty -Path $uninstallKey -Name "Publisher" -Value "RelayDesk"
Set-ItemProperty -Path $uninstallKey -Name "InstallLocation" -Value $installDirectory
Set-ItemProperty -Path $uninstallKey -Name "UninstallString" -Value "powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$installedInstallerPath`" -Uninstall"
New-ItemProperty -Path $uninstallKey -Name "NoModify" -Value 1 -PropertyType DWord -Force | Out-Null
New-ItemProperty -Path $uninstallKey -Name "NoRepair" -Value 1 -PropertyType DWord -Force | Out-Null
Write-Host "It starts silently after every restart when this Windows user signs in and can be removed with:"
Write-Host "  powershell -ExecutionPolicy Bypass -File `"$installedInstallerPath`" -Uninstall"
exit 0
