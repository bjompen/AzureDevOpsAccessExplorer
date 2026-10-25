#requires -Version 7.0
#requires -Modules @{ ModuleName = 'ADOPS'; ModuleVersion = '2.5.0' }

[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)]
    [ValidateNotNullOrEmpty()]
    [string]$Organization,

    [Parameter()]
    [string]$OutputPath = '.\AccessExplorerReport',

    [Parameter()]
    [switch]$IncludeJson,

    [Parameter()]
    [switch]$NoOpen
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'functions\Export-AzureDevOpsAccess.ps1')
$exportParameters = @{
    Organization = $Organization
    OutputPath   = $OutputPath
    IncludeJson  = $IncludeJson
    WhatIf       = $WhatIfPreference
}
$snapshotPath = Export-AzureDevOpsAccess @exportParameters
if (-not $snapshotPath) {
    return
}
$updateParameters = @{
    SnapshotPath = $snapshotPath
    OutputPath   = $OutputPath
    NoOpen       = $NoOpen
}
if ($WhatIfPreference) {
    $updateParameters.WhatIf = $true
}
. (Join-Path $PSScriptRoot 'Update-AzureDevOpsAccessExplorerReport.ps1') @updateParameters
