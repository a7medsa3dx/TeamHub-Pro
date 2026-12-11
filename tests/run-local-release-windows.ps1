param(
    [string]$SupabaseExe = (Join-Path $env:USERPROFILE 'Downloads\supabase.exe'),
    [switch]$EmployeeOnly
)

$ErrorActionPreference = 'Stop'
$stackName = 'teamhub-release-acceptance-17afc17'
$stack = Join-Path $env:USERPROFILE $stackName
$repo = Split-Path -Parent $PSScriptRoot
$excluded = 'studio,mailpit,imgproxy,edge-runtime,logflare,vector,realtime,supavisor,postgres-meta'

if (-not (Test-Path -LiteralPath $SupabaseExe -PathType Leaf)) {
    throw 'Supabase CLI executable not found. Pass its path with -SupabaseExe.'
}
Get-Command deno, docker -ErrorAction Stop | Out-Null
if (-not $EmployeeOnly) {
    if (Test-Path -LiteralPath $stack) {
        throw "Test directory already exists. Preserved all contents at $stack."
    }
    $dockerRunning = & docker info --format '{{.ServerVersion}}'
    if ($LASTEXITCODE -ne 0 -or -not $dockerRunning) { throw 'Start Docker Desktop first.' }
    $containers = & docker ps -a --format '{{.Names}}'
    if ($LASTEXITCODE -ne 0) { throw 'Could not list Docker containers.' }
    if ($containers -match "_${stackName}$") { throw 'An existing acceptance container was found and preserved.' }
    $volumes = & docker volume ls --format '{{.Name}}'
    if ($LASTEXITCODE -ne 0) { throw 'Could not list Docker volumes.' }
    if ($volumes -match "_${stackName}$") { throw 'An existing acceptance volume was found and preserved.' }

    New-Item -ItemType Directory -Path $stack | Out-Null
    & $SupabaseExe init --workdir $stack
    if ($LASTEXITCODE -ne 0) { throw 'Supabase init failed.' }
    $configPath = Join-Path $stack 'supabase\config.toml'
    $config = Get-Content -LiteralPath $configPath -Raw
    foreach ($port in @(54320,54321,54322,54323,54324,54327,54329)) {
        $newPort = $port + 2000
        $config = $config -replace "(?m)(^\s*(?:shadow_)?port\s*=\s*)$port(?!\d)", ('${1}' + $newPort)
    }
    if ($config -notmatch '(?m)^port = 56321\r?$' -or $config -notmatch '(?m)^port = 56322\r?$') {
        throw 'Generated config did not contain the expected API and database ports.'
    }
    Set-Content -LiteralPath $configPath -Value $config -Encoding utf8

    Write-Host 'Starting the separate local Supabase stack on port 56321.'
    & $SupabaseExe start --workdir $stack -x $excluded | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'The disposable Supabase stack did not start.' }
}
$statusJson = & $SupabaseExe status --workdir $stack --output json
if ($LASTEXITCODE -ne 0) { throw 'Could not read the local stack status.' }
$status = $statusJson | ConvertFrom-Json
if ($status.API_URL -ne 'http://127.0.0.1:56321' -or -not $status.ANON_KEY -or -not $status.SERVICE_ROLE_KEY) {
    throw 'Expected only the acceptance stack on 127.0.0.1:56321 with local keys.'
}

$settings = @{
    TEAMHUB_LOCAL_RELEASE_PROFILE = 'acceptance'
    TEAMHUB_LOCAL_RELEASE_CONFIRM = 'disposable-teamhub-release-stack'
    TEAMHUB_LOCAL_ANON_KEY = $status.ANON_KEY
    TEAMHUB_LOCAL_SERVICE_ROLE_KEY = $status.SERVICE_ROLE_KEY
}
$previous = @{}
try {
    foreach ($name in $settings.Keys) {
        $previous[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
        [Environment]::SetEnvironmentVariable($name, $settings[$name], 'Process')
    }
    $checkArgs = @()
    if ($EmployeeOnly) {
        $checkArgs = @('--employee-only')
    } else {
        & deno cache --no-config --no-lock (Join-Path $repo 'supabase\functions\profile-post-images\index.ts')
        if ($LASTEXITCODE -ne 0) { throw 'Could not cache the Edge dependencies.' }
    }
    & deno run --no-config --no-lock --cached-only --allow-env --allow-read --allow-run=docker --allow-net=127.0.0.1 (Join-Path $PSScriptRoot 'local-release-checks.mjs') @checkArgs
    if ($LASTEXITCODE -ne 0) { throw 'One or more local release checks failed.' }
} finally {
    foreach ($name in $previous.Keys) {
        [Environment]::SetEnvironmentVariable($name, $previous[$name], 'Process')
    }
    Write-Host "Local acceptance stack preserved at $stack."
}
