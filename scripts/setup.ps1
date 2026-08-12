$ErrorActionPreference = "Stop"

$workspace = Split-Path -Parent $PSScriptRoot
$examplePath = Join-Path $workspace ".env.example"
$localPath = Join-Path $workspace ".env.local"

function New-LocalSecret {
	return [Guid]::NewGuid().ToString("N") + [Guid]::NewGuid().ToString("N")
}

if ( Test-Path -LiteralPath $localPath ) {
	Write-Host ".env.local already exists; no files changed."
	exit 0
}

$adminPassword = New-LocalSecret
$migrationPassword = New-LocalSecret
$runtimePassword = New-LocalSecret
$cookieSecret = New-LocalSecret
$content = Get-Content -Raw -LiteralPath $examplePath
$content = $content.Replace("replace-me-local-admin-password", $adminPassword)
$content = $content.Replace("replace-me-migration-password", $migrationPassword)
$content = $content.Replace("replace-me-runtime-password", $runtimePassword)
$content = $content.Replace("replace-me-with-at-least-32-random-characters", $cookieSecret)

Set-Content -LiteralPath $localPath -Value $content -NoNewline
Write-Host "Created .env.local with generated local-only credentials."
