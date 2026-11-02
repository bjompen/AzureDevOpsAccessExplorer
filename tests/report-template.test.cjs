'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { gunzipSync } = require('node:zlib');

const root = path.join(__dirname, '..');
const template = fs.readFileSync(path.join(root, 'templates', 'AccessExplorer.html'), 'utf8');
const modelCode = template.match(/<script id="access-model">([\s\S]*?)<\/script>/)[1];
const compressedSnapshot = fs.readFileSync(path.join(root, 'Demo', 'AzureDevOpsAccess.json.gz'));

test('offline builder needs only the template and snapshot, not a separate model source', () => {
  const builder = fs.readFileSync(path.join(root, 'Update-AzureDevOpsAccessExplorerReport.ps1'), 'utf8');
  assert.doesNotMatch(builder, /access-model\.js|__ACCESS_MODEL__|\$model(?:Path|Code)/);
  assert.doesNotMatch(template, /__ACCESS_MODEL__/);
  assert.equal(fs.existsSync(path.join(root, 'functions', 'access-model.js')), false);
  assert.match(builder, /\.Replace\('__SNAPSHOT_BASE64__', \$snapshotBase64\)/);
});

test('builds an offline, syntactically valid four-view report from the normalized demo snapshot', () => {
  const snapshot = JSON.parse(gunzipSync(compressedSnapshot).toString('utf8'));
  const html = template.replace('__SNAPSHOT_BASE64__', compressedSnapshot.toString('base64'));
  const generated=fs.readdirSync(path.join(root,'Demo')).filter(name=>/^AzureDevOpsAccess_.*\.html$/.test(name)).sort().at(-1);
  assert.ok(generated,'demo contains a prebuilt report');
  assert.equal(fs.readFileSync(path.join(root,'Demo',generated),'utf8'),html,'persisted demo exactly matches template and embedded gzip snapshot');

  assert.equal(snapshot.schemaVersion, 3);
  assert.equal(snapshot.metadata.scope, 'organization-project-repository');
  assert.equal(snapshot.resources.filter(item=>item.kind==='repository').length,4);
  assert.equal(snapshot.resources.filter(item=>item.kind==='git-repositories').length,2);
  assert.ok(snapshot.assignments.every(item => snapshot.resources.some(resource => resource.id === item.resourceId)));
  for (const collection of ['principals', 'memberships', 'resources', 'securityNamespaces', 'securityBindings', 'assignments', 'coverage']) {
    assert.ok(Array.isArray(snapshot[collection]), `snapshot.${collection} is an array`);
  }
  assert.match(html, /Per user access/);
  assert.match(html, /Per resource access/);
  assert.match(html, /Per user details/);
  assert.match(html, /Teams and groups/);
  assert.doesNotMatch(html, /__(?:ACCESS_MODEL|SNAPSHOT_BASE64)__/);
  assert.doesNotMatch(html, /<script\b[^>]*\bsrc\s*=|<link\b[^>]*\bhref\s*=/i);
  assert.doesNotMatch(modelCode, /decodeFeedRole|feed-role|resourceIds/);
  assert.doesNotMatch(template, /category-|Feed role|decodeFeedRole/);
  assert.doesNotMatch(template, /available evidence|Allow bits|deny bits|renderEvidence|decodeEvidence|show-unknown/);
  assert.match(template, /AccessExplorerModel\.grantedResources/);
  assert.doesNotMatch(template, /visibleIds|accessibleResources|<datalist/);
  assert.match(template, /AccessExplorerModel\.resourceAccess/);
  assert.match(template, /AccessExplorerModel\.userAssignments/);
  assert.doesNotMatch(gunzipSync(compressedSnapshot).toString('utf8'), /DO_NOT_EXPORT_SECRET/);

  const scriptTags = [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/gi)];
  const executableScripts = scriptTags.filter(([, attributes]) => !/type=["']application\/json["']/i.test(attributes));
  assert.ok(executableScripts.length >= 2);
  assert.equal(scriptTags.filter(([, attributes]) => /id="access-model"/.test(attributes)).length, 1);
  assert.equal(executableScripts[0][2], modelCode);
  for (const [, , source] of executableScripts) {
    assert.doesNotThrow(() => new vm.Script(source), 'embedded JavaScript parses without a browser or network');
  }
});
test('both access views have independent default-checked inheritance controls',()=>{
  assert.match(template,/<input id="user-services" type="checkbox"> Include service accounts/);
  assert.doesNotMatch(template,/<input id="user-services"[^>]*checked/);
  assert.match(template,/\$\('#user-services'\)\.addEventListener\('change',refreshUserOptions\)/);
  assert.match(template,/!user\.descriptor\.startsWith\('svc\.'\)/);
  assert.match(template,/<input id="user-inherited" type="checkbox" checked> Include inherited/);
  assert.match(template,/<input id="resource-inherited" type="checkbox" checked> Include inherited/);
  assert.match(template,/resourceAccess\(model,resource\.id,\$\('#resource-inherited'\)\.checked\)/);
  assert.match(template,/grantedResources\(model,selectedUser,\$\('#user-inherited'\)\.checked\)/);
  assert.match(template,/resourceHighlight\(model,row\.dataset\.resource,\$\('#resource-inherited'\)\.checked\)/);
  assert.match(template,/trees\.resource=createTree[\s\S]*?refreshResourceHighlights\(\);/);
  assert.match(template,/\$\('#resource-inherited'\)\.addEventListener\('change',\(\)=>\{\s*refreshResourceHighlights\(\);/);
});
test('access picker filters by current grant highlights and obsolete coverage UI is absent',()=>{
  assert.match(template,/function refreshUserOptions\(\)/);
  assert.match(template,/grantedResources\(model,user\.descriptor,includeInherited\)\.size/);
  assert.match(template,/\$\('#user-inherited'\)\.addEventListener\('change',\(\)=>\{\s*refreshUserOptions\(\)/);
  assert.doesNotMatch(template,/renderAbout|about-dialog|about-meta|about-coverage|about-identities|chip\.partial|Partial inventory\/membership|Membership coverage is partial/);
});
test('About matches reference text and Help only describes tab purpose and fields',()=>{
  assert.match(template,/textContent='About'/);
  assert.match(template,/This thing was vibecoded\. Please dont look at the source code, and forgive me for burning down the rainforest\.\.\./);
  const help=template.slice(template.indexOf("const help={"),template.indexOf("$$('[data-close]')"));
  assert.doesNotMatch(help,/default|PCA|qualifying|namespace|license tier|coverage|snapshot/i);
  assert.match(help,/help\.fields\.map/);
});
test('organization chips link to encoded organization names with safe new-tab attributes and missing-name fallback',()=>{
  const organization={name:'A B/#?%',id:'org-id'},host={replaceChildren(...nodes){this.nodes=nodes;}};
  const context=vm.createContext({snapshot:{metadata:{organization}},$:()=>host,make:(tag,attributes)=>({tag,...attributes})});
  vm.runInContext(template.slice(template.indexOf('function renderOrganizationChips('),template.indexOf('function selectUser(')),context);
  context.renderOrganizationChips();
  assert.equal(host.nodes.length,2);
  for(const chip of host.nodes){
    assert.equal(chip.tag,'a');
    assert.equal(chip.href,'https://dev.azure.com/A%20B%2F%23%3F%25/');
    assert.equal(chip.target,'_blank');
    assert.equal(chip.rel,'noopener noreferrer');
    assert.equal(chip.title,'Open A B/#?% in Azure DevOps');
  }
  for(const name of [undefined,'','   ']){
    organization.name=name;context.renderOrganizationChips();
    assert.ok(host.nodes.every(chip=>chip.tag==='span'&&!chip.href&&!chip.target));
  }
});
test('group picker labels include type, project scopes or organization and unprefixed display name',()=>{
  const context=vm.createContext({
    model:{resources:new Map([['a',{name:'Alpha'}],['b',{name:'Beta'}]])},
    snapshot:{metadata:{organization:{name:'Organization'}}}
  });
  vm.runInContext(template.slice(template.indexOf('function groupPickerLabel('),template.indexOf('function createTree(')),context);
  assert.equal(context.groupPickerLabel({displayName:'[Alpha]\\Contributors',scopeResourceIds:['a'],isTeam:false}),'[Group] [Alpha] Contributors');
  assert.equal(context.groupPickerLabel({displayName:'Delivery Team',scopeResourceIds:['b','a','b'],isTeam:true}),'[Team] [Alpha, Beta] Delivery Team');
  assert.equal(context.groupPickerLabel({displayName:'Project Collection Administrators'}),'[Group] [Organization] Project Collection Administrators');
  assert.match(template,/label:groupPickerLabel\(group\)/);
});
test('configured access displays license verification separately and organization details include administrator membership note',()=>{
  assert.match(template,/Allowed — license unverified/);
  assert.match(template,/item\.licenseUnverified\?/);
  assert.match(template,/collectionAdministratorPaths\(model,user\.descriptor\)/);
  assert.match(template,/including every project, regardless of project-level permissions/);
  assert.match(template,/path\.length===2\?'Direct membership':'Via group'/);
  assert.match(template,/userCard\.append\(note\)/);
  assert.doesNotMatch(template.slice(template.indexOf('function renderUserResource('),template.indexOf('function assignmentSources(')),/collection-admin-note/);
});
test('membership details have a dedicated card and a same-user navigation link instead of inline groups',()=>{
  assert.doesNotMatch(template,/\['Direct and nested groups'/);
  assert.match(template,/id="memberships-toggle" aria-expanded="false" aria-controls="details-memberships"/);
  assert.match(template,/id="scopes-toggle" aria-expanded="false" aria-controls="details-table"/);
  assert.match(template,/<div id="details-memberships" hidden><label>Filter memberships/);
  assert.match(template,/<div id="details-table" hidden><label>Filter configured assignments/);
  assert.match(template,/<input id="details-services" type="checkbox"> Include service accounts/);
  assert.match(template,/id:'user-memberships-link'/);
  assert.match(template,/detailsUser=user\.descriptor;combos\.details\.select\(detailsUser\);renderUserDetails\(\);\$\('#tab-details'\)\.click\(\)/);
  assert.match(template,/member\.direct\?'Direct':'Nested'/);
  assert.match(template,/selectGroup\(member\.descriptor\);\$\('#tab-groups'\)\.click\(\)/);
});
test('details filters live inside folded panels and all sortable tables share accessible direction controls',()=>{
  assert.match(template,/id="details-memberships" hidden>[\s\S]*?id="memberships-filter"[\s\S]*?id="memberships-results"/);
  assert.match(template,/id="details-table" hidden>[\s\S]*?id="details-filter"[\s\S]*?id="scopes-results"/);
  assert.match(template,/function enableTableSorting/);
  assert.match(template,/header\.setAttribute\('aria-sort'/);
  assert.match(template,/state\.direction==='asc'\?'▲':'▼'/);
  assert.match(template,/'⇅'/);
  assert.match(template,/enableTableSorting\(membershipTable,membershipSort\)/);
  assert.match(template,/enableTableSorting\(tableEl,scopeSort\)/);
  assert.match(template,/enableTableSorting\(table,resourceSort\)/);
  assert.match(template,/\$\('#details-filter'\)\.value='';\$\('#memberships-filter'\)\.value=''/);
});
test('resource service filter defaults off and affects only Access rows while preserving sort',()=>{
  assert.match(template,/<input id="resource-services" type="checkbox"> Include service accounts/);
  assert.doesNotMatch(template,/<input id="resource-services"[^>]*checked/);
  assert.match(template,/access\.filter\(item=>\$\('#resource-services'\)\.checked\|\|!item\.principal\.descriptor\.startsWith\('svc\.'\)\)/);
  assert.match(template,/if\(selectedResourceForList\?\.id!==resource\.id\)resourceSort=/);
  const listener=template.match(/\$\('#resource-services'\)\.addEventListener\('change',\(\)=>\{([\s\S]*?)\}\);/)[1];
  assert.match(listener,/renderResource\(selectedResourceForList\)/);
  assert.doesNotMatch(listener,/refreshResourceHighlights|selectUser|details-services|user-services/);
});
test('per-user resource Access box omits duplicate license fields but keeps outcome explanation',()=>{
  const rendering=template.slice(template.indexOf('function renderUserResource('),template.indexOf('function renderGitPermissions('));
  assert.doesNotMatch(rendering,/\['License|state\.license\.label|licensingSource|accessLevel/);
  assert.match(rendering,/\['Details',state\.reason\]/);
  assert.match(rendering,/Allowed — license unverified/);
  assert.match(template,/\['License',user\.accessLevel\?\.licenseDisplayName\]/);
  assert.match(template,/\['License','license'\]/);
});
test('Git permission display omits uncertainty paragraphs and path detail while retaining effective results and origins',()=>{
  const rendering=template.slice(template.indexOf('function renderGitPermissions('),template.indexOf('function assignmentSources('));
  assert.doesNotMatch(rendering,/ACL-derived effective results|Include inherited filters source evidence|class:'notice'|Granted\/denied through|principalPath\(/);
  assert.match(rendering,/\['Permission','Effective result','Origin'\]/);
  assert.match(rendering,/const origins=/);
  assert.match(rendering,/action\.outcome/);
  assert.match(template,/grantPath/);
  assert.match(template,/\['Access',`\$\{access\.prerequisite\.state\}:/);
  assert.match(template,/title="Effective access depends on inheritance\." aria-label="Effective access depends on inheritance\."/);
  assert.match(template,/user-access-info'\)\.hidden=!AccessExplorerModel\.isGit\(resource\)/);
});
test('resource access display resolves exact claims-identity email aliases without changing ACL identity',()=>{
  assert.match(template,/function resolvePrincipalForDisplay\(principal\)/);
  assert.match(template,/item\.kind==='user'&&\s*\[item\.mailAddress,item\.principalName\]\.some\(value=>value\?\.toLowerCase\(\)===email\)/);
  assert.match(template,/matches\.length===1\?matches\[0\]:principal/);
  assert.match(template,/text:principalLabel\(displayPrincipal\)/);
  assert.match(template,/renderGitPermissions\(content,item\.principal\.descriptor/);
});
test('team and group summaries omit license fields while user license displays remain',()=>{
  const groupRendering=template.slice(template.indexOf('function renderGroup()'),template.indexOf('function openPrincipalNote('));
  assert.doesNotMatch(groupRendering,/\['License',|Not applicable to groups/);
  assert.match(groupRendering,/user license:/);
  assert.match(template,/\['License',user\.accessLevel\?\.licenseDisplayName\]/);
  assert.match(template,/AccessExplorerModel\.userResourceAccess/);
});

test('keeps reference-style header, help bars, combo and persistent complete trees', () => {
  assert.match(template, /class="about-btn"[^>]*title="About"/);
  assert.match(template, /💾 Save report as/);
  assert.match(template, /class="theme-switch"/);
  assert.equal((template.match(/class="help-bar"/g)||[]).length,4);
  assert.match(template, /class="q">\?<\/span>Help/);
  assert.match(template, /function createCombo/);
  assert.match(template, /aria-activedescendant/);
  assert.match(template, /input\.addEventListener\('input',\(\)=>open\(input\.value\)\)/);
  assert.match(template, /function refreshHighlights/);
  assert.match(template, /\.tree li\.closed>\.row\.has-descendant \.desc-notice/);
  assert.match(template, /--hl: #4a3d0f/);
  assert.match(template, /--notice: #a26bff/);
  assert.match(template, /event\.stopPropagation\(\)/);
  assert.doesNotThrow(() => new vm.Script(fs.readFileSync(path.join(__dirname, 'browser-checks.js'), 'utf8')));
});

test('principal notes migrate conservatively and name keys do not conflate identities', () => {
  const users = [
    {id:'old-a',descriptor:'a',kind:'user',displayName:'Alice'},
    {id:'g',descriptor:'g',kind:'group',displayName:'Alice',isTeam:true},
    {id:'old-b',descriptor:'b',kind:'user',displayName:'Same'},
    {id:'old-c',descriptor:'c',kind:'user',displayName:'Same'}
  ];
  const context = vm.createContext({snapshot:{metadata:{organization:{id:'org'}}},model:{principals:new Map(users.map(item=>[item.descriptor,item]))}});
  vm.runInContext(template.slice(template.indexOf('function principalNoteKey('),template.indexOf('function readNotes(')),context);
  const key = user => context.principalNoteKey(user);
  assert.equal(key(users[0]),JSON.stringify(['org','user','Alice']));
  assert.notEqual(key(users[0]),key(users[1]));
  assert.notEqual(key(users[2]),key(users[3]));
  const result = context.normalizeNotes([
    {key:'old|user|old-a',kind:'user',id:'old-a',label:'Previous name',text:'First'},
    {key:'old|user|a',kind:'user',id:'a',label:'Alice',text:'Second'},
    {key:'old|team|g',kind:'team',id:'g',label:'Alice',text:'Team note'},
    {key:'old|resource|r',kind:'resource',id:'r',label:'Repo',text:'Legacy'},
    {key:'old|user|missing',kind:'user',id:'missing',label:'Alice',text:'Unresolved'}
  ]);
  assert.equal(result.size,5);
  assert.equal(result.get(key(users[0])).text,'First');
  assert.equal(result.get(key(users[1])).kind,'group');
  assert.equal([...result.values()].filter(item=>item.legacy).length,3);
  assert.equal(context.normalizeNotes([...result.values()]).size,5);
  assert.deepEqual([...context.normalizeNotes([...result.values()]).keys()],[...result.keys()]);
  const renamedDescriptor={key:'foreign',keyVersion:2,kind:'user',id:'new-id',label:'Alice',text:'By name'};
  assert.equal(context.normalizeNotes([renamedDescriptor]).get(key(users[0])).text,'By name');
  const ambiguous={...renamedDescriptor,label:'Same'};
  assert.equal([...context.normalizeNotes([ambiguous]).values()][0].legacy,true);
  assert.ok([...context.normalizeNotes([{...renamedDescriptor,legacy:true}]).keys()][0].startsWith('legacy:'));
  assert.throws(()=>context.normalizeNotes({}),/array/);
  assert.throws(()=>context.normalizeNotes([{key:'x'}]),/missing/);
  assert.doesNotMatch(template,/noteControls|id="user-resource"|<select id="group-picker"/);
  assert.match(template,/id="note-dialog" popover="auto"/);
  assert.match(template,/refreshPrincipalNotes\(\);/);
  assert.doesNotMatch(template,/>Add note<\/button>/);
});

test('theme interaction retains the reference behavior and only saves normal preference', () => {
  const properties = new Map();
  const dataset = {theme: 'dark'};
  const elements = {
    '#theme-toggle': {checked: false, addEventListener: (_name, handler) => { elements.change = handler; }},
    '#theme-label': {textContent: ''}
  };
  const storage = new Map();
  let chance = 0;
  const context = vm.createContext({
    document: {documentElement: {dataset, style: {
      getPropertyValue: key => properties.get(key) || '',
      setProperty: (key, value) => properties.set(key, value),
      removeProperty: key => properties.delete(key)
    }}},
    $: selector => elements[selector],
    crypto: require('node:crypto').webcrypto,
    Math: {...Math, min: Math.min, random: () => chance},
    localStorage: {setItem: (key, value) => storage.set(key, value), getItem: key => storage.get(key)},
    storageWarning: message => assert.fail(message)
  });
  const source = template.slice(template.indexOf('let themeToggleCount = 0;'), template.indexOf("$$('[data-help]')"));
  vm.runInContext(source, context);
  const change = checked => elements.change({target: {checked}});
  change(true);
  assert.equal(properties.size, 0);
  assert.equal(elements['#theme-label'].textContent, '☀️ light mode');
  change(false);
  assert.equal(properties.size, 0);
  assert.equal(elements['#theme-label'].textContent, '🌙 dark mode');
  change(true);
  assert.equal(properties.size, 21);
  assert.equal(new Set(properties.values()).size, 21);
  assert.equal(dataset.palette, 'bright');
  assert.equal(elements['#theme-label'].textContent, '🤪 SURPRISE MODE!');
  const previous = new Set(properties.values());
  change(false);
  assert.ok([...properties.values()].every(value => !previous.has(value) && /^#[0-9a-f]{6}$/.test(value)));
  chance = .5;
  change(true);
  assert.equal(properties.size, 0);
  assert.equal(dataset.palette, undefined);
  assert.equal(dataset.theme, undefined);
  assert.equal(storage.get('ado-access-theme'), 'light');
  assert.equal(storage.size, 1);
  chance = 0;
  change(false);
  assert.equal(properties.size, 21);
  chance = 1;
  change(false);
  assert.equal(properties.size, 0);
  assert.equal(dataset.theme, 'dark');
  assert.match(template, /body \{ transform: scaleX\(-1\); \}/);
  assert.match(template, /dataset\.palette==='bright'\?-1:1/);
  assert.match(template, /new Blob\(\[REPORT_SOURCE\]/);
});
