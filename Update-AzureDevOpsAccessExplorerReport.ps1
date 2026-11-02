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

$validScope = ($snapshot.schemaVersion -eq 2 -and $snapshot.metadata.scope -eq 'organization-project') -or
    ($snapshot.schemaVersion -eq 3 -and $snapshot.metadata.scope -eq 'organization-project-repository')
if (-not $validScope -or
    -not $snapshot.metadata.organization.name -or -not $snapshot.metadata.organization.id) {
    throw 'The snapshot is invalid or uses an unsupported schema version; no report was written.'
}
$allowedKinds = if ($snapshot.schemaVersion -eq 3) {
    @('organization', 'project', 'git-repositories', 'repository')
}
else {
    @('organization', 'project')
}
if (@($snapshot.resources | Where-Object kind -NotIn $allowedKinds).Count) {
    throw 'The snapshot contains unsupported resource kinds; no report was written.'
}
if (@($snapshot.resources | Group-Object id | Where-Object Count -GT 1).Count) {
    throw 'The snapshot contains duplicate resource IDs; no report was written.'
}
foreach ($resource in $snapshot.resources) {
    if ($resource.kind -eq 'git-repositories' -and (
            $resource.id -ne "$($resource.parentId):repos" -or
            $resource.projectId -ne $resource.parentId -or
            -not @($snapshot.resources | Where-Object { $_.id -eq $resource.parentId -and $_.kind -eq 'project' }).Count)) {
        throw 'Invalid All repositories hierarchy; no report was written.'
    }
    if ($resource.kind -eq 'repository' -and (
            -not $resource.nativeId -or $resource.id -ne "$($resource.parentId):$($resource.nativeId)" -or
            -not @($snapshot.resources | Where-Object {
                    $_.id -eq $resource.parentId -and $_.kind -eq 'git-repositories' -and $_.projectId -eq $resource.projectId
                }).Count)) {
        throw 'Invalid repository hierarchy; no report was written.'
    }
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
