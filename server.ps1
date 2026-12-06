# EU4 Mission Tree Viewer launcher.
# Serves the viewer and your mod / EU4 folders to the browser on localhost only,
# so the browser never needs direct folder access (Chrome blocks Program Files).
param([int]$Port = 8765, [switch]$NoBrowser)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$appDir = $PSScriptRoot
$settingsFile = Join-Path $appDir 'settings.json'

function Load-Settings {
  if (Test-Path -LiteralPath $settingsFile) {
    try { return Get-Content -LiteralPath $settingsFile -Raw | ConvertFrom-Json } catch {}
  }
  return [pscustomobject]@{ mod = ''; vanilla = '' }
}
function Save-Settings($s) { $s | ConvertTo-Json | Set-Content -LiteralPath $settingsFile -Encoding UTF8 }

function Find-EU4 {
  $cands = @()
  try {
    $steam = (Get-ItemProperty 'HKCU:\Software\Valve\Steam' -ErrorAction Stop).SteamPath
    if ($steam) {
      $cands += Join-Path $steam 'steamapps\common\Europa Universalis IV'
      $vdf = Join-Path $steam 'steamapps\libraryfolders.vdf'
      if (Test-Path -LiteralPath $vdf) {
        foreach ($m in [regex]::Matches((Get-Content -LiteralPath $vdf -Raw), '"path"\s+"([^"]+)"')) {
          $cands += Join-Path ($m.Groups[1].Value -replace '\\\\', '\') 'steamapps\common\Europa Universalis IV'
        }
      }
    }
  } catch {}
  $cands += 'C:\Program Files (x86)\Steam\steamapps\common\Europa Universalis IV'
  foreach ($c in $cands) { if (Test-Path -LiteralPath (Join-Path $c 'localisation')) { return (Resolve-Path -LiteralPath $c).Path } }
  return ''
}

function Pick-Folder([string]$title, [string]$start) {
  $owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false; WindowState = 'Minimized' }
  $owner.Show(); $owner.Hide()
  $dlg = New-Object System.Windows.Forms.FolderBrowserDialog
  $dlg.Description = $title
  $dlg.ShowNewFolderButton = $false
  if ($start -and (Test-Path -LiteralPath $start)) { $dlg.SelectedPath = $start }
  $r = $dlg.ShowDialog($owner)
  $owner.Dispose()
  if ($r -eq [System.Windows.Forms.DialogResult]::OK) { return $dlg.SelectedPath }
  return $null
}

$settings = Load-Settings
if (-not $settings.vanilla -or -not (Test-Path -LiteralPath $settings.vanilla)) {
  $settings.vanilla = Find-EU4
  if (-not $settings.vanilla) {
    Write-Host 'Could not find EU4 automatically. Pick your Europa Universalis IV install folder.'
    $p = Pick-Folder 'Pick your Europa Universalis IV install folder' ''
    if ($p) { $settings.vanilla = $p }
  }
}
if (-not $settings.mod -or -not (Test-Path -LiteralPath $settings.mod)) {
  Write-Host 'Pick the mod folder (the one containing missions\ and localisation\).'
  $p = Pick-Folder 'Pick the mod folder (contains missions and localisation). Cancel to view vanilla missions only.' ([Environment]::GetFolderPath('MyDocuments'))
  $settings.mod = if ($p) { $p } else { '' }
}
Save-Settings $settings

$mime = @{ '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.css' = 'text/css; charset=utf-8'; '.json' = 'application/json; charset=utf-8'; '.md' = 'text/plain; charset=utf-8' }

function Send($res, [byte[]]$bytes, [string]$type) {
  if ($type) { $res.ContentType = $type }
  $res.Headers.Add('Cache-Control', 'no-store')
  $res.ContentLength64 = $bytes.Length
  $res.OutputStream.Write($bytes, 0, $bytes.Length)
}
function SendJson($res, $obj) { Send $res ([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $obj -Compress -Depth 4))) 'application/json; charset=utf-8' }
function RootFor([string]$name) {
  switch ($name) { 'app' { return (Join-Path $appDir 'web') }'mod' { return $settings.mod } 'vanilla' { return $settings.vanilla } }
  return $null
}

