<#
.SYNOPSIS
    Standalone Windows Bootstrap
    Handles: Prereqs, SSH Keygen, GitHub Clone, Scoop apps, VS Tools, and Rust.
#>

$ErrorActionPreference = "Stop"

if (!([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole] "Administrator")) {
    Write-Host ":: Elevation required. Restarting as Admin..." -ForegroundColor Yellow
    Start-Process powershell.exe "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`"" -Verb RunAs
    Exit
}

Write-Host ":: Starting Windows Setup..." -ForegroundColor Cyan

$gitEmail = $null
$gitUsername = $null

if (Get-Command git -ErrorAction SilentlyContinue) {
    Write-Host ":: Checking existing Git configuration..." -ForegroundColor DarkGray
    $gitEmail = (git config --global user.email 2>$null).Trim()
    $gitUsername = (git config --global user.name 2>$null).Trim()
}

if ([string]::IsNullOrWhiteSpace($gitEmail)) {
    $gitEmail = Read-Host ":: Enter your email for Git and SSH"
    if ([string]::IsNullOrWhiteSpace($gitEmail)) {
        Write-Error "Email is required for setup. Exiting."
        exit 1
    }
} else {
    Write-Host "   -> Found existing Git email: $gitEmail" -ForegroundColor DarkGray
}

if ([string]::IsNullOrWhiteSpace($gitUsername)) {
    $gitUsername = Read-Host ":: Enter your username for Git"
    if ([string]::IsNullOrWhiteSpace($gitUsername)) {
        Write-Error "Username is required for setup. Exiting."
        exit 1
    }
} else {
    Write-Host "   -> Found existing Git username: $gitUsername" -ForegroundColor DarkGray
}

Write-Host ":: Checking VBScript Capability..." -ForegroundColor Green
try {
    $vbsCap = Get-WindowsCapability -Online -Name "VBSCRIPT~~~~" -ErrorAction Stop
    if ($vbsCap.State -ne "Installed") {
        Write-Host "   -> Installing VBScript..."
        $result = DISM /Online /Add-Capability /CapabilityName:VBSCRIPT~~~~
        if ($LASTEXITCODE -ne 0) { throw "DISM failed to install VBScript." }
    } else {
        Write-Host "   -> VBScript already installed." -ForegroundColor DarkGray
    }
} catch {
    Write-Host "!! CRITICAL ERROR: VBScript is missing and cannot be installed. !!" -ForegroundColor Red
    Write-Host "   This often happens on modified Windows ISOs (Tiny11, AtlasOS)."
    Write-Host "   Some legacy tools may fail."
    $response = Read-Host "   Do you want to continue anyway? (y/n)"
    if ($response -ne 'y') { exit 1 }
}

Write-Host ":: Enabling Developer Mode..." -ForegroundColor Green
$devModePath = "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\AppModelUnlock"
if (-not (Test-Path $devModePath)) { New-Item -Path $devModePath -Force | Out-Null }
Set-ItemProperty -Path $devModePath -Name "AllowDevelopmentWithoutDevLicense" -Value 1 -Type DWord
Write-Host "   -> Developer Mode Enabled." -ForegroundColor DarkGray

try {
    Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser -Force -ErrorAction Stop
} catch {
    # Ignore "overridden" errors, as they mean success for the registry change
    if ($_.Exception.Message -like "*overridden*") {
        Write-Host "   -> Execution Policy set (effective next session)." -ForegroundColor DarkGray
    } else {
        Write-Warning "Could not set Execution Policy: $($_.Exception.Message)"
    }
}

Write-Host ":: Applying Windows Preferences..." -ForegroundColor Green

