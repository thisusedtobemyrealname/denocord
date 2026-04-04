param(
  [switch]$Dev
)

$ErrorActionPreference = 'Stop'

$service = 'denocord'
$profileArgs = @()

if ($Dev) {
  $service = 'denocord-dev'
  $profileArgs = @('--profile', 'dev')
}

if (-not (Test-Path '.env')) {
  Write-Error 'Missing .env file. Copy .env.example to .env and fill required values first.'
}

docker info *> $null
if ($LASTEXITCODE -ne 0) {
  Write-Error 'Docker daemon is not running. Start Docker Desktop and try again.'
}

docker compose down --rmi local --remove-orphans

Write-Host "Building and starting service: $service"
docker compose @profileArgs up --build -d $service

if ($LASTEXITCODE -ne 0) {
  exit $LASTEXITCODE
}

Write-Host "Streaming logs for service: $service"
docker compose @profileArgs logs -f $service
