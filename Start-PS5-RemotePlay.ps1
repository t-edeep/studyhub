param(
    [int]$Port = 5196,
    [string]$GitHubPagesUrl = ""
)

$ErrorActionPreference = "Stop"
$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $RootDir

# Auto-detect the user's GitHub Pages URL from tools\github-pages-url.txt or git remote origin
if ([string]::IsNullOrWhiteSpace($GitHubPagesUrl)) {
    $SavedPagesFile = Join-Path $RootDir "tools\github-pages-url.txt"
    if (Test-Path $SavedPagesFile) {
        $GitHubPagesUrl = (Get-Content $SavedPagesFile -Raw -ErrorAction SilentlyContinue).Trim()
    }
}
if ([string]::IsNullOrWhiteSpace($GitHubPagesUrl)) {
    try {
        $originUrl = (git -C $RootDir remote get-url origin 2>$null).Trim()
        if ($originUrl -match "github\.com[:/]([^/]+)/([^/.]+?)(?:\.git)?$") {
            $ghUser = $Matches[1].ToLowerInvariant()
            $ghRepo = $Matches[2]
            $GitHubPagesUrl = "https://$ghUser.github.io/$ghRepo/"
        }
    } catch {}
}
if ([string]::IsNullOrWhiteSpace($GitHubPagesUrl)) {
    $GitHubPagesUrl = "https://YOUR-USERNAME.github.io/remote-play-larp/"
}

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "   PS5 Remote Play - Windows PC Bridge & HTTPS Tunnel" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host ""

# 1. Detect primary LAN IPv4 address
$LanIp = (
    Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object {
        $_.IPAddress -notlike "127.*" -and
        $_.IPAddress -notlike "169.254.*" -and
        $_.InterfaceAlias -notmatch "Loopback|vEthernet|WSL|Docker|VMware"
    } |
    Select-Object -First 1 -ExpandProperty IPAddress
)
if (-not $LanIp) { $LanIp = "localhost" }

# 2. Ensure cloudflared.exe is available for HTTPS -> iPad Safari (GitHub Pages) support
$ToolsDir = Join-Path $RootDir "tools"
if (-not (Test-Path $ToolsDir)) { New-Item -ItemType Directory -Path $ToolsDir | Out-Null }
$CloudflaredExe = Join-Path $ToolsDir "cloudflared.exe"

if (-not (Test-Path $CloudflaredExe)) {
    $ExistingCf = Get-Command cloudflared -ErrorAction SilentlyContinue
    if ($ExistingCf) {
        $CloudflaredExe = $ExistingCf.Source
    } else {
        Write-Host "[1/3] Downloading Cloudflare Quick Tunnel (for HTTPS GitHub Pages -> PC link)..." -ForegroundColor Yellow
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        Invoke-WebRequest -Uri "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe" -OutFile $CloudflaredExe
    }
}

# 3. Start Backend Server (pre-published exe if available, otherwise dotnet run)
$PublishedExe = Join-Path $RootDir "pc-server\RemotePlay.exe"
$UserDotnet = Join-Path $env:USERPROFILE ".dotnet\dotnet.exe"
$SystemDotnet = (Get-Command dotnet -ErrorAction SilentlyContinue).Source

$env:ASPNETCORE_URLS = "http://0.0.0.0:$Port"
$env:ASPNETCORE_ENVIRONMENT = "Production"
$env:CORS__AllowAllOrigins = "true"
if ($LanIp -ne "localhost") {
    $env:WebRTC__PublicIp = $LanIp
}
$env:WebRTC__IcePortMin = "40200"
$env:WebRTC__IcePortMax = "40400"

$BackendLog = Join-Path $ToolsDir "backend.log"
$BackendErrLog = Join-Path $ToolsDir "backend.err.log"
if (Test-Path $BackendLog) { Remove-Item $BackendLog -Force -ErrorAction SilentlyContinue }
if (Test-Path $BackendErrLog) { Remove-Item $BackendErrLog -Force -ErrorAction SilentlyContinue }

