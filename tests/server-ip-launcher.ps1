$ErrorActionPreference = 'Stop'
$launcher = Join-Path $PSScriptRoot '..\CHAY_MAY_CHU.ps1'
function Get-NetIPConfiguration {
    param($ErrorAction)
    @(
        [pscustomobject]@{ InterfaceAlias='VPN'; InterfaceIndex=1; IPv4DefaultGateway='gateway'; IPv4Address=@([pscustomobject]@{IPAddress='10.1.1.2'}); NetAdapter=[pscustomobject]@{Status='Up';HardwareInterface=$false} },
        [pscustomobject]@{ InterfaceAlias='Wi-Fi'; InterfaceIndex=2; IPv4DefaultGateway='gateway'; IPv4Address=@([pscustomobject]@{IPAddress='169.254.1.2'},[pscustomobject]@{IPAddress='192.168.40.25'}); NetAdapter=[pscustomobject]@{Status='Up';HardwareInterface=$true} }
    )
}
function Get-NetIPInterface {
    param($InterfaceIndex,$AddressFamily,$ErrorAction)
    [pscustomobject]@{ InterfaceMetric=10 }
}
& $launcher -CheckOnly
if ($env:MACH_TEAM_ALLOWED_HOSTS -ne '192.168.40.25') { throw 'Auto IP did not prefer Wi-Fi or excluded link-local incorrectly.' }
& $launcher -AllowedHost '192.168.50.10' -Port 8011 -CheckOnly
if ($env:MACH_TEAM_ALLOWED_HOSTS -ne '192.168.50.10') { throw 'Manual override failed.' }
function Get-NetIPConfiguration { param($ErrorAction) @() }
$failed = $false
try { & $launcher -CheckOnly } catch { $failed = $true }
if (-not $failed) { throw 'Missing network must fail before launching backend.' }
Write-Host 'IP launcher checks passed.'
