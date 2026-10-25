#requires -Version 7.0
#requires -Modules @{ ModuleName = 'ADOPS'; ModuleVersion = '2.5.0' }

BeforeAll {
    . (Join-Path $PSScriptRoot '..\functions\Export-AzureDevOpsAccess.ps1')

    function ReadTestSnapshot {
        param([string]$Path)
        $stream = [System.IO.File]::OpenRead($Path)
        try {
            $gzip = [System.IO.Compression.GZipStream]::new($stream, [System.IO.Compression.CompressionMode]::Decompress)
            $reader = [System.IO.StreamReader]::new($gzip)
            try {
                ConvertFrom-Json -InputObject $reader.ReadToEnd() -AsHashtable -Depth 50
            }
            finally {
                $reader.Dispose()
            }
        }
        finally {
            $stream.Dispose()
        }
    }
}

Describe 'REST fallback pagination and failures' {
    BeforeEach {
        $script:responses = @()
        $script:responseIndex = 0
        $script:uris = [System.Collections.Generic.List[string]]::new()
        Mock Invoke-ADOPSRestMethod {
            $script:uris.Add($Uri)
            $response = $script:responses[$script:responseIndex]
            $script:responseIndex++
            $response
        }
    }

    It 'uses FullResponse only for continuation headers and encodes the token' {
        $headers = [System.Collections.Specialized.NameValueCollection]::new()
        $headers.Add('x-ms-continuationtoken', 'next token')
        $script:responses = @(
            @{
                Content = @{ value = @(1) }
                Headers = $headers
            }
            @{
                Content = @{ value = @(2) }
                Headers = @{}
            }
        )
        $items = @(GetAdoRestCollection -Uri 'https://example.invalid/groups?version=1' -Paging Header)
        $items.Count | Should -Be 2
        $script:uris[1] | Should -Match 'continuationToken=next%20token'
        Should -Invoke Invoke-ADOPSRestMethod -Times 2 -Exactly -ParameterFilter {
            $FullResponse
        }
    }

    It 'flattens entitlement items using the body token without FullResponse' {
        $script:responses = @(
            @{
                items             = @(@{ id = 'first' })
                value             = @('not the entitlement collection')
                totalCount        = 2
                continuationToken = 'next token/+='
            }
            @{
                items             = @(@{ id = 'second' })
                totalCount        = 2
                continuationToken = $null
            }
        )
        $items = @(GetAdoRestCollection -Uri 'https://example.invalid/users?version=1' -Paging Entitlements)
        $items.Count | Should -Be 2
        $items[0].id | Should -Be 'first'
        $items[1].id | Should -Be 'second'
        $script:uris[1] | Should -Be 'https://example.invalid/users?version=1&continuationToken=next%20token%2F%2B%3D'
        Should -Invoke Invoke-ADOPSRestMethod -Times 0 -Exactly -ParameterFilter {
            $FullResponse
        }
    }

    It 'returns no entitlements and stops on an empty final page' {
        $script:responses = @(
            @{
                items             = @()
                totalCount        = 0
                continuationToken = $null
            }
        )
        @(GetAdoRestCollection -Uri 'https://example.invalid/users' -Paging Entitlements).Count |
            Should -Be 0
        Should -Invoke Invoke-ADOPSRestMethod -Times 1 -Exactly
    }

    It 'uses team-list offsets only when the page is full' {
        $script:responses = @(
            @{ value = @(1..1000) }
            @{ value = @(1001) }
        )
        @(GetAdoRestCollection -Uri 'https://example.invalid/teams?top=1000' -Paging Offset).Count |
            Should -Be 1001
        $script:uris[1] | Should -Match '\$skip=1000'
    }

    It 'rejects repeated continuation tokens' {
        $script:responses = @(
            @{
                Content = @{ value = @(1) }
                Headers = @{ 'x-ms-continuationtoken' = 'same' }
            }
            @{
                Content = @{ value = @(2) }
                Headers = @{ 'x-ms-continuationtoken' = 'same' }
            }
        )
        {
            GetAdoRestCollection -Uri 'https://example.invalid/groups' -Paging Header
        } | Should -Throw '*Repeated continuation token*'
    }

    It 'propagates HTTP 403 immediately without a retry or a partial-success value' {
        Mock Invoke-ADOPSRestMethod {
            throw 'HTTP 403 Forbidden'
        }
        {
            GetAdoRestCollection -Uri 'https://example.invalid/groups'
        } | Should -Throw '*HTTP 403*'
        Should -Invoke Invoke-ADOPSRestMethod -Times 1 -Exactly
    }
}

