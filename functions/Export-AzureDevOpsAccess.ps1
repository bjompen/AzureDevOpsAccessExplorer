#requires -Version 7.0
#requires -Modules @{ ModuleName = 'ADOPS'; ModuleVersion = '2.5.0' }

function GetAdoRestCollection {
    param(
        [Parameter(Mandatory)][string]$Uri,
        [ValidateSet('None', 'Header', 'Entitlements', 'Offset')]
        [string]$Paging = 'None'
    )

    $currentUri = $Uri
    $offset = 0
    $seenTokens = [System.Collections.Generic.HashSet[string]]::new()
    do {
        if ($Paging -eq 'Header') {
            $response = Invoke-ADOPSRestMethod -Uri $currentUri -FullResponse
            $body = $response.Content
        }
        else {
            $body = Invoke-ADOPSRestMethod -Uri $currentUri
        }
        if ($Paging -eq 'Entitlements') {
            $page = @($body.items)
        }
        elseif ($null -ne $body.value) {
            $page = @($body.value)
        }
        else {
            $page = @($body)
        }
        $page | Where-Object {
            $null -ne $_
        }
        $separator = if ($Uri.Contains('?')) {
            '&'
        }
        else {
            '?'
        }
        if ($Paging -eq 'Offset' -and $page.Count -eq 1000) {
            $offset += 1000
            $currentUri = "$Uri${separator}`$skip=$offset"
            continue
        }
        $token = switch ($Paging) {
            'Header' {
                @($response.Headers['x-ms-continuationtoken'])[0]
            }
            'Entitlements' {
                $body.continuationToken
            }
        }
        if (-not $token) {
            break
        }
        if (-not $seenTokens.Add($token)) {
            throw "Repeated continuation token for '$Uri'."
        }
        $currentUri = "$Uri${separator}continuationToken=$([Uri]::EscapeDataString($token))"
    } while ($true)
}

function AddAdoPrincipal {
    param(
        [Parameter(Mandatory)][object]$Identity,
        [Parameter(Mandatory)][hashtable]$Principals,
        [Parameter(Mandatory)][ValidateSet('user', 'group')][string]$Kind
    )

    $descriptor = [string]$Identity.descriptor
    if (-not $descriptor) {
        throw 'An Azure DevOps identity did not contain a descriptor.'
    }
    if (-not $Principals.ContainsKey($descriptor)) {
        $Principals[$descriptor] = [PSCustomObject]@{
            id               = "${Kind}:$descriptor"
            descriptor       = $descriptor
            nativeId         = [string]$Identity.id
            kind             = $Kind
            displayName      = [string]$Identity.displayName
            principalName    = [string]$Identity.principalName
            mailAddress      = [string]$Identity.mailAddress
            origin           = [string]$Identity.origin
            originId         = [string]$Identity.originId
            accessLevel      = $null
            licenseCoverage  = 'not-in-entitlement-response'
            scopeResourceIds = @()
            isTeam           = $false
            teamIds          = @()
        }
    }
}

