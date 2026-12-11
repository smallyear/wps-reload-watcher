# ReloadWatcher offline add-in installer for Windows.
# Output is English on purpose: PowerShell 5.1 may misread UTF-8 .ps1 files,
# and garbled Chinese in the console is worse than no Chinese at all.
#
# Usage:  install-windows.bat            (double click)
#         powershell -ExecutionPolicy Bypass -File install-windows.ps1 -Uninstall

param(
    [switch]$Uninstall,
    [switch]$Yes
)

$ErrorActionPreference = 'Stop'
$Name = 'ReloadWatcher'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$SrcBase = Join-Path $Root 'jsaddons'

function Say($msg) { Write-Host $msg }
function Warn($msg) { Write-Host "[!] $msg" -ForegroundColor Yellow }
function Fail($msg) { Write-Host "[x] $msg" -ForegroundColor Red; exit 1 }

# ---- locate source ----
$srcDir = Get-ChildItem -Path $SrcBase -Directory -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -like ($Name + '_*') } |
    Select-Object -First 1

if (-not $Uninstall -and -not $srcDir) {
    Fail "Add-in folder not found. Expected $SrcBase\$Name`_<version>"
}
$destName = if ($srcDir) { $srcDir.Name } else { $null }
$version = if ($destName) { $destName.Substring($Name.Length + 1) } else { '' }

# ---- target: %APPDATA%\kingsoft\wps\jsaddons ----
$destRoot = Join-Path $env:APPDATA 'kingsoft\wps\jsaddons'

Say ""
Say "Target: $destRoot"
if (-not $Uninstall) { Say "Package: $destName" }
Say ""

if (-not $Yes) {
    $ans = Read-Host "Continue? [Y/n]"
    if ($ans -match '^(n|no)$') { Say "Cancelled."; exit 0 }
}

New-Item -ItemType Directory -Force -Path $destRoot | Out-Null
$pub = Join-Path $destRoot 'publish.xml'

# ---- uninstall ----
if ($Uninstall) {
    Get-ChildItem -Path $destRoot -Directory -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -like ($Name + '_*') } |
        ForEach-Object { Remove-Item $_.FullName -Recurse -Force; Say "Removed $($_.Name)" }

    if (Test-Path $pub) {
        Copy-Item $pub "$pub.bak.$(Get-Date -Format 'yyyyMMddHHmmss')"
        [xml]$doc = Get-Content $pub -Raw
        $nodes = @($doc.jsplugins.SelectNodes('jsplugin | jspluginonline') |
            Where-Object { $_.GetAttribute('name') -eq $Name })
        foreach ($n in $nodes) { [void]$doc.jsplugins.RemoveChild($n) }
        $doc.Save($pub)
        Say "Removed $Name from publish.xml"
    }
    Say ""
    Say "Done. Restart WPS and the tab will be gone."
    exit 0
}

# ---- install ----
# remove stale versions first, otherwise WPS may load the old folder
Get-ChildItem -Path $destRoot -Directory -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -like ($Name + '_*') -and $_.Name -ne $destName } |
    ForEach-Object { Remove-Item $_.FullName -Recurse -Force; Say "Removed stale $($_.Name)" }

$target = Join-Path $destRoot $destName
if (Test-Path $target) { Remove-Item $target -Recurse -Force }
Copy-Item $srcDir.FullName $target -Recurse -Force
Say "Installed $destName"

# ---- merge publish.xml, keep entries that belong to other add-ins ----
if (Test-Path $pub) {
    Copy-Item $pub "$pub.bak.$(Get-Date -Format 'yyyyMMddHHmmss')"
    [xml]$doc = Get-Content $pub -Raw
} else {
    [xml]$doc = '<jsplugins></jsplugins>'
}
if (-not $doc.jsplugins) {
    $rootNode = $doc.CreateElement('jsplugins')
    [void]$doc.AppendChild($rootNode)
}

$nodes = @($doc.jsplugins.SelectNodes('jsplugin | jspluginonline') |
    Where-Object { $_.GetAttribute('name') -eq $Name })
foreach ($n in $nodes) { [void]$doc.jsplugins.RemoveChild($n) }

foreach ($t in @('wps', 'et', 'wpp')) {
    $el = $doc.CreateElement('jsplugin')
    $el.SetAttribute('name', $Name)
    $el.SetAttribute('type', $t)
    $el.SetAttribute('url', $destName)
    $el.SetAttribute('version', $version)
    $el.SetAttribute('enable', 'enable_dev')
    $el.SetAttribute('install', 'null')
    $el.SetAttribute('customDomain', '')
    [void]$doc.jsplugins.AppendChild($el)
}
$doc.Save($pub)
Say "Updated publish.xml"

# ---- fix authaddin.json: WPS records a per-component on/off switch by name.
#      A stale entry left over from a removed old version can be enable:false,
#      and that component then never loads (et is the usual victim).
$auth = Join-Path $destRoot 'authaddin.json'
if (Test-Path $auth) {
    try {
        Copy-Item $auth "$auth.bak.$(Get-Date -Format 'yyyyMMddHHmmss')" -Force
        $j = Get-Content $auth -Raw -Encoding UTF8 | ConvertFrom-Json
        $n = 0
        foreach ($comp in $j.PSObject.Properties) {
            if ($comp.Value -isnot [PSCustomObject]) { continue }
            foreach ($e in $comp.Value.PSObject.Properties) {
                if ($e.Name -eq 'namelist') { continue }
                $v = $e.Value
                if ($v -is [PSCustomObject] -and $v.name -eq $Name -and $v.enable -ne $true) {
                    $v.enable = $true
                    $n++
                }
            }
        }
        if ($n -gt 0) {
            $text = $j | ConvertTo-Json -Depth 10
            [System.IO.File]::WriteAllText($auth, $text, (New-Object System.Text.UTF8Encoding($false)))
            Say "authaddin.json: enabled $n record(s)"
        }
    } catch {
        Say "authaddin.json: skipped ($($_.Exception.Message))"
    }
}

Say ""
Say "Done. Next:"
Say "  1. Quit WPS completely, then start it again"
Say "  2. A 'ReloadWatcher' tab should appear on the ribbon"
Say "  3. If not: Developer Tools -> WPS Add-ins, enable ReloadWatcher there"
Say "  4. If still not: send the contents of $pub to the developer"
Say ""
Say "Uninstall: install-windows.bat /uninstall"
