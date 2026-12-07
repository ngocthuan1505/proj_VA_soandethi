param(
    [string]$AllowedHost = '',
    [ValidateRange(1,65535)][int]$Port = 8010,
    [string]$SecretsFile = "$env:USERPROFILE\.mach-secrets\api-keys.env",
    [switch]$Https,
    [switch]$CheckOnly
)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
if ([string]::IsNullOrWhiteSpace($AllowedHost)) {
    if ($Https) { throw 'For HTTPS, specify -AllowedHost with your proxy domain.' }
    try {
        $networks = @(Get-NetIPConfiguration -ErrorAction Stop)
    } catch {
        # .NET fallback works when the CIM networking service is unavailable.
        $networks = @(foreach ($adapter in [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
            if ($adapter.OperationalStatus -ne 'Up') { continue }
            $properties = $adapter.GetIPProperties()
            $gateways = @($properties.GatewayAddresses | Where-Object { $_.Address.AddressFamily -eq 'InterNetwork' -and $_.Address.ToString() -ne '0.0.0.0' })
            if (-not $gateways.Count) { continue }
            [pscustomobject]@{
                InterfaceAlias = $adapter.Name
                InterfaceIndex = $properties.GetIPv4Properties().Index
                IPv4DefaultGateway = $gateways
                IPv4Address = @($properties.UnicastAddresses | Where-Object { $_.Address.AddressFamily -eq 'InterNetwork' } | ForEach-Object { [pscustomobject]@{ IPAddress = $_.Address.ToString(); SkipAsSource = $false } })
                NetAdapter = [pscustomobject]@{ Status = 'Up'; HardwareInterface = ($adapter.NetworkInterfaceType -in @('Ethernet','Wireless80211') -and $adapter.Description -notmatch 'Virtual|VPN|TAP|TUN|Hyper-V|Loopback') }
            }
        })
    }
    $candidates = @(foreach ($network in $networks) {
        if (-not $network.IPv4DefaultGateway -or $network.NetAdapter.Status -ne 'Up') { continue }
        $metric = $null
        try { $metric = (Get-NetIPInterface -InterfaceIndex $network.InterfaceIndex -AddressFamily IPv4 -ErrorAction Stop | Select-Object -First 1).InterfaceMetric } catch { }
        foreach ($address in $network.IPv4Address) {
            if ($address.IPAddress -match '^(127\.|169\.254\.|0\.)' -or $address.SkipAsSource -eq $true) { continue }
            [pscustomobject]@{
                Address = $address.IPAddress
                Adapter = $network.InterfaceAlias
                Virtual = -not [bool]$network.NetAdapter.HardwareInterface
                Metric = $(if ($null -eq $metric) { 9999 } else { $metric })
                Index = $network.InterfaceIndex
            }
        }
    })
    $selectedNetwork = $candidates | Sort-Object Virtual, Metric, Index, Address | Select-Object -First 1
    if (-not $selectedNetwork) { throw 'No active IPv4 network with a gateway found. Connect Wi-Fi/Ethernet or specify -AllowedHost manually.' }
    $AllowedHost = $selectedNetwork.Address
    Write-Host "Detected network: $($selectedNetwork.Adapter)"
}
$AllowedHost = $AllowedHost.Trim()
if ($AllowedHost -match '[/,:\s*]' -or -not $AllowedHost.Trim()) {
    throw 'Enter a server domain or IP only; do not include http, a port, or *.'
}
$env:MACH_TEAM_ALLOWED_HOSTS = $AllowedHost
$env:MACH_AI_MANAGED = '1'
$env:MACH_TEAM_HTTPS = $(if ($Https) { '1' } else { '0' })
if (Test-Path -LiteralPath $SecretsFile -PathType Leaf) {
    $env:MACH_SECRETS_FILE = (Resolve-Path -LiteralPath $SecretsFile).Path
}
$networkUrl = if ($Https) { "https://${AllowedHost}" } else { "http://${AllowedHost}:$Port" }
Write-Host "Server URL for this computer and teachers: $networkUrl"
Write-Host "Login URL: $networkUrl/login"
Write-Host "If another device cannot connect, allow inbound TCP $Port in Windows Firewall on the Private network."
if ($CheckOnly) { return }
# Run under the Windows account that has signed in to AGY.
# Only discover the launcher here; model authentication is checked on real calls.
Write-Host "Backend Windows account: $env:USERNAME"
uv run --project backend --frozen --no-dev --python 3.12 python -c "import sys; sys.path.insert(0, 'backend/src'); from mach_backend.agy_cli_model import detect_agy_cli; found = detect_agy_cli(); print('AGY launcher found on server. Existing server login will be used.' if found else 'AGY launcher not found. Backend will use configured API fallbacks.'); print('Finding the launcher does not verify login or remaining quota.')"
if ($LASTEXITCODE -ne 0) { throw 'Backend startup check failed. See the error above.' }
Write-Host 'Uvicorn address 0.0.0.0 is only a listen address; do not enter it in a browser.'
Write-Host 'Starting shared server. Teachers use their own accounts and do not enter AI keys.'
Write-Host 'AI order: AGY on this server -> DeepSeek -> Gemini -> Ollama.'
$providedAdminPassword = $env:MACH_TEAM_ADMIN_PASSWORD
try {
    if (-not $providedAdminPassword) {
        $securePassword = Read-Host 'Nhap mat khau quan tri dev_test (10-200 ky tu)' -AsSecureString
        $env:MACH_TEAM_ADMIN_PASSWORD = [System.Net.NetworkCredential]::new('', $securePassword).Password
    }
    if (-not $env:MACH_TEAM_ADMIN_PASSWORD -or $env:MACH_TEAM_ADMIN_PASSWORD.Length -lt 10 -or $env:MACH_TEAM_ADMIN_PASSWORD.Length -gt 200) {
        throw 'Admin password must contain 10-200 characters.'
    }
    uv run --project backend --frozen --no-dev --python 3.12 python -m uvicorn mach_backend.team_workspace:app --app-dir backend/src --host 0.0.0.0 --port $Port --workers 1 --no-proxy-headers
    exit $LASTEXITCODE
} finally {
    if ($securePassword) { $securePassword.Dispose() }
    $env:MACH_TEAM_ADMIN_PASSWORD = $providedAdminPassword
}