Describe 'Organization and project export only' {
    BeforeEach {
        $script:uris = [System.Collections.Generic.List[string]]::new()
        $script:denyAcl = $false
        $script:pageEntitlements = $false
        Mock Get-ADOPSProject {
            [PSCustomObject]@{
                id    = 'p1'
                name  = 'Delivery'
                state = 'wellFormed'
                visibility = 'private'
            }
        }
        Mock Get-ADOPSUser {
            [PSCustomObject]@{
                descriptor    = 'aad.alice'
                displayName   = 'Alice'
                origin        = 'aad'
                principalName = 'alice@example.invalid'
            }
            [PSCustomObject]@{
                descriptor  = 'msa.bob'
                displayName = 'Bob'
                origin      = 'msa'
            }
        }
        Mock Get-ADOPSGroup {
            [PSCustomObject]@{
                descriptor  = 'vssgp.team'
                displayName = 'Delivery Team'
                origin      = 'vsts'
            }
            [PSCustomObject]@{
                descriptor  = 'vssgp.contributors'
                displayName = '[Delivery]\Contributors'
                origin      = 'vsts'
            }
        }
        Mock Invoke-ADOPSRestMethod {
            $script:uris.Add($Uri)
            switch -Regex ($Uri) {
                '/_apis/connectionData\?' {
                    return @{ instanceId = 'org-id' }
                }
                '/_apis/userentitlements\?' {
                    if ($Uri -match 'continuationToken=final') {
                        return @{
                            items = @()
                            continuationToken = $null
                            totalCount = 2
                        }
                    }
                    if ($Uri -match 'continuationToken=next%20token%2F%2B%3D') {
                        return @{
                            items = @(
                                @{
                                    id = 'carol-id'
                                    user = @{
                                        descriptor = 'aad.carol'
                                        displayName = 'Carol'
                                    }
                                    accessLevel = @{
                                        licenseDisplayName = 'Basic + Test Plans'
                                        accountLicenseType = 'advanced'
                                        licensingSource = 'account'
                                        status = 'active'
                                    }
                                    projectEntitlements = @(
                                        @{
                                            projectRef = @{ id = 'p1' }
                                            group = @{ displayName = 'Readers' }
                                            projectPermissionInherited = 'notInherited'
                                        }
                                    )
                                }
                            )
                            continuationToken = 'final'
                            totalCount = 2
                        }
                    }
                    return @{
                        continuationToken = if ($script:pageEntitlements) {
                            'next token/+='
                        }
                        else {
                            $null
                        }
                        totalCount = if ($script:pageEntitlements) { 2 } else { 1 }
                        items = @(
                            @{
                                id          = 'alice-id'
                                user        = @{
                                    descriptor  = 'aad.alice'
                                    displayName = 'Alice'
                                }
                                accessLevel = @{
                                    licenseDisplayName = 'Basic'
                                    accountLicenseType = 'express'
                                    licensingSource    = 'account'
                                    status             = 'active'
                                }
                                projectEntitlements = @(
                                    @{
                                        projectRef = @{ id = 'p1' }
                                        group = @{ displayName = 'Contributors' }
                                        projectPermissionInherited = 'inherited'
                                    }
                                )
                            }
                        )
                    }
                }
                '/_apis/securitynamespaces\?' {
                    return @{
                        value = @(
                            @{
                                namespaceId = 'collection-ns'
                                name        = 'Collection'
                                actions     = @(
                                    @{
                                        bit  = 1
                                        name = 'GENERIC_READ'
                                    }
                                )
                            }
                            @{
                                namespaceId = 'project-ns'
                                name        = 'Project'
                                actions     = @(
                                    @{
                                        bit  = 1
                                        name = 'GENERIC_READ'
                                    }
                                )
                            }
                            @{
                                namespaceId = 'irrelevant-ns'
                                name        = 'Git Repositories'
                            }
                        )
                    }
                }
                '/_apis/accesscontrollists/' {
                    if ($script:denyAcl) {
                        throw 'HTTP 403 Forbidden'
                    }
                    $decoded = [Uri]::UnescapeDataString($Uri)
                    $token = if ($decoded -match '&token=([^&]+)') {
                        $Matches[1]
                    }
                    else {
                        'returned-collection-token'
                    }
                    return @{
                        value = @(
                            @{
                                token              = $token
                                inheritPermissions = $token -ne '$PROJECT'
                                acesDictionary     = @{
                                    'legacy;contributors' = @{
                                        allow        = 1
                                        deny         = 0
                                        extendedInfo = @{ effectiveAllow = 1 }
                                    }
                                }
                            }
                        )
                    }
                }
                '/_apis/graph/descriptors/p1\?' {
                    return @{ value = 'scp.p1' }
                }
                '/_apis/graph/descriptors/team-id\?' {
                    return @{ value = 'vssgp.team' }
                }
                '/_apis/graph/groups\?scopeDescriptor=scp.p1&' {
                    return @{
                        Content = @{
                            value = @(
                                @{
                                    descriptor  = 'vssgp.team'
                                    displayName = 'Delivery Team'
                                }
                                @{
                                    descriptor  = 'vssgp.contributors'
                                    displayName = '[Delivery]\Contributors'
                                }
                            )
                        }
                        Headers = @{}
                    }
                }
                '/_apis/projects/p1/teams\?' {
                    return @{
                        value = @(
                            @{
                                id   = 'team-id'
                                name = 'Delivery Team'
                            }
                        )
                    }
                }
                '/_apis/identities\?subjectDescriptors=' {
                    return @{
                        value = @(
                            @{
                                descriptor        = 'legacy;contributors'
                                subjectDescriptor = 'vssgp.contributors'
                                id                = 'contributors-id'
                            }
                        )
                    }
                }
                '/_apis/graph/memberships/vssgp.team\?' {
                    return @{
                        value = @(
                            @{
                                containerDescriptor = 'vssgp.team'
                                memberDescriptor    = 'aad.alice'
                            }
                            @{
                                containerDescriptor = 'vssgp.team'
                                memberDescriptor    = 'msa.bob'
                            }
                        )
                    }
                }
                '/_apis/graph/memberships/vssgp.contributors\?' {
                    return @{
                        value = @(
                            @{
                                containerDescriptor = 'vssgp.contributors'
                                memberDescriptor    = 'vssgp.team'
                            }
                        )
                    }
                }
                default {
                    throw "Unexpected endpoint (resource discovery is forbidden): $Uri"
                }
            }
        }
    }

    It 'uses ADOPS getters, writes only organization/project nodes, and retains real ACL and membership evidence' {
        $snapshotPath = Export-AzureDevOpsAccess -Organization 'demo-org' -OutputPath $TestDrive
        $snapshot = ReadTestSnapshot -Path $snapshotPath
        $snapshot.schemaVersion | Should -Be 2
        $snapshot.metadata.scope | Should -Be 'organization-project'
        ($snapshot.resources | Where-Object kind -EQ 'project').visibility | Should -Be 'private'
        $snapshot.resources.Count | Should -Be 2
        @($snapshot.resources | Where-Object kind -NotIn 'organization', 'project').Count | Should -Be 0
        $snapshot.securityNamespaces.Count | Should -Be 2
        $snapshot.securityBindings.Count | Should -Be 3
        $projectAccess = $snapshot.assignments | Where-Object kind -EQ 'project-entitlement'
        $projectAccess.resourceId | Should -Be 'project:p1'
        $projectAccess.groupName | Should -Be 'Contributors'
        $projectAccess.inherited | Should -Be 'inherited'
        $acls = @($snapshot.assignments | Where-Object kind -EQ 'acl')
        $acls.Count | Should -Be 3
        @($acls | Where-Object principalDescriptor -NE 'vssgp.contributors').Count | Should -Be 0
        $acls[0].reportedDescriptor | Should -Be 'legacy;contributors'
        $acls[0].extendedInfo.effectiveAllow | Should -Be 1
        $team = $snapshot.principals | Where-Object descriptor -EQ 'vssgp.team'
        $team.isTeam | Should -BeTrue
        $team.scopeResourceIds | Should -Contain 'project:p1'
        $team.teamIds | Should -Contain 'team-id'
        $team.accessLevel | Should -BeNullOrEmpty
        @($snapshot.memberships | Where-Object memberDescriptor -EQ 'msa.bob').Count | Should -Be 1
        ($snapshot.principals | Where-Object descriptor -EQ 'aad.alice').accessLevel.licenseDisplayName |
            Should -Be 'Basic'
        ($snapshot.principals | Where-Object descriptor -EQ 'aad.alice').accessLevel.accountLicenseType |
            Should -Be 'express'
        ($snapshot.principals | Where-Object descriptor -EQ 'msa.bob').licenseCoverage |
            Should -Be 'not-in-entitlement-response'
        @($snapshot.assignments | Where-Object kind -EQ 'organization-directory').Count | Should -Be 4
        @($snapshot.assignments | Where-Object kind -EQ 'scope-membership').Count | Should -Be 2
        ($snapshot.coverage | Where-Object scope -EQ 'organization.projects').status | Should -Be 'partial'
        ($snapshot.coverage | Where-Object scope -EQ 'organization.memberships').status | Should -Be 'partial'
        $script:uris -join "`n" | Should -Not -Match '/(git|pipelines|build|release|packaging|distributedtask|wit|testplan|work)/'
        $decodedUris = $script:uris | ForEach-Object {
            [Uri]::UnescapeDataString($_)
        }
        $decodedUris -join "`n" | Should -Match ([regex]::Escape('token=$PROJECT:vstfs:///Classification/TeamProject/p1'))
        Should -Invoke Get-ADOPSProject -Times 1 -Exactly -ParameterFilter {
            $Organization -eq 'demo-org'
        }
        Should -Invoke Get-ADOPSUser -Times 1 -Exactly -ParameterFilter {
            $Organization -eq 'demo-org'
        }
        Should -Invoke Get-ADOPSGroup -Times 1 -Exactly -ParameterFilter {
            $Organization -eq 'demo-org'
        }
        Should -Invoke Invoke-ADOPSRestMethod -Times 1 -Exactly -ParameterFilter {
            $FullResponse
        }
    }

    It 'preserves users, licenses and project entitlements from every items page through export' {
        $script:pageEntitlements = $true
        $snapshotPath = Export-AzureDevOpsAccess -Organization 'demo-org' -OutputPath $TestDrive
        $snapshot = ReadTestSnapshot -Path $snapshotPath
        $alice = $snapshot.principals | Where-Object descriptor -EQ 'aad.alice'
        $alice.displayName | Should -Be 'Alice'
        $alice.accessLevel.accountLicenseType | Should -Be 'express'
        $carol = $snapshot.principals | Where-Object descriptor -EQ 'aad.carol'
        $carol.displayName | Should -Be 'Carol'
        $carol.accessLevel.licenseDisplayName | Should -Be 'Basic + Test Plans'
        $carol.accessLevel.accountLicenseType | Should -Be 'advanced'
        $carol.accessLevel.licensingSource | Should -Be 'account'
        $carol.accessLevel.status | Should -Be 'active'
        $projectAccess = @($snapshot.assignments | Where-Object kind -EQ 'project-entitlement')
        $projectAccess.Count | Should -Be 2
        $carolAccess = $projectAccess | Where-Object principalDescriptor -EQ 'aad.carol'
        $carolAccess.resourceId | Should -Be 'project:p1'
        $carolAccess.groupName | Should -Be 'Readers'
        $carolAccess.inherited | Should -Be 'notInherited'
        $entitlementUris = @($script:uris | Where-Object { $_ -match '/_apis/userentitlements\?' })
        $entitlementUris.Count | Should -Be 3
        $entitlementUris[1] | Should -Be 'https://vsaex.dev.azure.com/demo-org/_apis/userentitlements?api-version=7.1&continuationToken=next%20token%2F%2B%3D'
        $entitlementUris[2] | Should -Match '&continuationToken=final$'
    }

    It 'keeps gzip and report output with plaintext JSON opt-in set to <IncludeJson>' -TestCases @(
        @{ IncludeJson = $false }
        @{ IncludeJson = $true }
    ) {
        param($IncludeJson)
        $outputPath = Join-Path $TestDrive "include-json-$IncludeJson"
        $parameters = @{
            Organization = 'demo-org'
            OutputPath = $outputPath
            NoOpen = $true
        }
        if ($IncludeJson) {
            $parameters.IncludeJson = $true
        }
        $reportPath = . (Join-Path $PSScriptRoot '..\Start-AzureDevOpsAccessExplorer.ps1') @parameters
        Test-Path -LiteralPath $reportPath | Should -BeTrue
        Split-Path -Path $reportPath -Parent | Should -Be $outputPath
        $gzipPath = Join-Path $outputPath 'AzureDevOpsAccess.json.gz'
        Test-Path -LiteralPath $gzipPath | Should -BeTrue
        $jsonPath = Join-Path $outputPath 'AzureDevOpsAccess.json'
        Test-Path -LiteralPath $jsonPath | Should -Be $IncludeJson
        if ($IncludeJson) {
            $json = [System.IO.File]::ReadAllText($jsonPath)
            $snapshot = ConvertFrom-Json -InputObject $json -AsHashtable -Depth 50
            $stream = [System.IO.File]::OpenRead($gzipPath)
            $gzip = [System.IO.Compression.GZipStream]::new(
                $stream,
                [System.IO.Compression.CompressionMode]::Decompress
            )
            $reader = [System.IO.StreamReader]::new($gzip)
            try {
                $json | Should -BeExactly $reader.ReadToEnd()
            }
            finally {
                $reader.Dispose()
                $stream.Dispose()
            }
            $snapshot.principals.Count | Should -Be 4
            $snapshot.assignments.Count | Should -Be 10
            ($snapshot.principals | Where-Object descriptor -EQ 'aad.alice').accessLevel.accountLicenseType |
                Should -Be 'express'
            ($snapshot.assignments | Where-Object kind -EQ 'project-entitlement').groupName |
                Should -Be 'Contributors'
            @($snapshot.assignments | Where-Object kind -EQ 'acl').Count | Should -Be 3
        }
        Should -Invoke Get-ADOPSUser -Times 1 -Exactly
        Should -Invoke Get-ADOPSProject -Times 1 -Exactly
    }

    It 'fails on HTTP 403 without replacing existing gzip, JSON or report outputs' {
        $path = Join-Path $TestDrive 'AzureDevOpsAccess.json.gz'
        $jsonPath = Join-Path $TestDrive 'AzureDevOpsAccess.json'
        $reportPath = Join-Path $TestDrive "AzureDevOpsAccess_demo-org_$([DateTime]::UtcNow.ToString('yyyy-MM-dd')).html"
        [System.IO.File]::WriteAllText($path, 'existing snapshot')
        [System.IO.File]::WriteAllText($jsonPath, 'existing JSON')
        [System.IO.File]::WriteAllText($reportPath, 'existing report')
        $script:denyAcl = $true
        {
            $parameters = @{
                Organization = 'demo-org'
                OutputPath = $TestDrive
                IncludeJson = $true
                NoOpen = $true
            }
            . (Join-Path $PSScriptRoot '..\Start-AzureDevOpsAccessExplorer.ps1') @parameters
        } | Should -Throw '*HTTP 403*'
        [System.IO.File]::ReadAllText($path) | Should -Be 'existing snapshot'
        [System.IO.File]::ReadAllText($jsonPath) | Should -Be 'existing JSON'
        [System.IO.File]::ReadAllText($reportPath) | Should -Be 'existing report'
        @($script:uris | Where-Object {
                $_ -match '/_apis/accesscontrollists/'
            }).Count | Should -Be 1
    }

    It 'rejects an ACL response for a deeper token rather than exporting it' {
        Mock Invoke-ADOPSRestMethod {
            @{
                value = @(
                    @{
                        token              = '$PROJECT:unexpected'
                        inheritPermissions = $false
                        acesDictionary     = @{}
                    }
                )
            }
        } -ParameterFilter {
            $Uri -match '/_apis/accesscontrollists/project-ns'
        }
        {
            Export-AzureDevOpsAccess -Organization 'demo-org' -OutputPath $TestDrive
        } | Should -Throw '*did not match*'
    }

    It 'rejects a URL instead of guessing the organization' {
        {
            Export-AzureDevOpsAccess -Organization 'https://dev.azure.com/demo' -OutputPath $TestDrive
        } | Should -Throw '*organization name*'
        Should -Invoke Get-ADOPSProject -Times 0 -Exactly
    }
}