if (Test-Path $PublishedExe) {
    Write-Host "[2/3] Starting pre-built PS5 Remote Play PC server on port $Port..." -ForegroundColor Green
    $BackendProc = Start-Process -FilePath $PublishedExe -WorkingDirectory (Split-Path $PublishedExe -Parent) -RedirectStandardOutput $BackendLog -RedirectStandardError $BackendErrLog -NoNewWindow -PassThru
} elseif (Test-Path $UserDotnet) {
    Write-Host "[2/3] Starting PS5 Remote Play PC server via .NET SDK on port $Port..." -ForegroundColor Green
    $BackendProc = Start-Process -FilePath $UserDotnet -ArgumentList "run --project `"$RootDir\RemotePlay\RemotePlay.csproj`"" -WorkingDirectory $RootDir -RedirectStandardOutput $BackendLog -RedirectStandardError $BackendErrLog -NoNewWindow -PassThru
} elseif ($SystemDotnet) {
    Write-Host "[2/3] Starting PS5 Remote Play PC server via system dotnet on port $Port..." -ForegroundColor Green
    $BackendProc = Start-Process -FilePath $SystemDotnet -ArgumentList "run --project `"$RootDir\RemotePlay\RemotePlay.csproj`"" -WorkingDirectory $RootDir -RedirectStandardOutput $BackendLog -RedirectStandardError $BackendErrLog -NoNewWindow -PassThru
} else {
    Write-Host "ERROR: Neither pc-server\RemotePlay.exe nor .NET 10 SDK was found." -ForegroundColor Red
    exit 1
}

# Wait for backend health endpoint
Write-Host "      Waiting for PC backend to come online..." -ForegroundColor Gray
$BackendReady = $false
for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Seconds 1
    try {
        $resp = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/health" -TimeoutSec 2 -ErrorAction Stop
        if ($resp.status -eq "ok") {
            $BackendReady = $true
            break
        }
    } catch {}
}

if (-not $BackendReady) {
    Write-Host "WARNING: Backend took longer than expected to respond on port $Port. Check tools\backend.err.log if issues occur." -ForegroundColor Yellow
} else {
    Write-Host "      PC Backend is ONLINE (LAN IP: $LanIp, Port: $Port)!" -ForegroundColor Green
}

# 4. Start Cloudflare HTTPS Quick Tunnel so GitHub Pages (https://*.github.io) works on iPad Safari without Mixed Content blocking
$TunnelLog = Join-Path $ToolsDir "tunnel.log"
if (Test-Path $TunnelLog) { Remove-Item $TunnelLog -Force -ErrorAction SilentlyContinue }

Write-Host "[3/3] Starting free HTTPS tunnel for GitHub Pages / iPad Safari..." -ForegroundColor Green
$TunnelProc = Start-Process -FilePath $CloudflaredExe -ArgumentList "tunnel --url http://127.0.0.1:$Port --no-autoupdate --logfile `"$TunnelLog`"" -WindowStyle Hidden -PassThru

$TunnelUrl = $null
for ($i = 0; $i -lt 25; $i++) {
    Start-Sleep -Seconds 1
    if (Test-Path $TunnelLog) {
        $content = Get-Content $TunnelLog -Raw -ErrorAction SilentlyContinue
        if ($content -match "(https://[a-zA-Z0-9-]+\.trycloudflare\.com)") {
            $TunnelUrl = $Matches[1]
            break
        }
    }
}

Write-Host ""
Write-Host "============================================================" -ForegroundColor Green
Write-Host "   READY! KEEP THIS WINDOW OPEN WHILE PLAYING YOUR PS5" -ForegroundColor Green
Write-Host "============================================================" -ForegroundColor Green
Write-Host ""
Write-Host "  PC LAN IP (WebRTC Direct Video):  $LanIp" -ForegroundColor White

if ($TunnelUrl) {
    $CleanPages = $GitHubPagesUrl.TrimEnd('/')
    $MagicLink = "$CleanPages/#/login?backend=$([uri]::EscapeDataString($TunnelUrl))"
    Write-Host "  PC HTTPS Backend Tunnel URL:      $TunnelUrl" -ForegroundColor Yellow
    Write-Host ""
    Write-Host "  >>> OPEN THIS LINK ON YOUR iPAD (GitHub Pages): <<<" -ForegroundColor Cyan
    Write-Host "  $MagicLink" -ForegroundColor Cyan
    Write-Host ""
    Write-Host "  (Or open $CleanPages/ on your iPad and paste: $TunnelUrl)" -ForegroundColor Gray
} else {
    Write-Host "  WARNING: Could not detect Cloudflare HTTPS tunnel URL (check internet connection)." -ForegroundColor Yellow
}

Write-Host ""
Write-Host "  Local Home Wi-Fi Direct Backup URL (no internet needed):" -ForegroundColor Gray
Write-Host "  http://${LanIp}:$Port/" -ForegroundColor Gray
Write-Host ""
Write-Host "Press Ctrl+C or close this window to stop the PS5 PC server." -ForegroundColor DarkGray

try {
    while (-not $BackendProc.HasExited) {
        Start-Sleep -Seconds 2
    }
} finally {
    if ($TunnelProc -and -not $TunnelProc.HasExited) {
        Stop-Process -Id $TunnelProc.Id -Force -ErrorAction SilentlyContinue
    }
    if ($BackendProc -and -not $BackendProc.HasExited) {
        Stop-Process -Id $BackendProc.Id -Force -ErrorAction SilentlyContinue
    }
}
