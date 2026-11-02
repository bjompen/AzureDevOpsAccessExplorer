'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {gunzipSync}=require('node:zlib');
const template=fs.readFileSync(path.join(__dirname,'..','templates','AccessExplorer.html'),'utf8');
const moduleModel={exports:{}};
vm.runInThisContext(`(function(module){${template.match(/<script id="access-model">([\s\S]*?)<\/script>/)[1]}\n})`)(moduleModel);
const m=moduleModel.exports,ns='2e9eb7ed-3c0a-47d4-87c1-0ffdd275fd87',repos='project:delivery:repos',app=`${repos}:app`;
const fixture=()=>JSON.parse(gunzipSync(fs.readFileSync(path.join(__dirname,'..','Demo','AzureDevOpsAccess.json.gz'))));
const action=(index,user,resource,key)=>m.gitPermissions(index,user,resource).actions.find(a=>a.key===key);
function ace(data,resource,identity,allow,deny=0){
  const binding=data.securityBindings.find(b=>b.resourceId===resource&&b.namespaceId===ns);
  const entry={kind:'acl',resourceId:resource,bindingId:binding.id,namespaceId:ns,token:binding.token,principalDescriptor:identity,allow:String(allow),deny:String(deny)};
  data.assignments.push(entry);return entry;
}
test('schema3 uses real All repositories nodes with exactly four repository children, schema2 has no fabricated Git grants',()=>{
  const data=fixture(),index=m.indexSnapshot(data);
  assert.equal(index.children.get(repos).length,4);
  assert.equal(index.children.get('project:delivery').filter(r=>r.service==='repos').length,1);
  assert.equal(index.resources.get(app).parentId,repos);
  data.schemaVersion=2;data.metadata.scope='organization-project';
  data.resources=data.resources.filter(r=>['organization','project'].includes(r.kind));
  data.securityBindings=data.securityBindings.filter(b=>b.namespaceId!==ns);
  data.securityNamespaces=data.securityNamespaces.filter(n=>n.id!==ns);
  data.assignments=data.assignments.filter(a=>a.namespaceId!==ns);
  const old=m.indexSnapshot(data);
  assert.equal(old.resources.size,13);
  assert.equal(m.userResourceAccess(old,'aad.alice',repos).state,'Unknown');
  assert.match(m.gitPermissions(old,'aad.alice',repos).issues.join(' '),/not collected.*Re-export/);
});
test('Git GenericRead not Project GENERIC_READ drives highlights; all actions including Not set and newer metadata are returned',()=>{
  const index=m.indexSnapshot(fixture()),git=m.gitPermissions(index,'aad.alice',app);
  assert.equal(git.actions.length,7);
  assert.equal(action(index,'aad.alice',app,'GenericRead').outcome,'Allow');
  assert.equal(action(index,'aad.alice',app,'AdvancedSecurityRead').outcome,'Not set');
  assert.ok(m.grantedResources(index,'aad.alice').has(app));
  const data=fixture();data.assignments=data.assignments.filter(a=>a.namespaceId!==ns);
  const empty=m.indexSnapshot(data);
  assert.equal(m.userResourceAccess(empty,'aad.alice','project:delivery').state,'Allowed');
  assert.equal(m.userResourceAccess(empty,'aad.alice',app).state,'Unknown');
  assert.ok(!m.grantedResources(empty,'aad.alice').has(app));
});
test('same identity child Allow replaces parent Deny per bit, while unrelated bits inherit',()=>{
  const data=fixture();
  ace(data,repos,'aad.alice',16,8);
  ace(data,app,'aad.alice',8);
  const index=m.indexSnapshot(data);
  const force=action(index,'aad.alice',app,'ForcePush');
  assert.equal(force.outcome,'Allow');
  assert.ok(force.sources.every(s=>s.resourceId===app&&!s.isInherited));
  assert.equal(action(index,'aad.alice',app,'CreateBranch').outcome,'Allow');
  assert.ok(action(index,'aad.alice',app,'CreateBranch').sources.some(s=>s.resourceId===repos));
});
test('another group Deny still defeats direct child Allow; all nested/team paths explain final result',()=>{
  const data=fixture();
  ace(data,repos,'vssgp.contributors',0,8);
  ace(data,app,'aad.alice',8);
  const index=m.indexSnapshot(data),force=action(index,'aad.alice',app,'ForcePush');
  assert.equal(force.outcome,'Deny');
  assert.ok(force.sources.some(s=>s.outcome==='Allow'&&!s.isInherited));
  assert.ok(force.sources.some(s=>s.outcome==='Deny'&&s.isInherited&&s.grantPath.join('|')==='aad.alice|vssgp.team|vssgp.contributors'));
});
test('inheritance off excludes Git ancestors, empty ACL inherits without inventing returned flags, missing ACL remains unverified',()=>{
  const data=fixture(),isolated=`${repos}:isolated`;
  let index=m.indexSnapshot(data);
  assert.equal(action(index,'aad.alice',isolated,'GenericRead').outcome,'Allow');
  assert.equal(action(index,'aad.alice',isolated,'CreateBranch').outcome,'Not set');
  const binding=data.securityBindings.find(b=>b.resourceId===app&&b.namespaceId===ns);
  data.assignments=data.assignments.filter(a=>a.bindingId!==binding.id);
  binding.inheritPermissions=null;binding.aclStatus='empty';
  index=m.indexSnapshot(data);
  assert.equal(action(index,'aad.alice',app,'GenericRead').outcome,'Allow');
  assert.equal(m.gitPermissions(index,'aad.alice',app).bindings[0].inheritPermissions,null);
  binding.aclStatus='missing';
  index=m.indexSnapshot(data);
  assert.equal(m.userResourceAccess(index,'aad.alice',app).state,'Unknown');
  assert.equal(m.gitPermissions(index,'aad.alice',app).complete,false);
});
test('Git root defaults use only Git ancestry and cannot leak into project or Collection grants',()=>{
  const data=fixture(),index=m.indexSnapshot(data);
  assert.equal(action(index,'aad.carol',app,'ForcePush').outcome,'Deny');
  assert.ok(action(index,'aad.carol',app,'ForcePush').sources.every(s=>s.token==='repoV2'));
  data.assignments=data.assignments.filter(a=>a.namespaceId!==ns||a.resourceId!=='organization:Contoso-Demo');
  const next=m.indexSnapshot(data);
  assert.equal(action(next,'aad.carol',app,'GenericRead').outcome,'Not set');
  assert.equal(m.userResourceAccess(next,'aad.carol','project:delivery').state,'Allowed');
  const binding=data.securityBindings.find(b=>b.resourceId===app&&b.namespaceId===ns);
  binding.parentBindingId=data.securityBindings.find(b=>b.namespaceId!==ns&&b.resourceId==='project:delivery').id;
  assert.equal(m.gitPermissions(m.indexSnapshot(data),'aad.alice',app).complete,false);
});
test('Include inherited filters evidence and highlights, never effective permissions or applicable denies',()=>{
  const data=fixture();ace(data,repos,'vssgp.contributors',0,4);
  const index=m.indexSnapshot(data);
  assert.equal(m.gitAccess(index,'aad.alice',app,false).git,m.gitAccess(index,'aad.alice',app,true).git);
  assert.equal(action(index,'aad.alice',app,'GenericContribute').outcome,'Deny');
  assert.equal(m.gitAccess(index,'aad.alice',app,false).state,'Allowed');
  assert.equal(m.grantedResources(index,'aad.alice',false).has(app),false);
  assert.equal(m.grantedResources(index,'aad.alice',true).has(app),true);
  assert.equal(m.gitAccess(index,'aad.alice',app,false).assignments.every(a=>!a.isInherited),true);
});
test('non-read/deny-only and unresolved Git principals stay inspectable without grant highlights',()=>{
  const data=fixture();
  data.assignments=data.assignments.filter(a=>a.namespaceId!==ns);
  ace(data,app,'aad.alice',65536,2);
  ace(data,app,'unresolved-legacy',0,4);
  const index=m.indexSnapshot(data);
  const rows=m.resourceAccess(index,app);
  assert.ok(rows.some(row=>row.principal.descriptor==='aad.alice'&&row.git.actions.some(a=>a.outcome==='Allow')));
  assert.ok(rows.some(row=>row.principal.kind==='unresolved'));
  assert.equal(m.resourceHighlight(index,app),'Configured');
  assert.ok(!m.grantedResources(index,'aad.alice').has(app));
});
test('license/project/disabled restrictions do not erase ACL Allow and configured-only rows remain inspectable',()=>{
  for(const mode of ['disabled-repo','license-denied','project-denied','unverified-license']){
    const data=fixture();
    if(mode==='disabled-repo')data.resources.find(r=>r.id===app).isDisabled=true;
    if(mode==='license-denied')data.principals.find(p=>p.descriptor==='aad.alice').accessLevel.accountLicenseType='stakeholder';
    if(mode==='project-denied')data.assignments.find(a=>a.namespaceId!==ns&&a.principalDescriptor==='aad.alice'&&a.kind==='acl').deny=1;
    if(mode==='unverified-license')data.principals.find(p=>p.descriptor==='aad.alice').accessLevel=null;
    const index=m.indexSnapshot(data),access=m.gitAccess(index,'aad.alice',app);
    assert.equal(access.git.actions.find(a=>a.key==='GenericRead').outcome,'Allow');
    assert.equal(access.state,mode==='unverified-license'?'Allowed':'Denied');
    assert.ok(m.resourceAccess(index,app).some(r=>r.principal.descriptor==='aad.alice'));
  }
});
test('incomplete membership, unknown bits and system administrator exceptions qualify rather than fabricate grants',()=>{
  const data=fixture();
  data.coverage.find(c=>c.scope==='organization.memberships').status='partial';
  data.principals.find(p=>p.descriptor==='vssgp.org').principalName='[Contoso-Demo]\\Project Collection Administrators';
  ace(data,app,'aad.alice',1048576);
  const index=m.indexSnapshot(data);
  assert.match(m.gitPermissions(index,'aad.alice',app).issues.join(' '),/Membership paths may be incomplete/);
  assert.equal(m.gitPermissions(index,'aad.alice',app).unknownBits,'1048576');
  assert.match(m.gitPermissions(index,'aad.bob',app).issues.join(' '),/Administrator\/system exceptions/);
  assert.ok(m.gitPermissions(index,'aad.bob',app).actions.every(a=>a.outcome==='Not set'));
});
test('legacy aliases, user details, group scope assignments, and extended info all reuse canonical Git evidence',()=>{
  const data=fixture(),sid='S-1-9-12345-123',graph=`vssgp.${Buffer.from(sid).toString('base64url')}`;
  data.principals.find(p=>p.descriptor==='vssgp.contributors').descriptor=graph;
  data.memberships.find(e=>e.containerDescriptor==='vssgp.contributors').containerDescriptor=graph;
  for(const a of data.assignments)if(a.principalDescriptor==='vssgp.contributors')a.principalDescriptor=`Microsoft.TeamFoundation.Identity;${sid}`;
  const index=m.indexSnapshot(data),read=action(index,'aad.alice',app,'GenericRead');
  assert.equal(read.outcome,'Allow');
  assert.ok(read.sources.some(s=>s.grantPath.includes(graph)));
  assert.ok(m.userAssignments(index,'aad.alice').some(a=>a.resource.id===app));
  assert.ok(m.userAssignments(index,graph).some(a=>a.resource.id===repos));
  assert.ok(action(index,'aad.alice',app,'GenericContribute').sources.some(s=>s.extendedInfo));
  assert.equal(m.gitPermissions(index,'aad.alice',app),m.gitPermissions(index,'aad.alice',app));
});
test('extended effective masks are consistency evidence, never a substitute for combined ACL results',()=>{
  const data=fixture();
  const entry=data.assignments.find(a=>a.resourceId===app&&a.principalDescriptor==='aad.alice'&&a.namespaceId===ns);
  entry.extendedInfo={effectiveAllow:0,effectiveDeny:4};
  const index=m.indexSnapshot(data),git=m.gitPermissions(index,'aad.alice',app);
  assert.equal(action(index,'aad.alice',app,'GenericContribute').outcome,'Allow');
  assert.match(git.issues.join(' '),/extended effective masks differ.*unverified/);
});
test('demo retains conflicting group/team evidence, and malformed resource associations are rejected',()=>{
  const data=fixture(),index=m.indexSnapshot(data);
  const contribute=action(index,'aad.alice',`${repos}:restricted`,'GenericContribute');
  assert.equal(contribute.outcome,'Deny');
  assert.ok(contribute.sources.some(s=>s.principalDescriptor==='vssgp.team'&&s.outcome==='Deny'));
  assert.ok(contribute.sources.some(s=>s.principalDescriptor==='vssgp.contributors'&&s.outcome==='Allow'));
  data.resources.find(r=>r.id===app).projectId='project:research';
  assert.throws(()=>m.indexSnapshot(data),/hierarchy/);
});
test('absent binding status, mismatched token and missing namespace remain unverified, never guessed empty grants',()=>{
  for(const fault of ['status','token','namespace']){
    const data=fixture(),binding=data.securityBindings.find(b=>b.resourceId===app&&b.namespaceId===ns);
    if(fault==='status')delete binding.aclStatus;
    if(fault==='token')binding.token+='/refs/heads/main';
    if(fault==='namespace')data.securityNamespaces=data.securityNamespaces.filter(n=>n.id!==ns);
    const index=m.indexSnapshot(data),git=m.gitPermissions(index,'aad.alice',app);
    assert.equal(git.complete,false);
    assert.equal(m.gitAccess(index,'aad.alice',app).state,'Unknown');
    assert.ok(git.issues.length);
  }
});
test('returned token casing preserves evidence without breaking the stable Git binding ancestry',()=>{
  const data=fixture();
  for(const entry of [...data.securityBindings,...data.assignments].filter(item=>item.namespaceId===ns))entry.token=entry.token.toUpperCase();
  const index=m.indexSnapshot(data),read=action(index,'aad.alice',app,'GenericRead');
  assert.equal(m.gitPermissions(index,'aad.alice',app).complete,true);
  assert.equal(read.outcome,'Allow');
  assert.ok(read.sources.every(source=>source.token==='REPOV2/DELIVERY'));
});
