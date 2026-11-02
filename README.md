# Azure DevOps Access Explorer

A self-contained HTML report showing who has access to what in an Azure DevOps Services organization. It shows the organization, its projects and each project's Boards, Repos, Pipelines, Test Plans and Artifacts, with views per user, per resource, per user details and per team or group. Repos represents All repositories, with individual repositories and per-action Git permissions beneath it. Access uses permissions and group/team paths; license and disabled-repository restrictions are shown separately.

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

Older schema-2 exports still open, but need a fresh export to collect Git permissions. Hidden/wiki repositories and branch-level permissions are excluded. Results are ACL-derived; incomplete membership and administrator/system exceptions are marked unverified, not guaranteed live authorization.

## Demo

The `Demo` folder contains a pre-built report from synthetic data for a fictional organization. Open the HTML file in a browser to try it, or run `.\Demo\New-DemoData.ps1` to regenerate it.