# find a free port
$listener = $null
for ($p = $Port; $p -lt $Port + 20; $p++) {
  try {
    $l = New-Object System.Net.HttpListener
    $l.Prefixes.Add("http://localhost:$p/")
    $l.Start()
    $listener = $l; $Port = $p; break
  } catch {}
}
if (-not $listener) { Write-Host "No free port found near $Port."; Read-Host 'Press Enter to exit'; exit 1 }

$url = "http://localhost:$Port/app/index.html"
Write-Host ''
Write-Host "EU4 Mission Tree Viewer is running at $url"
Write-Host "  Mod:  $(if ($settings.mod) { $settings.mod } else { '(none - vanilla only)' })"
Write-Host "  EU4:  $($settings.vanilla)"
Write-Host 'Keep this window open while you use the viewer. Close it to stop.'
if (-not $NoBrowser) { Start-Process $url }

while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  $req = $ctx.Request; $res = $ctx.Response
  try {
    if ($req.HttpMethod -ne 'GET') { $res.StatusCode = 405; $res.Close(); continue }
    $path = [Uri]::UnescapeDataString($req.Url.AbsolutePath).TrimStart('/')
    if ($path -eq '' ) { $res.Redirect('/app/index.html'); $res.Close(); continue }

    if ($path -eq '__config') {
      SendJson $res @{ mod = $settings.mod; vanilla = $settings.vanilla }
      $res.Close(); continue
    }
    if ($path -eq '__pick') {
      $kind = $req.QueryString['kind']
      $title = if ($kind -eq 'mod') { 'Pick the mod folder (contains missions and localisation)' } else { 'Pick your Europa Universalis IV install folder' }
      $chosen = Pick-Folder $title $(if ($kind -eq 'mod') { $settings.mod } else { $settings.vanilla })
      if ($chosen) {
        if ($kind -eq 'mod') { $settings.mod = $chosen } else { $settings.vanilla = $chosen }
        Save-Settings $settings
      }
      SendJson $res @{ mod = $settings.mod; vanilla = $settings.vanilla; changed = [bool]$chosen }
      $res.Close(); continue
    }

    $first, $rest = $path.Split('/', 2)
    $root = RootFor $first
    if (-not $root) { $res.StatusCode = 404; $res.Close(); continue }
    $rootFull = [IO.Path]::GetFullPath($root).TrimEnd('\')

    if ($rest -eq '__list') {
      $dir = $req.QueryString['dir']; $rec = $req.QueryString['recursive'] -ne '0'
      $full = [IO.Path]::GetFullPath((Join-Path $rootFull ($(if ($dir) { $dir } else { '.' }))))
      $items = New-Object System.Collections.Generic.List[string]
      if ($full.StartsWith($rootFull, [StringComparison]::OrdinalIgnoreCase) -and [IO.Directory]::Exists($full)) {
        $opt = if ($rec) { [IO.SearchOption]::AllDirectories } else { [IO.SearchOption]::TopDirectoryOnly }
        foreach ($f in [IO.Directory]::EnumerateFiles($full, '*', $opt)) { $items.Add($f.Substring($rootFull.Length + 1).Replace('\', '/')) }
      }
      SendJson $res @($items)
      $res.Close(); continue
    }

    $full = [IO.Path]::GetFullPath((Join-Path $rootFull $rest))
    if (-not $full.StartsWith($rootFull + '\', [StringComparison]::OrdinalIgnoreCase) -or -not [IO.File]::Exists($full)) {
      $res.StatusCode = 404; $res.Close(); continue
    }
    $ext = [IO.Path]::GetExtension($full).ToLower()
    Send $res ([IO.File]::ReadAllBytes($full)) $mime[$ext]
  } catch {
    try { $res.StatusCode = 500 } catch {}
  }
  try { $res.Close() } catch {}
}
