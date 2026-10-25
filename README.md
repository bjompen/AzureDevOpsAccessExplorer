# Azure DevOps Access Explorer

A self-contained HTML report showing who has access to what in an Azure DevOps Services organization. It shows the organization, its projects and each project's Boards, Repos, Pipelines, Test Plans and Artifacts, with views per user, per resource, per user details and per team or group. Access is calculated from organization and project permissions, group and team memberships and user licenses.

## Requirements

- PowerShell 7
- [ADOPS](https://github.com/AZDOPS/AZDOPS) 2.5.0 or newer, connected to your organization with `Connect-ADOPS`

## Usage

```powershell
.\Start-AzureDevOpsAccessExplorer.ps1 -Organization 'contoso' -OutputPath '.\AccessExplorerReport'
```

This exports the organization to `AzureDevOpsAccess.json.gz` and opens the generated HTML report. Use `-NoOpen` to skip opening the report, and `-IncludeJson` to also save an uncompressed `AzureDevOpsAccess.json` for debugging.

To rebuild the report from an existing export without connecting to Azure DevOps:

```powershell
.\Update-AzureDevOpsAccessExplorerReport.ps1 -SnapshotPath '.\AccessExplorerReport\AzureDevOpsAccess.json.gz' -OutputPath '.\AccessExplorerReport'
```

The export and report contain sensitive identity and access information; store them accordingly.

## Demo

The `Demo` folder contains a pre-built report from synthetic data for a fictional organization. Open the HTML file in a browser to try it, or run `.\Demo\New-DemoData.ps1` to regenerate it.
