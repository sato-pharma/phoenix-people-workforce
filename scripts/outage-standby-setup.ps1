# Sets the two Windows user variables the standby route reads (docs/deployment.md, "The standby route").
#
# The OWNER runs this himself, in his own terminal:   & .\scripts\outage-standby-setup.ps1
# The token is typed hidden, is never printed or logged, and is stored only in his own Windows user
# variables. No session types it for him. Nothing is sent anywhere except the closing check, which asks
# GitLab whether the project answers.
#
# A project path that is already saved is kept and shown; only the token is asked for then.
# To change the project:   & .\scripts\outage-standby-setup.ps1 -Project group/name
param([string]$Project = '')
$ErrorActionPreference = 'Stop'

Write-Host ''
Write-Host 'Standby route setup' -ForegroundColor Cyan
Write-Host ''

$saved = [Environment]::GetEnvironmentVariable('PHOENIX_GITLAB_STANDBY_PROJECT', 'User')
if ($Project.Trim()) {
  $projectPath = $Project.Trim()
} elseif ($saved) {
  $projectPath = $saved
  Write-Host "The GitLab project is already saved: $saved"
} else {
  Write-Host 'The project. Open it in GitLab and copy its address from the address bar,'
  Write-Host 'or type its path like yourname/phoenix-standby.'
  $projectPath = (Read-Host 'Project address or path').Trim()
  if (-not $projectPath) {
    Write-Host 'Nothing typed. Nothing was changed.' -ForegroundColor Yellow
    return
  }
}

Write-Host ''
Write-Host 'Paste the GitLab access token and press Enter. It stays hidden while you paste it.'
$secure = Read-Host 'Access token' -AsSecureString
$token = [Net.NetworkCredential]::new('', $secure).Password.Trim()
if (-not $token) {
  Write-Host 'No token typed. Nothing was changed.' -ForegroundColor Yellow
  return
}

[Environment]::SetEnvironmentVariable('PHOENIX_GITLAB_STANDBY_PROJECT', $projectPath, 'User')
[Environment]::SetEnvironmentVariable('PHOENIX_GITLAB_STANDBY_TOKEN', $token, 'User')
$token = $null
$secure = $null

Write-Host ''
Write-Host 'Saved. Asking GitLab whether the project answers:' -ForegroundColor Green
Write-Host ''
node (Join-Path $PSScriptRoot 'outage-standby.mjs') status