function AddAdoScopeAcl {
    param(
        [Parameter(Mandatory)][string]$BaseUri,
        [Parameter(Mandatory)][object]$Namespace,
        [Parameter(Mandatory)][string]$ResourceId,
        [Parameter(Mandatory)][AllowEmptyCollection()][System.Collections.Generic.List[object]]$Bindings,
        [Parameter(Mandatory)][AllowEmptyCollection()][System.Collections.Generic.List[object]]$Assignments,
        [Parameter(Mandatory)][AllowEmptyCollection()][System.Collections.Generic.List[object]]$Coverage,
        [string]$Token,
        [string]$ParentBindingId
    )

    $uri = "$BaseUri/_apis/accesscontrollists/$($Namespace.id)?includeExtendedInfo=true&recurse=false&api-version=7.1"
    if ($Token) {
        $uri += "&token=$([Uri]::EscapeDataString($Token))"
    }
    $acls = @(GetAdoRestCollection -Uri $uri)
    if ($Token -and -not $acls.Count) {
        # A successful query with no ACL has no local inheritance switch to report.
        $Bindings.Add([PSCustomObject]@{
                id                 = "$($Namespace.id)|$Token"
                resourceId         = $ResourceId
                namespaceId        = $Namespace.id
                token              = $Token
                inheritPermissions = $null
                aclStatus          = 'empty'
                parentBindingId    = $ParentBindingId
            })
    }
    foreach ($acl in $acls) {
        if ($Token -and $acl.token -ine $Token) {
            throw "The ACL response did not match the requested scope token '$Token'."
        }
        $bindingToken = if ($Token) { $Token } else { [string]$acl.token }
        $bindingId = "$($Namespace.id)|$bindingToken"
        $Bindings.Add([PSCustomObject]@{
                id                 = $bindingId
                resourceId         = $ResourceId
                namespaceId        = $Namespace.id
                token              = [string]$acl.token
                inheritPermissions = $acl.inheritPermissions
                aclStatus          = 'returned'
                parentBindingId    = $ParentBindingId
            })
        $aces = $acl.acesDictionary
        $descriptors = if ($aces -is [System.Collections.IDictionary]) {
            $aces.Keys
        }
        else {
            $aces.PSObject.Properties.Name
        }
        foreach ($descriptor in $descriptors) {
            $ace = $aces.$descriptor
            $Assignments.Add([PSCustomObject]@{
                    kind                = 'acl'
                    resourceId          = $ResourceId
                    bindingId           = $bindingId
                    namespaceId         = $Namespace.id
                    token               = [string]$acl.token
                    principalDescriptor = [string]$descriptor
                    reportedDescriptor  = [string]$descriptor
                    allow               = ([uint64]$ace.allow).ToString()
                    deny                = ([uint64]$ace.deny).ToString()
                    extendedInfo        = $ace.extendedInfo
                    source              = 'access-control-lists'
                })
        }
    }
    $Coverage.Add([PSCustomObject]@{
            resourceId = $ResourceId
            scope      = "ACL $($Namespace.id) for $ResourceId"
            status     = 'complete'
            itemCount  = $acls.Count
            source     = $uri
        })
}

