'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { gunzipSync } = require('node:zlib');
const vm = require('node:vm');
const template = fs.readFileSync(path.join(__dirname, '..', 'templates', 'AccessExplorer.html'), 'utf8');
const modelCode = template.match(/<script id="access-model">([\s\S]*?)<\/script>/)[1];
const modelModule = { exports: {} };
vm.runInThisContext(`(function(module){${modelCode}\n})`, { filename: 'AccessExplorer.html#access-model' })(modelModule);
const model = modelModule.exports;
const services = ['boards', 'repos', 'pipelines', 'test-plans', 'artifacts'];

function fixture() {
  const data=JSON.parse(gunzipSync(fs.readFileSync(path.join(__dirname, '..', 'Demo', 'AzureDevOpsAccess.json.gz'))));
  data.schemaVersion=2;data.metadata.scope='organization-project';
  data.resources=data.resources.filter(resource=>['organization','project'].includes(resource.kind));
  const gitId='2e9eb7ed-3c0a-47d4-87c1-0ffdd275fd87';
  data.securityNamespaces=data.securityNamespaces.filter(item=>item.id!==gitId);
  data.securityBindings=data.securityBindings.filter(item=>item.namespaceId!==gitId);
  data.assignments=data.assignments.filter(item=>item.namespaceId!==gitId);
  return data;
}
test('legacy ACL descriptors resolve exact Graph group/service aliases across every access view without mutating the snapshot', () => {
  const data = fixture();
  const sid = 'S-1-9-1551374245-123-456-789-1';
  const serviceId = '12345678-abcd-1234-abcd-123456789012:Build:project-id';
  const graphGroup = `vssgp.${Buffer.from(sid).toString('base64url')}`;
  const graphService = `svc.${Buffer.from(serviceId).toString('base64url')}`;
  const legacyGroup = `Microsoft.TeamFoundation.Identity;${sid}`;
  const legacyService = `Microsoft.TeamFoundation.ServiceIdentity;${serviceId}`;
  for (const principal of data.principals) {
    if (principal.descriptor === 'vssgp.contributors') principal.descriptor = graphGroup;
  }
  for (const edge of data.memberships) {
    if (edge.containerDescriptor === 'vssgp.contributors') edge.containerDescriptor = graphGroup;
    if (edge.memberDescriptor === 'vssgp.contributors') edge.memberDescriptor = graphGroup;
  }
  for (const assignment of data.assignments) {
    if (assignment.principalDescriptor === 'vssgp.contributors') assignment.principalDescriptor = legacyGroup;
  }
  data.principals.push({ kind: 'group', descriptor: graphService, displayName: 'Build service', isTeam: false });
  data.assignments.push({ kind: 'acl', resourceId: 'project:research', namespaceId: data.securityNamespaces.find(n => n.name === 'Project').id,
    principalDescriptor: legacyService, allow: 1, deny: 0 });
  const before = JSON.stringify(data);
  const index = model.indexSnapshot(data);
  assert.equal(index.identityAliases.get(legacyGroup), graphGroup);
  assert.equal(index.identityAliases.get(legacyService), graphService);
  assert.equal(model.userResourceAccess(index, 'aad.alice', 'project:delivery').state, 'Allowed');
  assert.equal(model.userResourceAccess(index, 'aad.alice', 'project:delivery:boards').state, 'Allowed');
  assert.ok(model.grantedResources(index, 'aad.alice', false).has('project:delivery'));
  assert.ok(model.matchingAssignments(index, 'project:delivery', 'aad.alice').some(a => a.grantPath.includes(graphGroup)));
  assert.ok(model.userAssignments(index, 'aad.alice').some(a => a.principalDescriptor === graphGroup));
  assert.ok(model.resourceAccess(index, 'project:delivery', false).some(a => a.principal.descriptor === graphGroup));
  assert.ok(model.resourceAccess(index, 'project:research', false).some(a => a.principal.descriptor === graphService));
  assert.equal(model.resourceHighlight(index, 'project:delivery', false), 'Granted');
  assert.ok(model.effectiveMembers(index, graphGroup).some(member => member.descriptor === 'aad.alice'));
  assert.ok(index.aclIdentityCounts.aliased > 0);
  assert.equal(index.aclIdentityCounts.unresolved, 0);
  assert.equal(JSON.stringify(data), before);
  data.memberships.push({ memberDescriptor: 'aad.alice', containerDescriptor: graphGroup });
  const directIndex = model.indexSnapshot(data);
  assert.ok(model.matchingAssignments(directIndex, 'project:delivery', 'aad.alice', false)
    .some(a => a.principalDescriptor === graphGroup && a.grantPath.length === 2));
  assert.equal(model.userResourceAccess(directIndex, 'aad.alice', 'project:delivery', false).state, 'Allowed');
});

