#requires -Version 7.0

[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter()]
    [string]$SnapshotPath = '.\AccessExplorerReport\AzureDevOpsAccess.json.gz',

    [Parameter()]
    [string]$OutputPath = '.\AccessExplorerReport',

    [Parameter()]
    [switch]$NoOpen
)

$ErrorActionPreference = 'Stop'
$resolvedSnapshot = (Resolve-Path -LiteralPath $SnapshotPath -ErrorAction Stop).Path
$snapshotStream = [System.IO.File]::OpenRead($resolvedSnapshot)
try {
    $gzip = [System.IO.Compression.GZipStream]::new($snapshotStream, [System.IO.Compression.CompressionMode]::Decompress)
    $reader = [System.IO.StreamReader]::new($gzip, [System.Text.Encoding]::UTF8, $false)
    try {
        $snapshot = ConvertFrom-Json -InputObject $reader.ReadToEnd() -AsHashtable -Depth 100
    }
    finally {
        $reader.Dispose()
    }
}
finally {
    $snapshotStream.Dispose()
}

if ($snapshot.schemaVersion -ne 2 -or $snapshot.metadata.scope -ne 'organization-project' -or
    -not $snapshot.metadata.organization.name -or -not $snapshot.metadata.organization.id) {
    throw 'The snapshot is invalid or uses an unsupported schema version; no report was written.'
}
if (@($snapshot.resources | Where-Object kind -NotIn 'organization', 'project').Count) {
    throw 'Only organization and project nodes are supported; no report was written.'
}
foreach ($collection in 'principals', 'memberships', 'resources', 'securityNamespaces', 'securityBindings', 'assignments', 'coverage') {
    if ($null -eq $snapshot[$collection] -or $snapshot[$collection] -isnot [array]) {
        throw "The snapshot is missing the required '$collection' array; no report was written."
    }
}

$organizationName = [string]$snapshot.metadata.organization.name
$safeName = $organizationName -replace "[$([regex]::Escape(-join [System.IO.Path]::GetInvalidFileNameChars()))\s]", '_'
$resolvedOutput = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputPath)
$reportPath = Join-Path $resolvedOutput "AzureDevOpsAccess_${safeName}_$([DateTime]::UtcNow.ToString('yyyy-MM-dd')).html"
if (-not $PSCmdlet.ShouldProcess($reportPath, 'Build offline Azure DevOps access report')) {
    return
}

$null = New-Item -ItemType Directory -Path $resolvedOutput -Force
$templatePath = Join-Path $PSScriptRoot 'templates\AccessExplorer.html'
$html = Get-Content -LiteralPath $templatePath -Raw
if (-not $html.Contains('__SNAPSHOT_BASE64__')) {
    throw 'The report template is missing a required embed marker; no report was written.'
}
$snapshotBytes = [System.IO.File]::ReadAllBytes($resolvedSnapshot)
$snapshotBase64 = [Convert]::ToBase64String($snapshotBytes)
$html = $html.Replace('__SNAPSHOT_BASE64__', $snapshotBase64)
$temporaryPath = "$reportPath.$([guid]::NewGuid().ToString('N')).tmp"
try {
    [System.IO.File]::WriteAllText($temporaryPath, $html, [System.Text.UTF8Encoding]::new($false))
    Move-Item -LiteralPath $temporaryPath -Destination $reportPath -Force
}
finally {
    if (Test-Path -LiteralPath $temporaryPath) {
        Remove-Item -LiteralPath $temporaryPath -Force
    }
}
if (-not $NoOpen) {
    Invoke-Item -LiteralPath $reportPath
}
return $reportPath