Describe 'Dependency loading and offline operation' {
    It 'enforces ADOPS when <RelativePath> is loaded' -TestCases @(
        @{ RelativePath = 'Start-AzureDevOpsAccessExplorer.ps1' }
        @{ RelativePath = 'functions\Export-AzureDevOpsAccess.ps1' }
    ) {
        param($RelativePath)
        $path = Join-Path $PSScriptRoot "..\$RelativePath"
        $startInfo = [System.Diagnostics.ProcessStartInfo]::new((Get-Process -Id $PID).Path)
        $startInfo.UseShellExecute = $false
        $startInfo.RedirectStandardError = $true
        $startInfo.RedirectStandardOutput = $true
        foreach ($argument in '-NoProfile', '-NonInteractive', '-Command') {
            $startInfo.ArgumentList.Add($argument)
        }
        $startInfo.ArgumentList.Add("`$env:PSModulePath = '$PSHOME\Modules'; . '$path' -Organization 'demo-org'")
        $process = [System.Diagnostics.Process]::Start($startInfo)
        try {
            $errorText = $process.StandardError.ReadToEnd()
            $process.WaitForExit()
            $process.ExitCode | Should -Not -Be 0
            $errorText | Should -Match 'ADOPS'
            $errorText | Should -Match '2\.5\.0'
        }
        finally {
            $process.Dispose()
        }
    }

    It 'generates and rebuilds the demo without ADOPS or network access' {
        $demoPath = Join-Path $PSScriptRoot '..\Demo\New-DemoData.ps1'
        $startInfo = [System.Diagnostics.ProcessStartInfo]::new((Get-Process -Id $PID).Path)
        $startInfo.UseShellExecute = $false
        $startInfo.RedirectStandardError = $true
        $startInfo.RedirectStandardOutput = $true
        foreach ($argument in '-NoProfile', '-NonInteractive', '-Command') {
            $startInfo.ArgumentList.Add($argument)
        }
        $startInfo.ArgumentList.Add("`$env:PSModulePath = '$PSHOME\Modules'; & '$demoPath' -OutputPath '$TestDrive'")
        $process = [System.Diagnostics.Process]::Start($startInfo)
        try {
            $outputText = $process.StandardOutput.ReadToEnd().Trim()
            $errorText = $process.StandardError.ReadToEnd()
            $process.WaitForExit()
            $process.ExitCode | Should -Be 0 -Because $errorText
            Test-Path -LiteralPath $outputText | Should -BeTrue
            $snapshot = ReadTestSnapshot -Path (Join-Path $TestDrive 'AzureDevOpsAccess.json.gz')
            @($snapshot.resources | Where-Object kind -NotIn 'organization', 'project').Count | Should -Be 0
            $snapshot.resources.Count | Should -Be 3
        }
        finally {
            $process.Dispose()
        }
    }

    It 'rejects a <Case> snapshot during offline rebuild' -TestCases @(
        @{
            Case          = 'legacy broad-scope'
            SchemaVersion = 1
        }
        @{
            Case          = 'schema-2 deep-resource'
            SchemaVersion = 2
        }
    ) {
        param($Case, $SchemaVersion)
        $legacy = @{
            schemaVersion = $SchemaVersion
            metadata      = @{
                scope        = 'organization-project'
                organization = @{
                    id   = 'org'
                    name = 'org'
                }
            }
            resources     = @(
                @{
                    id   = 'deep'
                    kind = 'repository'
                }
            )
        } | ConvertTo-Json -Compress
        $path = Join-Path $TestDrive "$Case.json.gz"
        $file = [System.IO.File]::Create($path)
        $gzip = [System.IO.Compression.GZipStream]::new($file, [System.IO.Compression.CompressionLevel]::Optimal)
        try {
            $bytes = [System.Text.Encoding]::UTF8.GetBytes($legacy)
            $gzip.Write($bytes, 0, $bytes.Length)
        }
        finally {
            $gzip.Dispose()
            $file.Dispose()
        }
        {
            $parameters = @{
                SnapshotPath = $path
                OutputPath   = $TestDrive
                NoOpen       = $true
            }
            & (Join-Path $PSScriptRoot '..\Update-AzureDevOpsAccessExplorerReport.ps1') @parameters
        } | Should -Throw '*no report was written*'
    }
}
