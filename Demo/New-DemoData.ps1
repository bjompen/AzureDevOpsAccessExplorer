#requires -Version 7.0

[CmdletBinding(SupportsShouldProcess)]
param(
    [string]$OutputPath = $PSScriptRoot
)

$ErrorActionPreference = 'Stop'
$orgId = 'organization:Contoso-Demo'
$projectId = 'project:delivery'
$secondProjectId = 'project:research'
$collectionNamespace = '3e65f728-f8bc-4ecd-8764-7e378b19bfa7'
$projectNamespace = '52d39943-cb85-4d7f-8fa8-c6baac873819'
$gitNamespace = '2e9eb7ed-3c0a-47d4-87c1-0ffdd275fd87'
$rootToken = '$PROJECT'
$projectToken = '$PROJECT:vstfs:///Classification/TeamProject/delivery'
$secondToken = '$PROJECT:vstfs:///Classification/TeamProject/research'
$principals = @(
    @{
        id              = 'user:alice'
        descriptor      = 'aad.alice'
        kind            = 'user'
        displayName     = 'Alice Adams'
        principalName   = 'alice@contoso.example'
        mailAddress     = 'alice@contoso.example'
        origin          = 'aad'
        licenseCoverage = 'complete'
        accessLevel     = @{
            licenseDisplayName = 'Basic'
            accountLicenseType = 'express'
            licensingSource    = 'account'
            status             = 'active'
            assignmentSource   = 'groupRule'
        }
    }
    @{
        id              = 'user:bob'
        descriptor      = 'aad.bob'
        kind            = 'user'
        displayName     = 'Bob Brown'
        principalName   = 'bob@contoso.example'
        origin          = 'aad'
        licenseCoverage = 'complete'
        accessLevel     = @{
            licenseDisplayName = 'Stakeholder'
            accountLicenseType = 'stakeholder'
            licensingSource    = 'account'
            status             = 'active'
            assignmentSource   = 'unknown'
        }
    }
    @{
        id              = 'user:carol'
        descriptor      = 'aad.carol'
        kind            = 'user'
        displayName     = 'Carol Clark'
        principalName   = 'carol@contoso.example'
        origin          = 'aad'
        licenseCoverage = 'complete'
        accessLevel     = @{
            licenseDisplayName = 'Visual Studio Enterprise'
            licensingSource    = 'msdn'
            msdnLicenseType    = 'enterprise'
            accountLicenseType = 'none'
            status             = 'active'
            assignmentSource   = 'unknown'
        }
    }
    @{
        id               = 'group:contributors'
        descriptor       = 'vssgp.contributors'
        kind             = 'group'
        displayName      = '[Delivery]\Contributors'
        origin           = 'vsts'
        scopeResourceIds = @($projectId)
        isTeam           = $false
    }
    @{
        id               = 'group:admins'
        descriptor       = 'vssgp.admins'
        kind             = 'group'
        displayName      = '[Delivery]\Project Administrators'
        origin           = 'vsts'
        scopeResourceIds = @($projectId)
        isTeam           = $false
    }
    @{
        id               = 'group:team'
        descriptor       = 'vssgp.team'
        kind             = 'group'
        displayName      = 'Delivery Team'
        origin           = 'vsts'
        scopeResourceIds = @($projectId)
        isTeam           = $true
        teamIds          = @('delivery-team')
    }
    @{
        id               = 'group:org'
        descriptor       = 'vssgp.org'
        kind             = 'group'
        displayName      = '[Contoso-Demo]\Project Collection Administrators'
        origin           = 'vsts'
        scopeResourceIds = @()
        isTeam           = $false
    }
)
$memberships = @(
    @{
        containerDescriptor = 'vssgp.team'
        memberDescriptor    = 'aad.alice'
    }
    @{
        containerDescriptor = 'vssgp.contributors'
        memberDescriptor    = 'vssgp.team'
    }
    @{
        containerDescriptor = 'vssgp.admins'
        memberDescriptor    = 'aad.bob'
    }
    @{
        containerDescriptor = 'vssgp.org'
        memberDescriptor    = 'aad.bob'
    }
)
$resources = @(
    @{
        id       = $orgId
        kind     = 'organization'
        name     = 'Contoso-Demo'
        nativeId = 'demo-org'
        parentId = ''
    }
    @{
        id       = $projectId
        kind     = 'project'
        name     = 'Delivery'
        nativeId = 'delivery'
        visibility = 'private'
        parentId = $orgId
    }
    @{
        id       = $secondProjectId
        kind     = 'project'
        name     = 'Research'
        nativeId = 'research'
        visibility = 'public'
        parentId = $orgId
    }
)
$namespaces = @(
    @{
        id      = $collectionNamespace
        name    = 'Collection'
        actions = @(
            @{
                bit         = 1
                name        = 'GENERIC_READ'
                displayName = 'View instance-level information'
            }
            @{
                bit         = 4
                name        = 'CREATE_PROJECTS'
                displayName = 'Create new projects'
            }
        )
    }
    @{
        id      = $projectNamespace
        name    = 'Project'
        actions = @(
            @{
                bit         = 1
                name        = 'GENERIC_READ'
                displayName = 'View project-level information'
            }
            @{
                bit         = 2
                name        = 'GENERIC_WRITE'
                displayName = 'Edit project-level information'
            }
            @{
                bit         = 4
                name        = 'DELETE'
                displayName = 'Delete team project'
            }
        )
    }
)
$bindings = @(
    @{
        id                 = "$collectionNamespace|demo-collection"
        namespaceId        = $collectionNamespace
        resourceId         = $orgId
        token              = 'demo-collection'
        inheritPermissions = $false
    }
    @{
        id                 = "$projectNamespace|$rootToken"
        namespaceId        = $projectNamespace
        resourceId         = $orgId
        token              = $rootToken
        inheritPermissions = $false
    }
    @{
        id                 = "$projectNamespace|$projectToken"
        namespaceId        = $projectNamespace
        resourceId         = $projectId
        token              = $projectToken
        inheritPermissions = $true
        parentBindingId    = "$projectNamespace|$rootToken"
    }
    @{
        id                 = "$projectNamespace|$secondToken"
        namespaceId        = $projectNamespace
        resourceId         = $secondProjectId
        token              = $secondToken
        inheritPermissions = $false
    }
)
$assignments = @(
    @{
        resourceId = $secondProjectId
        bindingId = "$projectNamespace|$secondToken"
        namespaceId = $projectNamespace
        token = $secondToken
        principalDescriptor = 'aad.bob'
        allow = 1
        deny = 0
    }
    @{
        resourceId = $projectId
        bindingId = "$projectNamespace|$projectToken"
        namespaceId = $projectNamespace
        token = $projectToken
        principalDescriptor = 'aad.carol'
        allow = 1
        deny = 0
    }
    @{
        resourceId          = $orgId
        bindingId           = "$collectionNamespace|demo-collection"
        namespaceId         = $collectionNamespace
        token               = 'demo-collection'
        principalDescriptor = 'vssgp.org'
        allow               = 5
        deny                = 0
    }
    @{
        resourceId          = $orgId
        bindingId           = "$projectNamespace|$rootToken"
        namespaceId         = $projectNamespace
        token               = $rootToken
        principalDescriptor = 'vssgp.org'
        allow               = 7
        deny                = 0
    }
    @{
        resourceId          = $projectId
        bindingId           = "$projectNamespace|$projectToken"
        namespaceId         = $projectNamespace
        token               = $projectToken
        principalDescriptor = 'vssgp.contributors'
        allow               = 1
        deny                = 0
    }
    @{
        resourceId          = $projectId
        bindingId           = "$projectNamespace|$projectToken"
        namespaceId         = $projectNamespace
        token               = $projectToken
        principalDescriptor = 'vssgp.admins'
        allow               = 7
        deny                = 0
    }
    @{
        resourceId          = $projectId
        bindingId           = "$projectNamespace|$projectToken"
        namespaceId         = $projectNamespace
        token               = $projectToken
        principalDescriptor = 'aad.alice'
        allow               = 0
        deny                = 2
    }
)
$namespaces += @{
    id = $gitNamespace
    name = 'Git Repositories'
    actions = @(
        @{ bit = 2; name = 'GenericRead'; displayName = 'Read' }
        @{ bit = 4; name = 'GenericContribute'; displayName = 'Contribute' }
        @{ bit = 8; name = 'ForcePush'; displayName = 'Force push' }
        @{ bit = 16; name = 'CreateBranch'; displayName = 'Create branch' }
        @{ bit = 8192; name = 'ManagePermissions'; displayName = 'Manage permissions' }
        @{ bit = 32768; name = 'PullRequestBypassPolicy'; displayName = 'Bypass policies when completing pull requests' }
        @{ bit = 65536; name = 'AdvancedSecurityRead'; displayName = 'View Advanced Security alerts' }
    )
}
$bindings += @{
    id = "$gitNamespace|repoV2"; namespaceId = $gitNamespace; resourceId = $orgId
    token = 'repoV2'; inheritPermissions = $false; aclStatus = 'returned'
}
foreach ($project in @($resources | Where-Object kind -EQ 'project')) {
    $reposId = "$($project.id):repos"
    $token = "repoV2/$($project.nativeId)"
    $resources += @{
        id = $reposId; name = 'Repos'; kind = 'git-repositories'; service = 'repos'
        parentId = $project.id; projectId = $project.id
    }
    $bindings += @{
        id = "$gitNamespace|$token"; namespaceId = $gitNamespace; resourceId = $reposId
        token = $token; inheritPermissions = $true; parentBindingId = "$gitNamespace|repoV2"; aclStatus = 'returned'
    }
    $assignments += @{
        resourceId = $reposId; bindingId = "$gitNamespace|$token"; namespaceId = $gitNamespace; token = $token
        principalDescriptor = if ($project.id -eq $projectId) { 'vssgp.contributors' } else { 'aad.bob' }
        allow = 22; deny = 0
    }
}
$assignments += @{
    resourceId = $orgId; bindingId = "$gitNamespace|repoV2"; namespaceId = $gitNamespace; token = 'repoV2'
    principalDescriptor = 'aad.carol'; allow = 2; deny = 8
}
foreach ($repo in @(
        @{ id = 'app'; name = 'Application'; disabled = $false; inherit = $true; allow = 4; deny = 0 }
        @{ id = 'restricted'; name = 'Restricted'; disabled = $false; inherit = $true; allow = 65536; deny = 2 }
        @{ id = 'isolated'; name = 'Isolated'; disabled = $false; inherit = $false; allow = 2; deny = 0 }
        @{ id = 'archived'; name = 'Archived'; disabled = $true; inherit = $true; allow = 0; deny = 0 }
    )) {
    $resourceId = "${projectId}:repos:$($repo.id)"
    $token = "repoV2/delivery/$($repo.id)"
    $resources += @{
        id = $resourceId; nativeId = $repo.id; name = $repo.name; kind = 'repository'
        parentId = "${projectId}:repos"; projectId = $projectId; isDisabled = $repo.disabled
        url = "https://dev.azure.com/Contoso-Demo/Delivery/_git/$($repo.name)"
    }
    $bindings += @{
        id = "$gitNamespace|$token"; resourceId = $resourceId; namespaceId = $gitNamespace; token = $token
        inheritPermissions = $repo.inherit; parentBindingId = "$gitNamespace|repoV2/delivery"; aclStatus = 'returned'
    }
    $assignments += @{
        resourceId = $resourceId; bindingId = "$gitNamespace|$token"; namespaceId = $gitNamespace; token = $token
        principalDescriptor = 'aad.alice'; allow = $repo.allow; deny = $repo.deny
        extendedInfo = @{ inheritedAllow = if ($repo.inherit) { 22 } else { 0 } }
    }
}
$assignments += @{
    resourceId = "${projectId}:repos:restricted"; bindingId = "$gitNamespace|repoV2/delivery/restricted"
    namespaceId = $gitNamespace; token = 'repoV2/delivery/restricted'
    principalDescriptor = 'vssgp.team'; allow = 0; deny = 4
}
foreach ($assignment in $assignments) {
    $assignment.kind = 'acl'
    $assignment.source = 'synthetic-acl'
}
foreach ($principal in $principals) {
    $assignments += @{
        kind                = 'organization-directory'
        resourceId          = $orgId
        principalDescriptor = $principal.descriptor
        source              = 'synthetic-identity-inventory'
        description         = 'Organization identity registration, not a grant of every permission.'
    }
    foreach ($scopeId in $principal.scopeResourceIds) {
        $assignments += @{
            kind                = 'scope-membership'
            resourceId          = $scopeId
            principalDescriptor = $principal.descriptor
            source              = 'synthetic-project-groups'
            description         = 'Project group/team association, not a permission grant.'
        }
    }
}
$coverage = @(
    @{
        scope   = 'organization.memberships'
        status  = 'complete'
        message = 'Synthetic membership graph is complete.'
    }
    @{
        scope   = 'organization.projects'
        status  = 'complete'
        message = 'Synthetic project inventory is complete.'
    }
)
foreach ($binding in $bindings) {
    $coverage += @{
        resourceId = $binding.resourceId
        scope      = "ACL $($binding.namespaceId) for $($binding.resourceId)"
        status     = 'complete'
    }
}
$snapshot = @{
    schemaVersion      = 3
    metadata           = @{
        scope            = 'organization-project-repository'
        exportId         = 'synthetic-org-project-demo'
        organization     = @{
            name = 'Contoso-Demo'
            id   = 'demo-org'
        }
        exportedAtUtc    = '2026-10-28T12:00:00Z'
        collectionStatus = 'complete'
        synthetic        = $true
    }
    principals         = $principals
    memberships        = $memberships
    resources          = $resources
    securityNamespaces = $namespaces
    securityBindings   = $bindings
    assignments        = $assignments
    coverage           = $coverage
}
$directory = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputPath)
$path = Join-Path $directory 'AzureDevOpsAccess.json.gz'
if ($PSCmdlet.ShouldProcess($path, 'Write synthetic organization/project snapshot')) {
    $null = New-Item -ItemType Directory -Path $directory -Force
    $file = [System.IO.File]::Create($path)
    try {
        $gzip = [System.IO.Compression.GZipStream]::new($file, [System.IO.Compression.CompressionLevel]::Optimal)
        try {
            $json = ConvertTo-Json -InputObject $snapshot -Depth 40 -Compress
            $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
            $gzip.Write($bytes, 0, $bytes.Length)
        }
        finally {
            $gzip.Dispose()
        }
    }
    finally {
        $file.Dispose()
    }
    $updateParameters = @{
        SnapshotPath = $path
        OutputPath   = $directory
        NoOpen       = $true
    }
    & (Join-Path $PSScriptRoot '..\Update-AzureDevOpsAccessExplorerReport.ps1') @updateParameters
}
