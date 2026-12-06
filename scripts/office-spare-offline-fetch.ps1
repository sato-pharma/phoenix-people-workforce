<#
.SYNOPSIS
  Downloads, on THIS laptop, the four installers the office-spare setup needs, so the office PC needs no download at all
  (6 Dec 2026, 08:0x Cairo: the setup stopped on the office PC with "The remote name could not be resolved:
  'api.github.com'" after the Windows Update route also failed - that PC's own name lookups fail, while this laptop on
  the same office Wi-Fi "605" resolves every one).
  Into ~/.claude/office-spare-offline (a folder of its own; nothing here is run on this laptop):
    - OpenSSH-Win64-v*.msi   remote login, Microsoft's own build (github.com/PowerShell/Win32-OpenSSH), signature checked
    - Git-*-64-bit.exe       Git for Windows (github.com/git-for-windows/git), signature AND published SHA-256 checked
    - node-v24.*-x64.msi     Node.js 24 (nodejs.org), checked against nodejs.org's SHASUMS256.txt
    - pnpm-11.13.1.tgz       pnpm, the project's version (registry.npmjs.org via npm pack, which checks its integrity)
  and manifest.txt (name + SHA-256 of each), which the setup on the office PC checks again before running anything.
  office-spare-usb-writer.ps1 copies the folder to <stick>\phoenix\offline. Exit 0 all four fetched and checked.
#>
$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$out = Join-Path $env:USERPROFILE '.claude\office-spare-offline'
New-Item -ItemType Directory -Force $out | Out-Null
$h = @{ 'User-Agent' = 'phoenix-office-spare-setup' }
function Fetch([string]$url, [string]$name) {
  $to = Join-Path $out $name
  if (-not (Test-Path -LiteralPath $to)) { Invoke-WebRequest $url -OutFile "$to.part" -UseBasicParsing -Headers $h; Move-Item -LiteralPath "$to.part" $to -Force }
  return $to
}
function Signed([string]$file, [string]$signer) {
  $sig = Get-AuthenticodeSignature -LiteralPath $file
  if ($sig.Status -ne 'Valid' -or "$($sig.SignerCertificate.Subject)" -notmatch $signer) { throw "$(Split-Path -Leaf $file): signature $($sig.Status), signer '$($sig.SignerCertificate.Subject)' - not used" }
  "$($sig.SignerCertificate.Subject -replace ',.*$', '')"
}
$manifest = @()

# 1. Remote login
$rels = Invoke-RestMethod 'https://api.github.com/repos/PowerShell/Win32-OpenSSH/releases?per_page=10' -Headers $h
$asset = $rels | ForEach-Object { $_.assets } | Where-Object { $_.name -match '^OpenSSH-Win64-v[\d.]+.*\.msi$' } | Select-Object -First 1
if (-not $asset) { throw 'no OpenSSH-Win64 msi in the last 10 releases' }
$f = Fetch $asset.browser_download_url $asset.name
"remote login: $($asset.name), signed by $(Signed $f 'Microsoft')"
$manifest += $asset.name

# 2. Git
$rel = Invoke-RestMethod 'https://api.github.com/repos/git-for-windows/git/releases/latest' -Headers $h
$asset = $rel.assets | Where-Object { $_.name -match '^Git-[\d.]+-64-bit\.exe$' } | Select-Object -First 1
if (-not $asset) { throw 'no Git 64-bit installer in the latest release' }
$f = Fetch $asset.browser_download_url $asset.name
$want = [regex]::Match("$($rel.body)", [regex]::Escape($asset.name) + '\s*\|\s*([0-9a-fA-F]{64})').Groups[1].Value
$got = (Get-FileHash -LiteralPath $f -Algorithm SHA256).Hash
if ($want -and $got -ne $want.ToUpper()) { throw "$($asset.name): SHA-256 $got is not the published $want - not used" }
"Git: $($asset.name), signed by $(Signed $f 'Johannes Schindelin'), SHA-256 $(if ($want) { 'matches the release notes' } else { 'not published in the notes (signature only)' })"
$manifest += $asset.name

# 3. Node.js 24
$base = 'https://nodejs.org/dist/latest-v24.x/'
$sums = "$((Invoke-WebRequest "${base}SHASUMS256.txt" -UseBasicParsing -Headers $h).Content)"
$line = ($sums -split "`n") | Where-Object { $_ -match 'node-v24\.[\d.]+-x64\.msi\s*$' } | Select-Object -First 1
$hash, $name = $line.Trim() -split '\s+'
Get-ChildItem -LiteralPath $out -Filter 'node-v24.*-x64.msi' | Where-Object { $_.Name -ne $name } | Rename-Item -NewName { $_.Name + '.old' }   # an older 24 is set aside, never deleted
$f = Fetch "$base$name" $name
if ((Get-FileHash -LiteralPath $f -Algorithm SHA256).Hash -ne $hash.ToUpper()) { Rename-Item -LiteralPath $f -NewName "$name.bad"; throw "$name did not match nodejs.org's checksum - set aside as .bad" }
"Node.js: $name, matches nodejs.org's SHASUMS256"
$manifest += $name

# 4. pnpm (npm checks the registry's integrity hash itself)
$tgz = Join-Path $out 'pnpm-11.13.1.tgz'
if (-not (Test-Path -LiteralPath $tgz)) {
  $p = Start-Process "$env:ProgramFiles\nodejs\npm.cmd" -ArgumentList 'pack', 'pnpm@11.13.1', '--pack-destination', "`"$out`"" -Wait -PassThru -NoNewWindow -RedirectStandardOutput "$out\npm-pack.out" -RedirectStandardError "$out\npm-pack.err"
  if (-not (Test-Path -LiteralPath $tgz)) { throw "npm pack pnpm@11.13.1 failed (exit $($p.ExitCode))" }
  Remove-Item -LiteralPath "$out\npm-pack.out", "$out\npm-pack.err" -ErrorAction SilentlyContinue
}
"pnpm: pnpm-11.13.1.tgz, integrity checked by npm"
$manifest += 'pnpm-11.13.1.tgz'

$lines = foreach ($n in $manifest) { '{0}  {1}' -f (Get-FileHash -LiteralPath (Join-Path $out $n) -Algorithm SHA256).Hash, $n }
[IO.File]::WriteAllText((Join-Path $out 'manifest.txt'), (($lines -join "`r`n") + "`r`n"), (New-Object Text.ASCIIEncoding))
foreach ($n in $manifest) { '{0,8:n1} MB  {1}' -f ((Get-Item -LiteralPath (Join-Path $out $n)).Length / 1MB), $n }
'manifest.txt written'