test('AAD group aliases decode with padding; unmatched, ambiguous and malformed descriptors are never guessed', () => {
  const data = fixture();
  const sid = 'S-1-9-123456-1';
  const encoded = Buffer.from(sid).toString('base64url');
  const descriptor = `aadgp.${encoded}`;
  const legacy = `Microsoft.TeamFoundation.Identity;${sid}`;
  const namespaceId = data.securityNamespaces.find(n => n.name === 'Project').id;
  data.principals.push({ kind: 'group', descriptor, displayName: 'Same display name' });
  data.assignments.push({ kind: 'acl', resourceId: 'project:delivery', namespaceId, principalDescriptor: legacy, allow: 1, deny: 0 });
  let index = model.indexSnapshot(data);
  assert.equal(index.identityAliases.get(legacy), descriptor);
  assert.ok(model.resourceAccess(index, 'project:delivery').some(a => a.principal.descriptor === descriptor));
  data.principals.push({ kind: 'group', descriptor: `vssgp.${encoded}`, displayName: 'Same display name' });
  data.principals.push({ kind: 'group', descriptor: 'vssgp.a', displayName: legacy });
  data.principals.push({ kind: 'group', descriptor: 'vssgp.invalid!', displayName: legacy });
  data.assignments.push({ kind: 'acl', resourceId: 'project:delivery', namespaceId,
    principalDescriptor: 'Microsoft.TeamFoundation.Identity;S-1-9-unknown', allow: 1, deny: 0 });
  index = model.indexSnapshot(data);
  assert.equal(index.identityAliases.has(legacy), false);
  assert.equal(index.aclIdentityCounts.unresolved, 2);
  assert.equal(index.assignments.at(-2).principalDescriptor, legacy);
  assert.equal(index.assignments.at(-1).principalDescriptor, 'Microsoft.TeamFoundation.Identity;S-1-9-unknown');
});

test('legacy group aliases preserve explicit deny precedence and exact Graph matches', () => {
  const data = fixture();
  const sid = 'S-1-9-12345-9';
  const descriptor = `vssgp.${Buffer.from(sid).toString('base64url')}`;
  data.principals.push({ kind: 'group', descriptor, displayName: 'Deny group' });
  data.memberships.push({ memberDescriptor: 'aad.alice', containerDescriptor: descriptor });
  data.assignments.push({ kind: 'acl', resourceId: 'project:delivery',
    namespaceId: data.securityNamespaces.find(n => n.name === 'Project').id,
    principalDescriptor: `Microsoft.TeamFoundation.Identity;${sid}`, allow: 0, deny: 1 });
  const index = model.indexSnapshot(data);
  assert.equal(model.userResourceAccess(index, 'aad.alice', 'project:delivery').state, 'Denied');
  assert.equal(model.userResourceAccess(index, 'aad.alice', 'project:delivery:repos').state, 'Denied');
  assert.ok(index.assignments.some(a => a.principalDescriptor === 'aad.carol' && a.kind === 'acl'));
});
function user(accountLicenseType, extra = {}) {
  return { kind: 'user', accessLevel: { accountLicenseType, licensingSource: 'account', status: 'active', ...extra } };
}
function states(principal, visibility = 'private') {
  return services.map(service => model.licenseAccess(principal, service, visibility).state);
}

test('adds exactly five fixed services per project, in requested order, without storing deep resources', () => {
  const snapshot = fixture();
  const index = model.indexSnapshot(snapshot);
  assert.equal(snapshot.resources.length, 3);
  assert.equal(index.resources.size, 13);
  for (const project of snapshot.resources.filter(item => item.kind === 'project')) {
    assert.deepEqual(index.children.get(project.id).map(item => item.service), services);
    assert.ok(index.children.get(project.id).every(item => item.parentId === project.id));
  }
  assert.throws(() => model.indexSnapshot({ ...snapshot, schemaVersion: 1 }), /schema/);
  snapshot.resources.push({ id: 'deep', kind: 'repository' });
  assert.throws(() => model.indexSnapshot(snapshot), /schema/);
});

