$ErrorActionPreference = 'Stop'

function Invoke-CheckedCommand($Command, $Arguments) {
    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "$Command failed with exit code $LASTEXITCODE."
    }
}

Push-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
try {
    $compose = @('compose', '-f', 'compose.yaml', '-f', 'deploy/compose/compose.delivery-integration.yaml',
        '-f', 'deploy/compose/compose.combined-preview.yaml')
    Invoke-CheckedCommand docker ($compose + @('config', '--quiet'))
    Invoke-CheckedCommand npm @('ci', '--prefix', 'WholeSystemUI')
    Invoke-CheckedCommand npm @('ci', '--prefix', 'frontend')
    foreach ($role in @('client', 'warehouse', 'delivery')) {
        Invoke-CheckedCommand npm @('run', "build:preview:$role", '--prefix', 'WholeSystemUI')
    }
    Invoke-CheckedCommand npm @('run', 'build:preview', '--prefix', 'frontend')
    Invoke-CheckedCommand docker ($compose + @('up', '--build', '--wait', '--wait-timeout', '180', 'backend'))

    $port = Invoke-CheckedCommand docker ($compose + @('port', 'backend', '8081'))
    Write-Output "LMS combined preview: http://$port/"
} finally {
    Pop-Location
}