function Export-AzureDevOpsAccess {
    [CmdletBinding(SupportsShouldProcess)]
    param(
        [Parameter(Mandatory)]
        [ValidateNotNullOrEmpty()]
        [string]$Organization,
        [string]$OutputPath = '.\AccessExplorerReport',
        [switch]$IncludeJson
    )

    $ErrorActionPreference = 'Stop'
    $org = $Organization.Trim()
    if ($org -match '[/\\?#]' -or -not $org) {
        $org = $org -replace '(^https:\/\/|^http:\/\/|^)dev.azure.com\/', ''
    }
    $encodedOrg = [Uri]::EscapeDataString($org)
    $baseUri = "https://dev.azure.com/$encodedOrg"
    $graphUri = "https://vssps.dev.azure.com/$encodedOrg"
    $orgResourceId = "organization:$org"
    $principals = @{}
    $resources = [System.Collections.Generic.List[object]]::new()
    $memberships = [System.Collections.Generic.List[object]]::new()
    $bindings = [System.Collections.Generic.List[object]]::new()
    $assignments = [System.Collections.Generic.List[object]]::new()
    $coverage = [System.Collections.Generic.List[object]]::new()

    $connection = Invoke-ADOPSRestMethod -Uri "$baseUri/_apis/connectionData?api-version=7.1-preview.1"
    $organizationId = [string]$connection.instanceId
    if (-not $organizationId) {
        $organizationId = 'Unknown org ID'
    }
    $resources.Add([PSCustomObject]@{
            id       = $orgResourceId
            nativeId = $organizationId
            name     = $org
            kind     = 'organization'
            parentId = ''
            status   = 'available'
        })

    foreach ($user in (Get-ADOPSUser -Organization $org)) {
        AddAdoPrincipal -Identity $user -Principals $principals -Kind user
    }
    foreach ($group in (Get-ADOPSGroup -Organization $org)) {
        AddAdoPrincipal -Identity $group -Principals $principals -Kind group
    }
    $usersUri = "https://vsaex.dev.azure.com/$encodedOrg/_apis/userentitlements?api-version=7.1"
    foreach ($entitlement in (GetAdoRestCollection -Uri $usersUri -Paging Entitlements)) {
        $user = $entitlement.user
        AddAdoPrincipal -Identity $user -Principals $principals -Kind user
        $principal = $principals[[string]$user.descriptor]
        $principal.nativeId = [string]$entitlement.id
        if (-not $principal.nativeId) {
            $principal.nativeId = [string]$user.id
        }
        $principal.accessLevel = $entitlement.accessLevel
        $principal.licenseCoverage = 'complete'
        foreach ($projectAccess in $entitlement.projectEntitlements) {
            if ($projectAccess.projectRef.id) {
                $assignments.Add([PSCustomObject]@{
                        kind                = 'project-entitlement'
                        resourceId          = "project:$($projectAccess.projectRef.id)"
                        principalDescriptor = [string]$user.descriptor
                        groupName           = [string]$projectAccess.group.displayName
                        inherited           = [string]$projectAccess.projectPermissionInherited
                        source              = 'user-entitlements'
                    })
            }
        }
    }
    $namespaces = @(
        GetAdoRestCollection -Uri "$baseUri/_apis/securitynamespaces?api-version=7.1" |
            Where-Object { $_.name -in 'Collection', 'Project' -or
                $_.namespaceId -eq '2e9eb7ed-3c0a-47d4-87c1-0ffdd275fd87' } |
            ForEach-Object {
                [PSCustomObject]@{
                    id      = [string]$_.namespaceId
                    name    = [string]$_.name
                    actions = @($_.actions)
                }
            }
    )
    $collectionNamespace = $namespaces | Where-Object name -EQ 'Collection'
    $projectNamespace = $namespaces | Where-Object name -EQ 'Project'
    $gitNamespace = $namespaces | Where-Object id -EQ '2e9eb7ed-3c0a-47d4-87c1-0ffdd275fd87'
    $aclParameters = @{
        BaseUri     = $baseUri
        ResourceId  = $orgResourceId
        Bindings    = $bindings
        Assignments = $assignments
        Coverage    = $coverage
    }
    if ($collectionNamespace) {
        # Collection is organization-scoped. Use returned tokens instead of guessing a root token.
        AddAdoScopeAcl @aclParameters -Namespace $collectionNamespace
    }
    if ($projectNamespace) {
        AddAdoScopeAcl @aclParameters -Namespace $projectNamespace -Token '$PROJECT'
    }
    if ($gitNamespace) {
        AddAdoScopeAcl @aclParameters -Namespace $gitNamespace -Token 'repoV2'
    }

    $projects = @(Get-ADOPSProject -Organization $org)
    $coverage.Add([PSCustomObject]@{
            scope     = 'organization.projects'
            status    = 'partial'
            itemCount = $projects.Count
            message   = 'Get-ADOPSProject exposes its default API page; this export does not claim exhaustive project inventory.'
        })
    foreach ($project in $projects) {
        $projectId = [string]$project.id
        $resourceId = "project:$projectId"
        $resources.Add([PSCustomObject]@{
                id        = $resourceId
                nativeId  = $projectId
                projectId = $projectId
                name      = [string]$project.name
                kind      = 'project'
                parentId  = $orgResourceId
                status    = [string]$project.state
                visibility = ([string]$project.visibility).ToLowerInvariant()
            })
        if ($projectNamespace) {
            $aclParameters.ResourceId = $resourceId
            $token = "`$PROJECT:vstfs:///Classification/TeamProject/$projectId"
            $parentBindingId = "$($projectNamespace.id)|`$PROJECT"
            AddAdoScopeAcl @aclParameters -Namespace $projectNamespace -Token $token -ParentBindingId $parentBindingId
        }
        $reposId = "${resourceId}:repos"
        $resources.Add([PSCustomObject]@{
                id        = $reposId
                nativeId  = $projectId
                projectId = $resourceId
                name      = 'Repos'
                kind      = 'git-repositories'
                service   = 'repos'
                parentId  = $resourceId
            })
        $gitToken = "repoV2/$projectId"
        if ($gitNamespace) {
            $aclParameters.ResourceId = $reposId
            AddAdoScopeAcl @aclParameters -Namespace $gitNamespace -Token $gitToken `
                -ParentBindingId "$($gitNamespace.id)|repoV2"
        }
        # Get-ADOPSRepository swallows TF401019/TF200016 failures; the public REST helper preserves fail-fast.
        $repositoriesUri = "$baseUri/$([Uri]::EscapeDataString($projectId))/_apis/git/repositories?includeHidden=false&api-version=7.1"
        $repositories = @(GetAdoRestCollection -Uri $repositoriesUri)
        foreach ($repository in $repositories) {
            if ($repository.isHidden -eq $true) {
                continue
            }
            if (-not $repository.id -or -not $repository.name) {
                throw "A repository in project '$projectId' did not return its ID and name."
            }
            $repositoryId = [string]$repository.id
            $repoResourceId = "${reposId}:$repositoryId"
            $resources.Add([PSCustomObject]@{
                    id         = $repoResourceId
                    nativeId   = $repositoryId
                    projectId  = $resourceId
                    name       = [string]$repository.name
                    kind       = 'repository'
                    parentId   = $reposId
                    url        = [string]$repository.webUrl
                    remoteUrl  = [string]$repository.remoteUrl
                    isDisabled = $repository.isDisabled
                })
            if ($gitNamespace) {
                $aclParameters.ResourceId = $repoResourceId
                AddAdoScopeAcl @aclParameters -Namespace $gitNamespace -Token "$gitToken/$repositoryId" `
                    -ParentBindingId "$($gitNamespace.id)|$gitToken"
            }
        }
        $coverage.Add([PSCustomObject]@{
                resourceId = $reposId
                scope      = 'project.repositories'
                status     = 'complete'
                itemCount  = @($repositories | Where-Object isHidden -NE $true).Count
                source     = $repositoriesUri
                message    = 'Ordinary repositories returned by Azure DevOps; hidden repositories are excluded.'
            })

        $scope = Invoke-ADOPSRestMethod -Uri "$graphUri/_apis/graph/descriptors/${projectId}?api-version=7.1-preview.1"
        if (-not $scope.value) {
            throw "The project '$projectId' did not return a Graph scope descriptor."
        }
        $scopeDescriptor = [Uri]::EscapeDataString($scope.value)
        $groupsUri = "$graphUri/_apis/graph/groups?scopeDescriptor=$scopeDescriptor&api-version=7.1-preview.1"
        foreach ($group in (GetAdoRestCollection -Uri $groupsUri -Paging Header)) {
            AddAdoPrincipal -Identity $group -Principals $principals -Kind group
            $principals[[string]$group.descriptor].scopeResourceIds += $resourceId
            $assignments.Add([PSCustomObject]@{
                    kind                = 'scope-membership'
                    resourceId          = $resourceId
                    principalDescriptor = [string]$group.descriptor
                    source              = 'project-scoped-groups'
                    description         = 'Project-scoped group association; membership is not itself a permission grant.'
                })
        }
        $teamsUri = "$baseUri/_apis/projects/$projectId/teams?`$top=1000&api-version=7.1"
        foreach ($team in (GetAdoRestCollection -Uri $teamsUri -Paging Offset)) {
            $teamId = [string]$team.id
            $teamDescriptor = Invoke-ADOPSRestMethod -Uri "$graphUri/_apis/graph/descriptors/${teamId}?api-version=7.1-preview.1"
            $descriptor = [string]$teamDescriptor.value
            if (-not $descriptor) {
                throw "Team '$teamId' did not return a Graph descriptor."
            }
            if (-not $principals.ContainsKey($descriptor)) {
                $teamIdentity = Get-ADOPSGroup -Organization $org -Descriptor $descriptor
                AddAdoPrincipal -Identity $teamIdentity -Principals $principals -Kind group
            }
            $principal = $principals[$descriptor]
            $principal.isTeam = $true
            $principal.teamIds += $teamId
            if ($resourceId -notin $principal.scopeResourceIds) {
                $principal.scopeResourceIds += $resourceId
                $assignments.Add([PSCustomObject]@{
                        kind                = 'scope-membership'
                        resourceId          = $resourceId
                        principalDescriptor = $descriptor
                        source              = 'project-teams'
                        description         = 'Team association; team membership does not grant every project permission.'
                    })
            }
        }
    }

    # Resolve legacy ACL descriptors and native IDs to Graph descriptors by exact API keys, never names.
    $legacyToGraph = @{}
    $subjects = @($principals.Keys)
    for ($index = 0; $index -lt $subjects.Count; $index += 100) {
        $last = [Math]::Min($index + 99, $subjects.Count - 1)
        $query = [Uri]::EscapeDataString(($subjects[$index..$last] -join ','))
        $identitiesUri = "$graphUri/_apis/identities?subjectDescriptors=$query&queryMembership=None&api-version=7.1"
        foreach ($identity in (GetAdoRestCollection -Uri $identitiesUri)) {
            if ($identity.descriptor -and $identity.subjectDescriptor) {
                $legacyToGraph[[string]$identity.descriptor] = [string]$identity.subjectDescriptor
                $principal = $principals[[string]$identity.subjectDescriptor]
                if ($principal) {
                    $principal.nativeId = [string]$identity.id
                }
            }
        }
    }
    foreach ($assignment in $assignments) {
        if ($assignment.kind -eq 'acl' -and $legacyToGraph.ContainsKey($assignment.principalDescriptor)) {
            $assignment.principalDescriptor = $legacyToGraph[$assignment.principalDescriptor]
        }
    }
    foreach ($principal in $principals.Values) {
        $assignments.Add([PSCustomObject]@{
                kind                = 'organization-directory'
                resourceId          = $orgResourceId
                principalDescriptor = $principal.descriptor
                source              = 'ado-identity-inventory'
                description         = 'Listed in the organization identity inventory; ' +
                'registration or a license is not a grant of every permission.'
            })
    }

    foreach ($group in @($principals.Values | Where-Object kind -EQ 'group')) {
        $descriptor = [Uri]::EscapeDataString($group.descriptor)
        # The public membership getter resolves only selected identity types and does not expose raw edges.
        $uri = "$graphUri/_apis/graph/memberships/${descriptor}?direction=down&depth=1&api-version=7.1-preview.1"
        foreach ($edge in (GetAdoRestCollection -Uri $uri)) {
            $memberships.Add([PSCustomObject]@{
                    containerDescriptor = [string]$edge.containerDescriptor
                    memberDescriptor    = [string]$edge.memberDescriptor
                    source              = 'graph-memberships'
                })
        }
    }
    $coverage.Add([PSCustomObject]@{
            scope     = 'organization.memberships'
            status    = 'partial'
            itemCount = $memberships.Count
            message   = 'Only Azure DevOps membership edges are included; Entra-backed membership may be incomplete. ' +
            'No Microsoft Graph expansion is performed.'
        })
    foreach ($name in 'Collection', 'Project') {
        if ($name -notin $namespaces.name) {
            $coverage.Add([PSCustomObject]@{
                    scope   = "permissions.$name"
                    status  = 'unsupported'
                    message = "The $name namespace was not returned. Its permissions are Unknown."
                })
        }
    }
    if (-not $gitNamespace) {
        $coverage.Add([PSCustomObject]@{
                scope   = 'permissions.Git'
                status  = 'unsupported'
                message = 'Git namespace metadata was not returned. Repository permissions are unverified.'
            })
    }

    $snapshot = [ordered]@{
        schemaVersion      = 3
        metadata           = @{
            scope            = 'organization-project-repository'
            exportId         = [guid]::NewGuid().ToString()
            organization     = @{
                name = $org
                id   = $organizationId
            }
            exportedAtUtc    = [DateTime]::UtcNow.ToString('o')
            collectionStatus = 'partial'
        }
        principals         = @($principals.Values | Sort-Object descriptor)
        memberships        = @($memberships)
        resources          = @($resources)
        securityNamespaces = $namespaces
        securityBindings   = @($bindings)
        assignments        = @($assignments | Where-Object {
                $_.resourceId -in $resources.id
            })
        coverage           = @($coverage)
    }
    $directory = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputPath)
    $snapshotPath = Join-Path $directory 'AzureDevOpsAccess.json.gz'
    if (-not $PSCmdlet.ShouldProcess($snapshotPath, 'Write organization, project and repository access snapshot')) {
        return
    }
    $null = New-Item -ItemType Directory -Path $directory -Force
    $temporaryPath = "$snapshotPath.$([guid]::NewGuid().ToString('N')).tmp"
    $jsonTemporaryPath = $null
    try {
        $stream = [System.IO.File]::Create($temporaryPath)
        try {
            $gzip = [System.IO.Compression.GZipStream]::new($stream, [System.IO.Compression.CompressionLevel]::Optimal)
            try {
                $json = ConvertTo-Json -InputObject $snapshot -Depth 50 -Compress
                $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
                $gzip.Write($bytes, 0, $bytes.Length)
            }
            finally {
                $gzip.Dispose()
            }
        }
        finally {
            $stream.Dispose()
        }
        if ($IncludeJson) {
            $jsonPath = Join-Path $directory 'AzureDevOpsAccess.json'
            $jsonTemporaryPath = "$jsonPath.$([guid]::NewGuid().ToString('N')).tmp"
            [System.IO.File]::WriteAllBytes($jsonTemporaryPath, $bytes)
        }
        Move-Item -LiteralPath $temporaryPath -Destination $snapshotPath -Force
        if ($IncludeJson) {
            Move-Item -LiteralPath $jsonTemporaryPath -Destination $jsonPath -Force
        }
    }
    finally {
        if (Test-Path -LiteralPath $temporaryPath) {
            Remove-Item -LiteralPath $temporaryPath -Force
        }
        if ($jsonTemporaryPath -and (Test-Path -LiteralPath $jsonTemporaryPath)) {
            Remove-Item -LiteralPath $jsonTemporaryPath -Force
        }
    }
    return $snapshotPath
}