Write-Host ":: Running Microsoft Activation Scripts (HWID)..." -ForegroundColor Green
try {
    & ([ScriptBlock]::Create((irm https://get.activated.win))) /hwid
    Write-Host "   -> Activation routine complete." -ForegroundColor DarkGray
} catch {
    Write-Warning "Failed to run activation script!"
}

$themeKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"
if (-not (Test-Path $themeKey)) { New-Item -Path $themeKey -Force | Out-Null }
Set-ItemProperty -Path $themeKey -Name "SystemUsesLightTheme" -Value 0 -Type DWord -Force
Set-ItemProperty -Path $themeKey -Name "AppsUseLightTheme" -Value 0 -Type DWord -Force
Write-Host "   -> Dark Mode enabled." -ForegroundColor DarkGray

Write-Host ":: Enforcing Edge Policies..." -ForegroundColor Green
$edgePolicy = "HKLM:\SOFTWARE\Policies\Microsoft\Edge"
if (-not (Test-Path $edgePolicy)) { New-Item -Path $edgePolicy -Force | Out-Null }
Set-ItemProperty -Path $edgePolicy -Name "PasswordManagerEnabled" -Value 0 -Type DWord -Force
Write-Host "   -> Edge Password Manager disabled via Policy." -ForegroundColor DarkGray

Write-Host ":: Configuring File Explorer..." -ForegroundColor Green
$explorerKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced"
if (-not (Test-Path $explorerKey)) { New-Item -Path $explorerKey -Force | Out-Null }
Set-ItemProperty -Path $explorerKey -Name "Hidden" -Value 1 -Type DWord -Force
Set-ItemProperty -Path $explorerKey -Name "HideFileExt" -Value 0 -Type DWord -Force

Write-Host "   -> Hidden files and file extensions are now visible." -ForegroundColor DarkGray

$contentKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\ContentDeliveryManager"
if (-not (Test-Path $contentKey)) { New-Item -Path $contentKey -Force | Out-Null }
Set-ItemProperty -Path $contentKey -Name "SubscribedContent-338387Enabled" -Value 0 -Type DWord -Force
Set-ItemProperty -Path $contentKey -Name "SubscribedContent-310093Enabled" -Value 0 -Type DWord -Force
Set-ItemProperty -Path $contentKey -Name "SystemPaneSuggestionsEnabled" -Value 0 -Type DWord -Force
Write-Host "   -> Windows tips/ads/suggestions disabled." -ForegroundColor DarkGray

Write-Host ":: Disabling OneDrive..." -ForegroundColor Green
Stop-Process -Name "OneDrive" -ErrorAction SilentlyContinue
$odPolicyKey = "HKLM:\SOFTWARE\Policies\Microsoft\Windows\OneDrive"
if (-not (Test-Path $odPolicyKey)) { New-Item -Path $odPolicyKey -Force | Out-Null }
Set-ItemProperty -Path $odPolicyKey -Name "DisableFileSyncNGSC" -Value 1 -Type DWord -Force
$runKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"
Remove-ItemProperty -Path $runKey -Name "OneDrive" -ErrorAction SilentlyContinue
Write-Host "   -> OneDrive disabled via Group Policy registry key." -ForegroundColor DarkGray

Write-Host ":: Configuring Dynamic Timezone & Sync..." -ForegroundColor Green

# Enable System Location Services (Strict dependency for auto-timezone)
$locationPath = "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\location"
if (-not (Test-Path $locationPath)) { New-Item -Path $locationPath -Force | Out-Null }
Set-ItemProperty -Path $locationPath -Name "Value" -Value "Allow" -Type String -Force
Write-Host "   -> System Location Consent: Granted." -ForegroundColor DarkGray

Set-Service -Name tzautoupdate -StartupType Automatic
Start-Service -Name tzautoupdate -ErrorAction SilentlyContinue
Write-Host "   -> Auto Time Zone Updater: Running." -ForegroundColor DarkGray

Set-Service -Name W32Time -StartupType Automatic
Start-Service -Name W32Time -ErrorAction SilentlyContinue

Write-Host "   -> Forcing NTP Time Sync..." -ForegroundColor DarkGray
$syncResult = w32tm /resync /force 2>&1 | Out-String
if ($syncResult -match "successfully") {
    Write-Host "   -> Time synced successfully." -ForegroundColor DarkGray
} else {
    Write-Warning "Time sync requested but pending network/service availability."
}

if (-not (Get-Command scoop -ErrorAction SilentlyContinue)) {
    Write-Host ":: Installing Scoop..." -ForegroundColor Cyan
    & ([ScriptBlock]::Create((irm get.scoop.sh))) -RunAsAdmin
} else {
    Write-Host ":: Updating Scoop..." -ForegroundColor DarkGray
    scoop update
}

# Install git first (required for scoop buckets)
scoop install git

$buckets = @("extras", "nerd-fonts", "versions") 
$currentBuckets = scoop bucket list
foreach ($bucket in $buckets) {
    if ($currentBuckets -notmatch $bucket) {
        scoop bucket add $bucket
    }
}

$scoopPackages = @(
    "pwsh", "llvm", "sccache", "cmake", "rustup", "qbittorrent",
    "dotnet-sdk", "flatc", "JetBrainsMono-NF", "cursor-latest",
    "fastfetch", "opencode-desktop", "mise"
)

Write-Host ":: Installing Scoop Packages..." -ForegroundColor Green
foreach ($pkg in $scoopPackages) {
    if (-not (scoop list $pkg)) {
        Write-Host "   -> Installing $pkg"
        scoop install $pkg
    }
}

winget install --exact --id Microsoft.AzureCLI

Write-Host ":: Checking Visual Studio Build Tools..." -ForegroundColor Green
$vsInfo = winget list --id Microsoft.VisualStudio.BuildTools --source winget | Out-String
if ($vsInfo -notmatch "Microsoft.VisualStudio.BuildTools") {
    Write-Host "   -> Installing VS Build Tools (C++ desktop dev enabled)..."

    $args = "--add Microsoft.VisualStudio.Workload.VCTools --includeRecommended --passive --wait"
    winget install --id Microsoft.VisualStudio.2022.BuildTools --source winget --force --override $args

    Write-Host "   -> Verifying installation completion..." -NoNewline
    while (Get-Process "vs_installer" -ErrorAction SilentlyContinue) {
        Start-Sleep -Seconds 5
        Write-Host "." -NoNewline
    }
    Write-Host " Done."
} else {
    Write-Host "   -> VS Build Tools appear to be installed." -ForegroundColor DarkGray
}

$storeApps = @(
    "9PFXXSHC64H3"
)

Write-Host ":: Installing Microsoft Store Apps..." -ForegroundColor Green
foreach ($appId in $storeApps) {
    winget list --id $appId --source msstore > $null 2>&1
    if ($LASTEXITCODE -ne 0) {
        Write-Host "   -> Installing Store App: $appId"
        winget install --id $appId --source msstore --accept-package-agreements --accept-source-agreements
    } else {
        Write-Host "   -> $appId already installed." -ForegroundColor DarkGray
    }
}

$env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")

if ((Get-Command sccache -ErrorAction SilentlyContinue) -or (scoop list sccache)) {
    if ([System.Environment]::GetEnvironmentVariable('RUSTC_WRAPPER', 'User') -ne 'sccache') {
        Write-Host "   -> Setting RUSTC_WRAPPER to sccache (User scope)..."
        [System.Environment]::SetEnvironmentVariable('RUSTC_WRAPPER', 'sccache', 'User')
    }
    $env:RUSTC_WRAPPER = 'sccache' 
    $env:SCCACHE_CACHE_SIZE = '50G'
} else {
    Write-Warning "sccache command not found! RUSTC_WRAPPER was NOT set."
}

Write-Host ":: Configuring mise in pwsh profile..." -ForegroundColor Green

if (Get-Command pwsh -ErrorAction SilentlyContinue) {
    # We pass a script block directly into a pwsh sub-process.
    # This guarantees $PROFILE resolves to the PS7 path and avoids PS5.1 encoding quirks.
    $MiseSetupScript = @'
    $ErrorActionPreference = "Stop"
    $miseInitStr = '(&mise activate pwsh) | Out-String | Invoke-Expression'
    
    if (-not (Test-Path $PROFILE)) {
        $profileDir = Split-Path $PROFILE -Parent
        if (-not (Test-Path $profileDir)) { New-Item -ItemType Directory -Path $profileDir -Force | Out-Null }
        New-Item -ItemType File -Path $PROFILE -Force | Out-Null
    }

    $profileContent = Get-Content $PROFILE -Raw -ErrorAction SilentlyContinue
    if ([string]::IsNullOrWhiteSpace($profileContent) -or $profileContent -notmatch 'mise activate pwsh') {
        if (-not [string]::IsNullOrWhiteSpace($profileContent) -and -not $profileContent.EndsWith("`n")) {
            Add-Content -Path $PROFILE -Value "" -NoNewline
            Add-Content -Path $PROFILE -Value "`n"
        }
        Add-Content -Path $PROFILE -Value $miseInitStr
        Write-Output "true"
    } else {
        Write-Output "false"
    }
'@

    $setupResult = & pwsh -NoProfile -Command $MiseSetupScript
    
    if ($setupResult -eq "true") {
        Write-Host "   -> Added mise init to pwsh profile." -ForegroundColor DarkGray
    } elseif ($setupResult -eq "false") {
        Write-Host "   -> mise init already exists in pwsh profile." -ForegroundColor DarkGray
    } else {
        Write-Warning "Unexpected output while configuring mise profile."
    }
} else {
    Write-Warning "pwsh not found! Could not configure mise profile."
}

Write-Host ":: Configuring SSH..." -ForegroundColor Green

$sshAgent = Get-Service -Name ssh-agent
if ($sshAgent.StartType -ne 'Automatic') { Set-Service -Name ssh-agent -StartupType Automatic }
if ($sshAgent.Status -ne 'Running') { Start-Service ssh-agent }

$sshDir = "$env:USERPROFILE\.ssh"
if (-not (Test-Path $sshDir)) { New-Item -ItemType Directory -Path $sshDir -Force | Out-Null }

$sshKeyFile = "$sshDir\id_ed25519"
if (-not (Test-Path $sshKeyFile)) {
    Write-Host "   -> Generating new SSH Key for $gitEmail..."
    ssh-keygen -t ed25519 -C $gitEmail -f $sshKeyFile -N '""'
}

if (Test-Path $sshKeyFile) {
    # ssh-add writes success messages to stderr
    # We temporarily change the error policy for this specific command.
    $oldEAP = $ErrorActionPreference
    $ErrorActionPreference = 'SilentlyContinue'
    ssh-add $sshKeyFile
    $ErrorActionPreference = $oldEAP
}

Write-Host ":: Configuring Git..." -ForegroundColor Green
git config --global user.email $gitEmail
git config --global user.name $gitUsername
git config --global core.autocrlf input

$repoPath = "$env:USERPROFILE\conf.nix"
if (-not (Test-Path $repoPath)) {
    if (Test-Path "$sshKeyFile.pub") {
        $pubKey = Get-Content "$sshKeyFile.pub"
        $pubKey | Set-Clipboard
        Write-Host "`n------------------------------------------------------------" -ForegroundColor Yellow
        Write-Host "PUBLIC KEY COPIED TO CLIPBOARD" -ForegroundColor Yellow
        Write-Host "1. Go to https://github.com/settings/ssh/new"
        Write-Host "2. Paste the key and save."
        Write-Host "------------------------------------------------------------" -ForegroundColor Yellow
        
        Pause ":: Press Enter once you have added the key to GitHub..."
    }

    Write-Host ":: Cloning conf.nix repo..." -ForegroundColor Green
    try {
        git clone --quiet git@github.com:mippbipp/conf.nix.git $repoPath
    } catch {
        Write-Error "Failed to clone repository. Did you add the SSH key to GitHub?"
        exit 1
    }
} else {
    Write-Host ":: Repo already exists at $repoPath" -ForegroundColor DarkGray
}

Write-Host ":: Setting up Rust (MSVC)..." -ForegroundColor Green

Set-ExecutionPolicy Unrestricted -Scope Process; iex (iwr "https://raw.githubusercontent.com/cargo-bins/cargo-binstall/main/install-from-binstall-release.ps1").Content

if (Get-Command rustup -ErrorAction SilentlyContinue) {
    rustup default nightly

    function Install-Crate ($CrateName, $BinaryName) {
        if (Get-Command $BinaryName -ErrorAction SilentlyContinue) {
            Write-Host "   -> $BinaryName already installed." -ForegroundColor DarkGray
        } else {
            Write-Host "   -> Installing $CrateName..."
            cargo binstall $CrateName -y
        }
    }
    Install-Crate "tree-sitter-cli" "tree-sitter"
    Install-Crate "trusted-signing-cli" "trusted-signing-cli"
} else {
    Write-Warning "Rustup command not found! Skipping Rust configuration and tool installation."
}

Write-Host "`n:: SETUP COMPLETE! ::" -ForegroundColor Cyan
Write-Host "Please reboot to ensure all changes (especially Path vars) take effect." -ForegroundColor Gray
Start-Sleep -Seconds 3