for (const visibility of ['private', 'public']) {
  test(`Basic includes limited Test Plans execution, not plan management (${visibility})`, () => {
    assert.deepEqual(states(user('express'), visibility), ['Allowed', 'Allowed', 'Allowed', 'Limited', 'Allowed']);
  });
  test(`Basic + Test Plans includes all category features (${visibility})`, () => {
    assert.deepEqual(states(user('advanced'), visibility), services.map(() => 'Allowed'));
  });
}
test('Stakeholder private-project rules include limited Boards/Pipelines, no Repos/Test Plans', () => {
  assert.deepEqual(states(user('stakeholder')), ['Limited', 'Denied', 'Limited', 'Denied', 'Allowed']);
});
test('Stakeholder public-project rules include Repos and full Boards but still not Test Plans', () => {
  assert.deepEqual(states(user('stakeholder'), 'public'), ['Allowed', 'Allowed', 'Limited', 'Denied', 'Allowed']);
});
test('missing visibility is Unknown only for visibility-dependent Stakeholder features', () => {
  assert.equal(model.licenseAccess(user('stakeholder'), 'repos', undefined).state, 'Unknown');
  assert.deepEqual(states(user('stakeholder'), ''), ['Unknown', 'Unknown', 'Limited', 'Denied', 'Allowed']);
  assert.deepEqual(states(user('express'), ''), ['Allowed', 'Allowed', 'Allowed', 'Limited', 'Allowed']);
});
for (const licensingSource of ['', 'none', 'futureSource']) {
  test(`unknown license source ${licensingSource || '(missing)'} cannot grant access`, () => {
    assert.deepEqual(states(user('express', { licensingSource })), services.map(() => 'Unknown'));
  });
}
for (const licensingSource of ['profile', 'auto', 'trial']) {
  test(`returned active Basic level from ${licensingSource} uses its explicit account tier`, () => {
    assert.deepEqual(states(user('express', { licensingSource })), ['Allowed', 'Allowed', 'Allowed', 'Limited', 'Allowed']);
  });
}
for (const [subscription, expected] of [
  ['professional', ['Allowed', 'Allowed', 'Allowed', 'Limited', 'Allowed']],
  ['enterprise', services.map(() => 'Allowed')],
  ['testProfessional', services.map(() => 'Allowed')],
  ['platforms', services.map(() => 'Allowed')]
]) {
  test(`Visual Studio ${subscription} maps to documented feature entitlements`, () => {
    assert.deepEqual(states(user('none', { licensingSource: 'msdn', msdnLicenseType: subscription })), expected);
  });
}
test('recognized subscription benefits override an assigned Stakeholder level', () => {
  assert.deepEqual(states(user('stakeholder', { msdnLicenseType: 'enterprise' })), services.map(() => 'Allowed'));
});
for (const type of ['eligible', 'premium', 'ultimate', 'newSubscription']) {
  test(`unresolved or unsupported MSDN type ${type} is not guessed`, () => {
    assert.deepEqual(states(user('none', { licensingSource: 'msdn', msdnLicenseType: type })), services.map(() => 'Unknown'));
  });
}
for (const type of ['none', 'earlyAdopter', 'professional', 'futureLicense']) {
  test(`unknown account license ${type} is not inferred from its display name`, () => {
    assert.deepEqual(states(user(type, { licenseDisplayName: 'Basic' })), services.map(() => 'Unknown'));
  });
}
for (const status of ['disabled', 'deleted', 'pendingDisabled']) {
  test(`${status} accounts cannot acquire access even with a premium license`, () => {
    assert.deepEqual(states(user('advanced', { status })), services.map(() => 'Denied'));
  });
}
for (const status of ['', 'none', 'expired', 'futureStatus']) {
  test(`${status || 'missing'} status is not assumed active`, () => {
    assert.deepEqual(states(user('express', { status })), services.map(() => 'Unknown'));
  });
}
test('pending invitations retain configured access and are identified as pending', () => {
  const access = model.licenseAccess(user('express', { status: 'pending' }), 'repos', 'private');
  assert.equal(access.state, 'Allowed');
  assert.match(access.reason, /invitation pending/);
});
test('GitHub Enterprise is recognized only when ADO returns its effective Basic account level', () => {
  assert.equal(model.licenseAccess(user('express', { licenseDisplayName: 'GitHub Enterprise' }), 'repos', 'private').state, 'Allowed');
  assert.equal(model.licenseAccess(user('none', { licenseDisplayName: 'GitHub Enterprise' }), 'repos', 'private').state, 'Unknown');
});
test('licenses remain per user, never a group property', () => {
  const snapshot = fixture();
  assert.ok(snapshot.principals.filter(item => item.kind === 'group').every(item => !item.accessLevel));
  assert.equal(model.licenseAccess(null, 'boards', 'private').state, 'Unknown');
});
test('resource highlights include exact users, nested teams and memberless groups without inventing service assignments',()=>{
  const data=fixture();
  data.memberships=[];
  const index=model.indexSnapshot(data);
  assert.equal(model.resourceHighlight(index,'project:delivery',false),'Granted');
  assert.equal(model.resourceHighlight(index,'project:research',false),'Granted');
  assert.ok(model.resourceAccess(index,'project:delivery',false).some(item=>item.principal.descriptor==='vssgp.contributors'));
  for(const service of services){
    assert.equal(model.resourceHighlight(index,`project:delivery:${service}`,false),'None');
    assert.equal(model.resourceHighlight(index,`project:delivery:${service}`,true),service==='repos'?'None':'Granted');
  }
});
test('resource highlight separates deny-only and non-view assignments from grants, including unresolved identities',()=>{
  const data=fixture();
  data.assignments=data.assignments.filter(item=>item.resourceId!=='project:research');
  const projectNamespace=data.securityNamespaces.find(item=>item.name==='Project').id;
  data.assignments.push({kind:'acl',resourceId:'project:research',namespaceId:projectNamespace,principalDescriptor:'missing',allow:0,deny:1});
  let index=model.indexSnapshot(data);
  assert.equal(model.resourceHighlight(index,'project:research',false),'Denied');
  assert.equal(model.resourceAccess(index,'project:research',false).length,0);
  data.assignments.at(-1).allow=2;
  index=model.indexSnapshot(data);
  assert.equal(model.resourceHighlight(index,'project:research',false),'Configured');
  data.assignments.at(-1).allow=0;data.assignments.at(-1).deny=0;
  assert.equal(model.resourceHighlight(model.indexSnapshot(data),'project:research',false),'None');
});
test('resource highlights exclude ancestor-only grants in direct mode and honor license-only user failures',()=>{
  const data=fixture();
  data.assignments=data.assignments.filter(item=>item.resourceId!=='project:delivery');
  let index=model.indexSnapshot(data);
  assert.equal(model.resourceHighlight(index,'project:delivery',true),'Granted');
  assert.equal(model.resourceHighlight(index,'project:delivery',false),'None');
  data.assignments=data.assignments.filter(item=>item.resourceId!=='project:research');
  data.assignments.push({kind:'project-entitlement',resourceId:'project:research',principalDescriptor:'aad.alice'});
  data.principals.find(item=>item.descriptor==='aad.alice').accessLevel.status='disabled';
  index=model.indexSnapshot(data);
  assert.equal(model.resourceHighlight(index,'project:research',true),'Configured');
  assert.equal(model.resourceHighlight(index,'project:research',false),'Configured');
});
test('nested group and team paths produce configured project and category access', () => {
  const index = model.indexSnapshot(fixture());
  const access = model.userResourceAccess(index, 'aad.alice', 'project:delivery:pipelines');
  assert.equal(access.state, 'Allowed');
  const grant = access.assignments.find(item => item.principalDescriptor === 'vssgp.contributors');
  assert.deepEqual(grant.grantPath, ['aad.alice', 'vssgp.team', 'vssgp.contributors']);
  assert.equal(grant.grantType, 'Via Group');
  const team = model.configuredAccess(index, 'vssgp.team', 'project:delivery');
  assert.equal(team.state, 'Allowed');
});
test('direct-scope mode keeps direct users and nested team/group grants but not derived services', () => {
  const index=model.indexSnapshot(fixture());
  assert.equal(model.userResourceAccess(index,'aad.alice','project:delivery',false).state,'Allowed');
  const access=model.userResourceAccess(index,'aad.alice','project:delivery',false);
  assert.deepEqual(access.assignments.find(item=>item.principalDescriptor==='vssgp.contributors').grantPath,
    ['aad.alice','vssgp.team','vssgp.contributors']);
  assert.equal(model.userResourceAccess(index,'aad.carol','project:delivery',false).state,'Allowed');
  assert.equal(model.userResourceAccess(index,'aad.bob','project:research',false).state,'Allowed');
  assert.equal(model.configuredAccess(index,'vssgp.team','project:delivery',false).state,'Allowed');
  for(const service of services){
    const resourceId=`project:delivery:${service}`;
    assert.equal(model.userResourceAccess(index,'aad.alice',resourceId,false).state,'Unknown');
    assert.equal(model.resourceAccess(index,resourceId,false).length,0);
    assert.equal(model.resourceAssignments(index,resourceId,false).length,0);
    assert.ok(!model.grantedResources(index,'aad.alice',false).has(resourceId));
  }
  const rows=model.resourceAccess(index,'project:delivery',false);
  assert.ok(rows.some(item=>item.principal.descriptor==='aad.alice'));
  assert.ok(rows.some(item=>item.principal.descriptor==='vssgp.team'));
  assert.ok(rows.every(item=>item.assignments.every(assignment=>assignment.resourceId==='project:delivery'&&!assignment.isInherited)));
});
test('scope-inherited root grants are excluded without excluding nested memberships', () => {
  const snapshot=fixture();
  snapshot.assignments=snapshot.assignments.filter(item=>item.resourceId!=='project:delivery'||item.principalDescriptor!=='vssgp.admins');
  const index=model.indexSnapshot(snapshot);
  assert.equal(model.userResourceAccess(index,'aad.bob','project:delivery').state,'Allowed');
  assert.equal(model.userResourceAccess(index,'aad.bob','project:delivery',false).state,'Unknown');
  assert.ok(model.resourceAccess(index,'project:delivery').some(item=>item.principal.descriptor==='vssgp.org'));
  assert.ok(!model.resourceAccess(index,'project:delivery',false).some(item=>item.principal.descriptor==='vssgp.org'));
  assert.ok(!model.resourceAccess(index,'project:delivery',false).some(item=>item.principal.descriptor==='aad.bob'));
  assert.equal(model.userResourceAccess(index,'aad.alice','project:delivery',false).state,'Allowed');
});
test('an assignment directly to a team qualifies without treating the team edge as scope inheritance',()=>{
  const snapshot=fixture();
  snapshot.assignments.find(item=>item.principalDescriptor==='vssgp.contributors').principalDescriptor='vssgp.team';
  const index=model.indexSnapshot(snapshot);
  const access=model.userResourceAccess(index,'aad.alice','project:delivery',false);
  assert.equal(access.state,'Allowed');
  assert.deepEqual(access.assignments.find(item=>item.principalDescriptor==='vssgp.team').grantPath,['aad.alice','vssgp.team']);
  assert.ok(model.resourceAccess(index,'project:delivery',false).some(item=>item.principal.descriptor==='vssgp.team'));
  assert.equal(model.userResourceAccess(index,'aad.alice','project:research',false).state,'Unknown');
  assert.ok(!model.resourceAccess(index,'project:research',false).some(item=>item.principal.descriptor==='aad.alice'));
});
test('exact-scope entitlement group routes and organization registration remain direct at their scope only', () => {
  const snapshot=fixture();
  snapshot.assignments.push({kind:'project-entitlement',resourceId:'project:research',principalDescriptor:'aad.alice',inherited:'inherited',groupName:'Readers'});
  const index=model.indexSnapshot(snapshot);
  const access=model.userResourceAccess(index,'aad.alice','project:research',false);
  assert.equal(access.state,'Allowed');
  assert.equal(access.assignments[0].grantType,'Via group (project entitlement)');
  assert.equal(model.userResourceAccess(index,'aad.alice','project:research:repos',false).state,'Unknown');
  assert.equal(model.userResourceAccess(index,'aad.alice','organization:Contoso-Demo',false).state,'Allowed');
  assert.equal(model.userResourceAccess(index,'aad.carol','project:research',false).state,'Unknown');
});
test('direct-scope mode still respects explicit and applicable inherited denies and license gates', () => {
  const snapshot=fixture();
  snapshot.assignments.find(item=>item.kind==='acl'&&item.principalDescriptor==='aad.alice').deny=1;
  let index=model.indexSnapshot(snapshot);
  assert.equal(model.userResourceAccess(index,'aad.alice','project:delivery',false).state,'Denied');
  assert.ok(!model.resourceAccess(index,'project:delivery',false).some(item=>item.principal.descriptor==='aad.alice'));
  const root=snapshot.assignments.find(item=>item.principalDescriptor==='vssgp.org'&&item.token==='$PROJECT');
  assert.ok(root);
  root.allow=0;root.deny=1;
  snapshot.assignments=snapshot.assignments.filter(item=>item.resourceId!=='project:delivery'||item.principalDescriptor!=='vssgp.admins');
  index=model.indexSnapshot(snapshot);
  assert.equal(model.userResourceAccess(index,'aad.bob','project:delivery',false).state,'Denied');
  const carol=snapshot.principals.find(item=>item.descriptor==='aad.carol');
  carol.accessLevel.status='disabled';
  index=model.indexSnapshot(snapshot);
  assert.equal(model.userResourceAccess(index,'aad.carol','project:delivery',false).state,'Denied');
  carol.accessLevel.status='future-status';
  const unverified=model.userResourceAccess(model.indexSnapshot(snapshot),'aad.carol','project:delivery',false);
  assert.equal(unverified.state,'Allowed');
  assert.equal(unverified.licenseUnverified,true);
  assert.equal(model.userResourceAccess(index,'aad.bob','project:delivery:repos',false).state,'Denied');
});
test('explicit inherited markers are excluded even at the same resource ID and checked mode is unchanged', () => {
  const snapshot=fixture();
  snapshot.assignments=snapshot.assignments.filter(item=>item.resourceId!=='project:delivery');
  snapshot.assignments.push({kind:'project-entitlement',resourceId:'project:delivery',principalDescriptor:'aad.alice',isInherited:true});
  const index=model.indexSnapshot(snapshot);
  assert.equal(model.userResourceAccess(index,'aad.alice','project:delivery',false).state,'Unknown');
  for(const resource of index.resources.values()){
    assert.deepEqual(model.resourceAccess(index,resource.id),model.resourceAccess(index,resource.id,true));
    assert.deepEqual(model.userResourceAccess(index,'aad.bob',resource.id),model.userResourceAccess(index,'aad.bob',resource.id,true));
  }
  assert.deepEqual([...model.grantedResources(index,'aad.bob')],[...model.grantedResources(index,'aad.bob',true)]);
});
test('partial membership does not nullify observed configured grants', () => {
  const snapshot = fixture();
  snapshot.coverage.find(item => item.scope === 'organization.memberships').status = 'partial';
  assert.equal(model.userResourceAccess(model.indexSnapshot(snapshot), 'aad.alice', 'project:delivery:boards').state, 'Allowed');
});
test('project group association without a view grant is not project access', () => {
  const snapshot = fixture();
  snapshot.assignments = snapshot.assignments.filter(item => item.kind !== 'acl');
  const index = model.indexSnapshot(snapshot);
  assert.equal(model.userResourceAccess(index, 'aad.alice', 'project:delivery').state, 'Unknown');
  assert.ok(!model.grantedResources(index, 'aad.alice').has('project:delivery'));
});
test('licenses do not create grants, but unverified licenses do not suppress configured service access', () => {
  const snapshot = fixture();
  const index = model.indexSnapshot(snapshot);
  assert.equal(model.userResourceAccess(index, 'aad.alice', 'project:research:repos').state, 'Unknown');
  snapshot.principals.find(item => item.descriptor === 'aad.alice').accessLevel = null;
  const access = model.userResourceAccess(model.indexSnapshot(snapshot), 'aad.alice', 'project:delivery:pipelines');
  assert.equal(access.state, 'Allowed');
  assert.equal(access.licenseUnverified, true);
  assert.match(access.reason, /license unverified/);
});
test('pending eligible Visual Studio users retain configured highlights and resource rows without guessing a license tier', () => {
  const snapshot=fixture();
  snapshot.principals.find(p=>p.descriptor==='aad.alice').accessLevel={
    licensingSource:'msdn',msdnLicenseType:'eligible',accountLicenseType:'none',status:'pending',
    licenseDisplayName:'Visual Studio Subscriber',statusMessage:'Subscription will be validated when the user signs in'
  };
  const index=model.indexSnapshot(snapshot);
  for(const id of ['organization:Contoso-Demo','project:delivery',...services.filter(s=>s!=='repos').map(s=>`project:delivery:${s}`)]){
    const access=model.userResourceAccess(index,'aad.alice',id);
    assert.equal(access.state,'Allowed');
    assert.equal(access.license.state,'Unknown');
    assert.equal(access.licenseUnverified,true);
    assert.match(access.reason,/Subscription will be validated/);
    assert.ok(model.grantedResources(index,'aad.alice').has(id));
    assert.ok(model.resourceAccess(index,id).some(row=>row.principal.descriptor==='aad.alice'&&row.licenseUnverified));
    assert.equal(model.resourceHighlight(index,id),'Granted');
  }
  snapshot.principals.find(p=>p.descriptor==='aad.alice').accessLevel.status='disabled';
  assert.equal(model.grantedResources(model.indexSnapshot(snapshot),'aad.alice').size,0);
});
test('collection administrator paths require exact collection principalName and exclude project scope despite identical SID suffixes',()=>{
  const snapshot=fixture(),sid='S-1-9-1551374245-123-456-789-0-0-0-0-1';
  const descriptor=`vssgp.${Buffer.from(sid).toString('base64url')}`;
  snapshot.principals.push({kind:'group',descriptor,displayName:'Collection administrators',
    principalName:'[CONTOSO-DEMO]\\PROJECT COLLECTION ADMINISTRATORS',scopeResourceIds:[]});
  snapshot.memberships.push({memberDescriptor:'aad.alice',containerDescriptor:descriptor});
  snapshot.memberships.push({memberDescriptor:'vssgp.team',containerDescriptor:descriptor});
  let index=model.indexSnapshot(snapshot);
  const paths=model.collectionAdministratorPaths(index,'aad.alice');
  assert.ok(paths.some(path=>path.length===2&&path.at(-1)===descriptor));
  assert.ok(paths.some(path=>path.length===3&&path.at(-1)===descriptor));
  assert.equal(model.collectionAdministratorPaths(index,'aad.carol').length,0);
  snapshot.principals.push({kind:'group',descriptor:'vssgp.named',displayName:'Project Collection Administrators',
    principalName:'[Contoso-Demo]\\Project Collection Administrators'});
  snapshot.memberships.push({memberDescriptor:'aad.carol',containerDescriptor:'vssgp.named'});
  index=model.indexSnapshot(snapshot);
  assert.equal(model.collectionAdministratorPaths(index,'aad.carol').length,1);
  delete snapshot.principals.at(-1).principalName;
  assert.equal(model.collectionAdministratorPaths(model.indexSnapshot(snapshot),'aad.carol').length,0);
  snapshot.principals.at(-1).principalName='[Contoso-Demo]\\Project Collection Administrators';
  snapshot.principals.at(-1).scopeResourceIds=['project:delivery'];
  assert.equal(model.collectionAdministratorPaths(model.indexSnapshot(snapshot),'aad.carol').length,0);
  snapshot.principals.find(p=>p.descriptor===descriptor).principalName='[Delivery]\\Project Administrators';
  assert.equal(model.collectionAdministratorPaths(model.indexSnapshot(snapshot),'aad.alice').length,0);
});
test('View deny overrides same-scope group allow across all categories', () => {
  const snapshot = fixture();
  snapshot.assignments.find(item => item.kind === 'acl' && item.principalDescriptor === 'aad.alice').deny = 1;
  const index = model.indexSnapshot(snapshot);
  for (const service of services) {
    assert.equal(model.userResourceAccess(index, 'aad.alice', `project:delivery:${service}`).state, 'Denied');
  }
  assert.ok(!model.grantedResources(index, 'aad.alice').has('project:delivery'));
});
test('Collection view deny blocks organization access without changing unrelated project namespace grants', () => {
  const snapshot = fixture();
  const assignment = snapshot.assignments.find(item => item.kind === 'acl' && item.namespaceId === '3e65f728-f8bc-4ecd-8764-7e378b19bfa7');
  assignment.allow = 0;
  assignment.deny = 1;
  const index = model.indexSnapshot(snapshot);
  assert.equal(model.userResourceAccess(index, 'aad.bob', 'organization:Contoso-Demo').state, 'Denied');
  assert.equal(model.userResourceAccess(index, 'aad.bob', 'project:delivery').state, 'Allowed');
  assert.ok(!model.grantedResources(index, 'aad.bob').has('organization:Contoso-Demo'));
});
test('disabled user is absent from every resource user list and has no accessible levels', () => {
  const snapshot = fixture();
  snapshot.principals.find(item => item.descriptor === 'aad.alice').accessLevel.status = 'disabled';
  const index = model.indexSnapshot(snapshot);
  assert.equal(model.grantedResources(index, 'aad.alice').size, 0);
  assert.ok(model.resourceAccess(index, 'project:delivery:repos').every(item => item.principal.descriptor !== 'aad.alice'));
});
test('an unrelated edit/delete deny does not suppress project view access', () => {
  const index = model.indexSnapshot(fixture());
  assert.equal(model.userResourceAccess(index, 'aad.alice', 'project:delivery').state, 'Allowed');
});
test('explicit project read denial overrides inherited root allow', () => {
  const snapshot = fixture();
  const project = snapshot.assignments.find(item => item.kind === 'acl' && item.principalDescriptor === 'vssgp.admins');
  project.allow = 0;
  project.deny = 1;
  assert.equal(model.userResourceAccess(model.indexSnapshot(snapshot), 'aad.bob', 'project:delivery').state, 'Denied');
});
test('Collection permissions never become Project permissions by tree placement', () => {
  const snapshot = fixture();
  snapshot.assignments = snapshot.assignments.filter(item => item.resourceId !== 'project:delivery' &&
    !(item.namespaceId === '52d39943-cb85-4d7f-8fa8-c6baac873819' && item.token === '$PROJECT'));
  assert.equal(model.userResourceAccess(model.indexSnapshot(snapshot), 'aad.bob', 'project:delivery').state, 'Unknown');
});
test('highlight set contains exactly granted levels without changing the complete resource inventory', () => {
  const index = model.indexSnapshot(fixture());
  assert.deepEqual([...model.grantedResources(index, 'aad.alice')].sort(), [
    'organization:Contoso-Demo', 'project:delivery', ...services.filter(s=>s!=='repos').map(service => `project:delivery:${service}`)
  ].sort());
  const bob = model.grantedResources(index, 'aad.bob');
  assert.ok(bob.has('project:delivery:boards'));
  assert.ok(!bob.has('project:delivery:repos'));
  assert.ok(!bob.has('project:delivery:test-plans'));
  assert.ok(!bob.has('project:research:repos'));
  assert.ok(!bob.has('project:research:test-plans'));
  assert.equal(index.resources.size,13);
});
test('resource category rows evaluate each user license but leave group access conditional', () => {
  const index = model.indexSnapshot(fixture());
  const rows = model.resourceAccess(index, 'project:delivery:test-plans');
  assert.ok(rows.some(item => item.principal.descriptor === 'aad.alice' && item.state === 'Limited'));
  assert.ok(!rows.some(item => item.principal.descriptor === 'aad.bob'));
  assert.ok(rows.some(item => item.principal.descriptor === 'vssgp.team' && item.state === 'Per-user license'));
  assert.ok(rows.some(item => item.principal.descriptor === 'vssgp.contributors' && item.state === 'Per-user license'));
  const plans = model.resourceAccess(index, 'project:delivery:test-plans');
  assert.ok(plans.some(item => item.principal.descriptor === 'aad.alice' && item.state === 'Limited'));
  assert.ok(plans.some(item => item.principal.descriptor === 'aad.carol' && item.state === 'Allowed'));
});
test('user details contain configured assignments only, including direct and nested sources, never categories', () => {
  const index = model.indexSnapshot(fixture());
  const rows = model.userAssignments(index, 'aad.alice');
  assert.ok(rows.every(item => ['organization', 'project'].includes(item.resource.kind)));
  assert.ok(rows.every(item => !['scope-membership'].includes(item.kind)));
  assert.ok(rows.some(item => item.grantType === 'Direct user'));
  assert.ok(rows.some(item => item.grantPath.includes('vssgp.team')));
  assert.ok(rows.some(item => item.actions.some(action => action.outcome === 'Denied')));
});
test('reported project entitlements retain their group source without inventing a Graph path', () => {
  const snapshot = fixture();
  snapshot.assignments.push({
    kind: 'project-entitlement', resourceId: 'project:research', principalDescriptor: 'aad.alice',
    inherited: 'inherited', groupName: 'Readers', source: 'user-entitlements'
  });
  const index = model.indexSnapshot(snapshot);
  const access = model.userResourceAccess(index, 'aad.alice', 'project:research:pipelines');
  assert.equal(access.state, 'Allowed');
  assert.equal(access.assignments[0].grantType, 'Via group (project entitlement)');
  assert.equal(access.assignments[0].groupName, 'Readers');
  assert.deepEqual(access.assignments[0].grantPath, ['aad.alice']);
  assert.ok(model.userAssignments(index, 'aad.alice').some(item => item.resource.id === 'project:research'));
});
test('view Deny is honored even when entitlement metadata reports project membership', () => {
  const snapshot = fixture();
  snapshot.assignments.find(item => item.kind === 'acl' && item.principalDescriptor === 'aad.alice').deny = 1;
  snapshot.assignments.push({ kind: 'project-entitlement', resourceId: 'project:delivery', principalDescriptor: 'aad.alice' });
  assert.equal(model.userResourceAccess(model.indexSnapshot(snapshot), 'aad.alice', 'project:delivery').state, 'Denied');
});
test('unknown view action mapping never becomes a guessed grant', () => {
  const snapshot = fixture();
  snapshot.securityNamespaces.find(item => item.name === 'Project').actions = [];
  assert.equal(model.userResourceAccess(model.indexSnapshot(snapshot), 'aad.alice', 'project:delivery').state, 'Unknown');
});
test('cyclic group membership terminates and preserves team routes', () => {
  const snapshot = fixture();
  snapshot.memberships.push({ containerDescriptor: 'vssgp.team', memberDescriptor: 'vssgp.contributors' });
  const index = model.indexSnapshot(snapshot);
  assert.ok(model.membershipPaths(index, 'aad.alice').length < 10);
  assert.deepEqual(model.effectiveMembers(index, 'vssgp.contributors').map(item => item.descriptor), ['aad.alice']);
  assert.equal(model.userResourceAccess(index, 'aad.alice', 'project:delivery:pipelines').state, 'Allowed');
});
