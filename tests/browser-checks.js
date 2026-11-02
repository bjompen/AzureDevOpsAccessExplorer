// Run runReportBrowserChecks() in the generated synthetic report's browser context.
async function runReportBrowserChecks() {
  const passed = [];
  const assert = (condition, name) => {
    if (!condition) throw new Error(name);
    passed.push(name);
  };
  const query = selector => document.querySelector(selector);
  assert(document.querySelectorAll('script#access-model').length === 1 &&
    query('#access-model').textContent.includes('function licenseAccess('), 'report contains one dedicated inline access model');
  assert(!document.querySelector('script[src]') && typeof AccessExplorerModel.indexSnapshot === 'function',
    'inline access model runs without external JavaScript');
  const rows = () => [...document.querySelectorAll('#user-tree .row')];
  const ids = () => rows().map(row => row.dataset.resource).join('|');
  const row = id => rows().find(item => item.dataset.resource === id);
  const key = (target, value) => target.dispatchEvent(new KeyboardEvent('keydown', {key: value, bubbles: true, cancelable: true}));
  const focus = target => {
    target.focus();
    if (!document.hasFocus()) target.dispatchEvent(new FocusEvent('focus'));
  };
  const input = query('#user-picker');
  const type = value => {
    focus(input);
    input.value = value;
    input.dispatchEvent(new Event('input', {bubbles: true}));
  };
  const choose = value => { type(value); key(input, 'ArrowDown'); key(input, 'Enter'); };
  const treeIds = ids();
  const originalRows = rows();
  assert(rows().length === 17, 'complete tree includes organization, projects, services and four repositories');
  choose('alice');
  assert(query('#user-card').textContent.includes('Alice'), 'keyboard selection updates user automatically');
  assert(ids() === treeIds && rows().every((item, index) => item === originalRows[index]), 'user selection retains every original tree row');
  assert(row('project:delivery:repos').classList.contains('hit'), 'Basic private Repos is highlighted');
  row('project:delivery:pipelines').click();
  assert(!query('#user-access').textContent.includes('Basic')&&query('#user-card').textContent.includes('Basic'), 'license name appears in user card only, not resource Access box');
  assert(![...query('#user-access').querySelectorAll('dt')].some(item=>item.textContent.startsWith('License')), 'Access box omits license name/source/assignment fields');
  choose('bob');
  assert(query('#user-card').textContent.includes('Bob'), 'new user refreshes identity');
  assert(ids() === treeIds, 'Stakeholder sees complete tree');
  assert(!row('project:delivery:repos').classList.contains('hit'), 'private Stakeholder Repos stale highlight removed');
  assert(row('project:delivery:boards').classList.contains('hit'), 'Limited Boards highlighted');
  assert(!row('project:delivery:test-plans').classList.contains('hit'), 'denied Test Plans not highlighted');
  assert(row('project:research:repos').classList.contains('hit'), 'public Stakeholder Repos highlighted');
  assert(query('#user-access').textContent.includes('Limited'), 'retained selection updates limited access details');
  query('[data-collapse="user"]').click();
  assert(getComputedStyle(row('project:delivery').querySelector('.desc-notice')).display !== 'none', 'collapsed project displays accessible-descendant notice');
  assert(getComputedStyle(row('organization:Contoso-Demo').querySelector('.desc-notice')).display !== 'none', 'collapsed organization displays accessible-descendant notice');
  choose('carol');
  assert(ids() === treeIds, 'premium user sees same complete tree');
  assert(row('project:delivery:test-plans').classList.contains('hit'), 'premium Test Plans highlighted');
  assert(row('project:delivery').parentElement.classList.contains('closed'), 'changing user preserves collapsed state');
  query('#user-combo .clear').click();
  assert(!rows().some(item => item.classList.contains('hit') || item.classList.contains('dim')), 'clearing removes all stale access highlights and dimming');
  assert(ids() === treeIds, 'clearing keeps every resource');
  assert(getComputedStyle(row('project:delivery').querySelector('.desc-notice')).display === 'none', 'clearing removes descendant notice');
  focus(input);
  assert(query('#user-combo .combo').classList.contains('open'), 'focus opens full dropdown');
  assert(query('#user-combo .list').children.length === 3, 'dropdown includes all demo users');
  key(input, 'ArrowDown'); key(input, 'ArrowDown');
  assert(query('#user-combo .opt.active').textContent.includes('Bob'), 'arrows navigate full dropdown');
  key(input, 'ArrowUp'); key(input, 'Enter');
  assert(input.value.includes('Alice') && !query('#user-combo .combo.open'), 'Enter selects and closes dropdown');
  type('nobody');
  assert(query('#user-combo .more').textContent === 'No matches', 'empty search feedback');
  key(input, 'Escape');
  assert(input.value.includes('Alice') && document.activeElement !== input, 'Escape restores selection and blurs');
  type('BOB@');
  assert(query('#user-combo .opt').textContent.includes('Bob'), 'case-insensitive principal-name filtering');
  query('#user-combo .opt').dispatchEvent(new MouseEvent('mousedown', {bubbles: true, cancelable: true}));
  assert(query('#user-card').textContent.includes('Bob'), 'mouse selection updates access automatically');
  focus(input);
  const tabBefore = query('nav [aria-selected="true"]');
  key(input, 'ArrowRight');
  assert(query('nav [aria-selected="true"]') === tabBefore, 'form arrows do not switch tabs');
  input.blur();
  const search = query('#user-search');
  search.value = 'repos'; search.dispatchEvent(new Event('input', {bubbles: true}));
  assert(document.querySelectorAll('#user-tree .row.search').length === 2, 'four-character search outlines matching names');
  assert(!row('project:delivery').parentElement.classList.contains('closed'), 'search expands matching ancestry');
  search.value = 'rep'; search.dispatchEvent(new Event('input', {bubbles: true}));
  assert(!query('#user-tree .row.search'), 'short search clears stale outlines');
  query('[data-expand="user"]').click();
  const root = row('organization:Contoso-Demo'), project = row('project:delivery'), leaf = row('project:delivery:boards');
  root.focus(); key(root, 'ArrowRight');
  assert(document.activeElement === project, 'Right enters expanded root');
  key(project, 'ArrowRight');
  assert(document.activeElement === leaf, 'Right enters expanded project');
  key(leaf, 'ArrowRight');
  assert(document.activeElement === leaf, 'Right on leaf retains focus');
  key(leaf, 'ArrowLeft');
  assert(document.activeElement === project, 'Left on leaf focuses parent');
  key(project, 'ArrowLeft');
  assert(project.parentElement.classList.contains('closed') && project.getAttribute('aria-expanded') === 'false', 'Left collapses with accessible state');
  key(project, 'ArrowDown');
  assert(document.activeElement === row('project:research'), 'Down skips collapsed descendants');
  key(document.activeElement, 'ArrowUp');
  assert(document.activeElement === project, 'Up returns to previous visible sibling');
  key(project, 'ArrowRight');
  assert(!project.parentElement.classList.contains('closed') && document.activeElement === project, 'Right expands without moving focus');
  key(project, 'End');
  assert(document.activeElement === row('project:research:artifacts'), 'End focuses last visible row');
  key(document.activeElement, 'Home');
  assert(document.activeElement === root, 'Home focuses first visible row');
  key(root, 'Enter');
  assert(root.classList.contains('selected'), 'Enter selects focused resource');
  assert(query('#tab-user').getAttribute('aria-selected') === 'true', 'tree arrows never switch tabs');
  query('[data-help="user"]').click();
  assert(query('#help-dialog').open && query('#help-body').textContent.includes('See where a selected user has access'), 'Help opens concise tab guidance');
  query('[data-close="help-dialog"]').click();
  query('#about-open').click();
  assert(query('#help-dialog').open && query('#help-title').textContent==='About' &&
    query('#help-body').children.length===1 && query('#help-body p').textContent==='This thing was vibecoded. Please dont look at the source code, and forgive me for burning down the rainforest...', 'information button matches reference About exactly');
  query('[data-close="help-dialog"]').click();
  assert(query('header').lastElementChild.classList.contains('theme-switch'), 'reference header ends with theme switch');
  assert(query('#save-report').textContent.includes('💾'), 'save button has reference icon');
  assert(document.querySelectorAll('.help-bar .q').length === 4, 'all tabs have question-icon Help bar');
  assert(query('#notes-open').textContent.includes('(0)'), 'notes button shows count');
  query('#tab-details').click();
  const details = query('#details-user');
  focus(details); details.value = 'alice'; details.dispatchEvent(new Event('input'));
  key(details, 'Enter');
  assert(query('#details-card').textContent.includes('Alice'), 'details selector automatically updates');
  assert(!query('#details-table').textContent.includes('Test Plans'), 'details omit derived service assignments');
  query('#tab-groups').click();
  focus(query('#group-picker'));
  assert(query('#group-combo .list').textContent.includes('[Team]'), 'teams retain group label');
  query('#group-picker').blur();
  query('#tab-resource').click();
  document.querySelector('#resource-tree [data-resource="project:delivery:test-plans"]').click();
  assert(query('#resource-access').textContent.includes('Alice') && !query('#resource-access').textContent.includes('Bob'), 'resource access evaluates each user license');
  query('#tab-user').click();
  choose('bob');
  query('[data-expand="user"]').click();
  const theme = query('#theme-toggle'), originalRandom = Math.random;
  const toggle = checked => { theme.checked = checked; theme.dispatchEvent(new Event('change')); };
  try {
    Math.random = () => 0;
    toggle(true);
    assert(query('#theme-label').textContent === '☀️ light mode' && getComputedStyle(document.body).transform === 'none', 'first theme change is normal light mode');
    assert(getComputedStyle(document.documentElement).getPropertyValue('--hl').trim() === '#fff4ce', 'light highlight palette matches reference');
    toggle(false);
    assert(query('#theme-label').textContent === '🌙 dark mode' && getComputedStyle(document.body).transform === 'none', 'second theme change is normal dark mode');
    assert(getComputedStyle(document.documentElement).getPropertyValue('--hl').trim() === '#4a3d0f', 'dark highlight palette matches reference');
    toggle(true);
    assert(getComputedStyle(document.body).transform === 'matrix(-1, 0, 0, 1, 0, 0)', 'alternate theme mirrors body');
    assert(getComputedStyle(document.documentElement).colorScheme === 'light', 'alternate theme uses light native controls');
    assert(query('#theme-label').textContent === '🤪 SURPRISE MODE!', 'alternate theme label matches reference');
    const colours = [...document.documentElement.style].filter(name => name.startsWith('--'));
    assert(colours.length === 21, 'alternate theme changes exactly twenty-one colours');
    const values = colours.map(name => document.documentElement.style.getPropertyValue(name));
    assert(new Set(values).size === 21 && values.every(value => /^#[0-9a-f]{6}$/.test(value)), 'alternate palette contains unique valid colours');
    const divider = query('#pane-user .divider'), details = query('#pane-user .details');
    const width = details.getBoundingClientRect().width;
    key(divider, 'ArrowLeft');
    assert(details.getBoundingClientRect().width < width, 'divider keyboard movement reverses in mirrored mode');
    const drag = () => {
      const capture = divider.setPointerCapture;
      divider.setPointerCapture = () => {};
      try {
        divider.dispatchEvent(new PointerEvent('pointerdown', {pointerId: 17, clientX: 700}));
        divider.dispatchEvent(new PointerEvent('pointermove', {pointerId: 17, clientX: 730}));
        divider.dispatchEvent(new PointerEvent('pointerup', {pointerId: 17, clientX: 730}));
      } finally {
        divider.setPointerCapture = capture;
      }
    };
    const mirroredWidth = details.getBoundingClientRect().width;
    drag();
    assert(details.getBoundingClientRect().width > mirroredWidth && !document.body.classList.contains('resizing'), 'mirrored pointer drag reverses movement and releases resize state');
    let capturedBlob;
    const originalCreate = URL.createObjectURL, originalClick = HTMLAnchorElement.prototype.click;
    try {
      URL.createObjectURL = blob => { capturedBlob = blob; return originalCreate.call(URL, blob); };
      HTMLAnchorElement.prototype.click = () => {};
      query('#save-report').click();
    } finally {
      URL.createObjectURL = originalCreate; HTMLAnchorElement.prototype.click = originalClick;
    }
    const saved = await capturedBlob.text();
    assert(saved.includes(query('#embedded-data').textContent.trim()), 'saved report retains embedded snapshot');
    assert(!/<script\b[^>]*src=/.test(saved), 'saved report stays self-contained');
    const savedRoot = new DOMParser().parseFromString(saved, 'text/html').documentElement;
    assert(!savedRoot.hasAttribute('data-palette') && colours.every(name => !savedRoot.style.getPropertyValue(name)), 'saved source excludes transient palette and orientation');
    toggle(false);
    assert(colours.every(name => !values.includes(document.documentElement.style.getPropertyValue(name))), 'later alternate palette avoids previous colours');
    Math.random = () => .5;
    toggle(true);
    assert(!document.documentElement.dataset.palette && colours.every(name => !document.documentElement.style.getPropertyValue(name)), 'non-active later toggle clears palette overrides');
    assert(getComputedStyle(document.body).transform === 'none', 'normal mode restores orientation');
    Math.random = () => 0;
    toggle(false);
    assert(document.documentElement.dataset.palette === 'bright', 'every subsequent toggle can activate alternate mode');
    Math.random = () => 1;
    toggle(false);
    assert(!document.documentElement.dataset.palette && getComputedStyle(document.body).transform === 'none', 'later non-active toggle restores dark mode');
    assert(localStorage.getItem('ado-access-theme') === 'dark', 'only normal theme preference is saved');
    const normalWidth = details.getBoundingClientRect().width;
    key(divider, 'ArrowLeft');
    assert(details.getBoundingClientRect().width > normalWidth, 'normal divider keyboard movement restored');
    const pointerWidth = details.getBoundingClientRect().width;
    drag();
    assert(details.getBoundingClientRect().width < pointerWidth && !document.body.classList.contains('resizing'), 'normal pointer drag restores movement and releases resize state');
  } finally {
    Math.random = originalRandom;
  }
  const host = document.createElement('div');
  document.body.append(host);
  let comboValue = 'not-selected';
  const combo = createCombo(host, 'check-combo', 'Fixture selector', item => { comboValue = item?.key || null; });
  combo.setItems(Array.from({length: 205}, (_, index) => ({key: `id-${index}`, label: `Person ${index}`, sub: `person${index}@test.invalid`})));
  const fixtureInput = host.querySelector('input');
  focus(fixtureInput);
  assert(host.querySelectorAll('.opt').length === 200 && host.querySelector('.more').textContent.includes('5 more'), 'full dropdown caps rendering with remainder count');
  fixtureInput.value = 'id-204'; fixtureInput.dispatchEvent(new Event('input'));
  key(fixtureInput, 'Enter');
  assert(comboValue === 'id-204', 'dropdown supports ID filtering beyond first two hundred');
  focus(fixtureInput);
  fixtureInput.value = 'unfinished'; fixtureInput.dispatchEvent(new Event('input'));
  fixtureInput.blur(); fixtureInput.dispatchEvent(new FocusEvent('blur'));
  assert(fixtureInput.value === 'Person 204' && !host.querySelector('.combo.open'), 'outside blur restores selected label');
  combo.setItems([]);
  focus(fixtureInput);
  assert(host.querySelector('.more').textContent === 'No users loaded', 'empty inventory has explicit dropdown feedback');
  host.remove();
  const principalChecks=await runPrincipalNoteBrowserChecks();
  passed.push(...principalChecks.checks);
  const inheritanceChecks=await runInheritanceBrowserChecks();
  passed.push(...inheritanceChecks.checks);
  const resourceChecks=runResourceHighlightBrowserChecks();
  passed.push(...resourceChecks.checks);
  const identityChecks=runIdentityBrowserChecks();
  passed.push(...identityChecks.checks);
  passed.push(...runUnverifiedLicenseBrowserChecks());
  passed.push(...runServiceAccountBrowserChecks());
  passed.push(...runMembershipDetailsBrowserChecks());
  passed.push(...runDetailsControlsBrowserChecks());
  passed.push(...runDetailsFilteringSortingBrowserChecks());
  passed.push(...runResourceServiceAccountBrowserChecks());
  passed.push(...runHelpAndGroupLabelsBrowserChecks());
  passed.push(...runOrganizationChipsBrowserChecks());
  passed.push(...await runGitBrowserChecks());
  return {passed: passed.length, checks: passed};
}

async function runGitBrowserChecks(){
  const checks=[],assert=(value,label)=>{if(!value)throw new Error(label);checks.push(label);};
  const q=s=>document.querySelector(s),original=model,oldUser=selectedUser,oldDetails=detailsUser,oldGroup=selectedGroup,oldResource=selectedResource,oldList=selectedResourceForList;
  const repos='project:delivery:repos',app=`${repos}:app`,ns='2e9eb7ed-3c0a-47d4-87c1-0ffdd275fd87';
  const inherited=q('#user-inherited'),resourceInherited=q('#resource-inherited'),services=q('#resource-services');
  const actionRow=(host,name)=>[...host.querySelectorAll('tbody tr')].find(row=>row.cells[0]?.textContent===name);
  const change=(node,value)=>{node.checked=value;node.dispatchEvent(new Event('change'));};
  try{
    change(inherited,true);change(resourceInherited,true);q('#tab-user').click();selectUser('aad.alice');
    const tree=q(`#user-tree [data-resource="${repos}"]`);
    assert(tree.parentElement.querySelectorAll(':scope > ul > li').length===4,'Git repositories appear immediately below Repos');
    q(`#user-tree [data-resource="${app}"]`).click();
    const host=q('#user-access');
    assert(host.querySelectorAll('tbody tr').length===model.namespaces.get(ns).actions.length,'user Git table contains every returned action');
    assert(actionRow(host,'Read').cells[1].textContent==='Allow'&&actionRow(host,'View Advanced Security alerts').cells[1].textContent==='Not set','Git table shows Allow and Not set separately');
    assert(actionRow(host,'Read').cells[2].textContent==='Inherited scope','Git permission table retains concise origin information');
    assert(host.querySelectorAll('thead th').length===3&&!host.textContent.includes('Granted/denied through')&&!host.textContent.includes('Delivery Team'),'Git table omits path detail column while model retains source paths');
    assert(host.querySelectorAll('.notice').length===0,'Git permission details hide verbose unverified notice paragraphs');
    assert(host.textContent.includes('Access')&&host.textContent.includes('License restriction')&&!host.textContent.includes('Project prerequisite'),'Git prerequisites use the concise Access label');
    const info=q('#user-access-info');
    assert(!info.hidden&&info.title==='Effective access depends on inheritance.'&&info.getAttribute('aria-label')===info.title,'repository Access title has the inheritance information icon');
    q('#user-search').value='Application';q('#user-search').dispatchEvent(new Event('input'));
    assert(q(`#user-tree [data-resource="${app}"]`).classList.contains('search'),'repository names participate in tree search');
    q('#user-search').value='';q('#user-search').dispatchEvent(new Event('input'));
    q(`#user-tree [data-resource="project:delivery:pipelines"]`).click();
    assert(q('#user-access-info').hidden,'information icon is absent for non-repository scopes');
    q(`#user-tree [data-resource="${app}"]`).click();
    change(inherited,false);
    assert(actionRow(host,'Read').cells[1].textContent==='Allow'&&actionRow(host,'Read').cells[2].textContent==='—','direct-only filter never changes effective Git Read and filters origin evidence');
    assert(!q(`#user-tree [data-resource="${app}"]`).classList.contains('hit'),'direct-only user highlight excludes ancestor-only Read evidence');
    change(inherited,true);
    q(`#user-tree [data-resource="${repos}:restricted"]`).click();
    assert(actionRow(host,'Read').cells[1].textContent==='Deny'&&actionRow(host,'View Advanced Security alerts').cells[1].textContent==='Allow','deny Read does not erase non-read Allow');
    q(`#user-tree [data-resource="${repos}:archived"]`).click();
    assert(actionRow(host,'Read').cells[1].textContent==='Allow'&&host.textContent.includes('Disabled'),'disabled repository keeps ACL Allow visible');
    q('#tab-resource').click();renderResource(model.resources.get(`${repos}:restricted`));
    const principal=q('#resource-access [data-principal="aad.alice"]');
    assert(principal&&principal.closest('tr').textContent.includes('ACL Read: Deny'),'resource list includes Git denied principal');
    const detail=principal.closest('tr').querySelector('details');detail.open=true;await new Promise(resolve=>setTimeout(resolve,10));
    assert(actionRow(detail,'Read').cells[1].textContent==='Deny','per-principal inline permission expansion uses shared evaluator');
    const outer=q('#resource-access > table');
    assert(outer.querySelectorAll(':scope > thead th').length===5,'nested permission table does not corrupt summary header');
    outer.querySelector('th button').click();
    assert(outer.querySelector('th').getAttribute('aria-sort')==='ascending','resource summary sorting works with expanded Git breakdown');
    const data=structuredClone(model.snapshot),binding=data.securityBindings.find(b=>b.resourceId===app&&b.namespaceId===ns),svc='svc.git-browser';
    data.principals.push({kind:'user',descriptor:svc,displayName:'Git service user',accessLevel:structuredClone(data.principals.find(p=>p.descriptor==='aad.alice').accessLevel)});
    data.assignments.push({kind:'project-entitlement',resourceId:'project:delivery',principalDescriptor:svc});
    data.assignments.push({kind:'acl',resourceId:app,bindingId:binding.id,namespaceId:ns,token:binding.token,principalDescriptor:svc,allow:2,deny:0});
    model=AccessExplorerModel.indexSnapshot(data);change(services,false);renderResource(model.resources.get(app));
    assert(!q('#resource-access [data-principal="svc.git-browser"]'),'Git resource list respects service-account exclusion');
    change(services,true);
    assert(q('#resource-access [data-principal="svc.git-browser"]'),'Git resource list includes service account when enabled');
    const claimDescriptor='Microsoft.IdentityModel.Claims.ClaimsIdentity;tenant\\alice@example.test';
    const alicePrincipal=data.principals.find(p=>p.descriptor==='aad.alice');
    alicePrincipal.mailAddress='alice@example.test';alicePrincipal.principalName='alice@example.test';
    data.assignments.push({kind:'acl',resourceId:app,bindingId:binding.id,namespaceId:ns,token:binding.token,
      principalDescriptor:claimDescriptor,allow:2,deny:0});
    model=AccessExplorerModel.indexSnapshot(data);renderResource(model.resources.get(app));
    const aliceButtons=[...q('#resource-access').querySelectorAll('button[data-principal="aad.alice"]')];
    assert(aliceButtons.length===2&&aliceButtons.every(button=>button.textContent==='Alice Adams')&&
      !q('#resource-access').textContent.includes(claimDescriptor),'repository access resolves an exact claims email to the user display name');
    const claimButton=aliceButtons.at(-1);
    claimButton.click();
    assert(selectedUser==='aad.alice'&&q('#tab-user').getAttribute('aria-selected')==='true','resolved repository principal links to the matching user');
    const parent=data.securityBindings.find(b=>b.resourceId===repos&&b.namespaceId===ns);
    for(const [scope,identity,allow,deny] of [[parent,'vssgp.contributors',0,8],[binding,'aad.alice',8,0],[parent,'aad.alice',0,16],[binding,'aad.alice',16,0]]){
      data.assignments.push({kind:'acl',resourceId:scope.resourceId,bindingId:scope.id,namespaceId:ns,token:scope.token,principalDescriptor:identity,allow,deny});
    }
    model=AccessExplorerModel.indexSnapshot(data);renderUserResource(model.resources.get(app));
    assert(actionRow(host,'Force push').cells[1].textContent==='Deny','browser keeps another group Deny over child direct Allow');
    assert(actionRow(host,'Create branch').cells[1].textContent==='Allow','browser applies same-identity child override per bit');
    change(inherited,false);
    assert(actionRow(host,'Force push').cells[1].textContent==='Deny','hiding inherited Deny evidence does not remove its effective result');
    change(inherited,true);
    const alice=data.principals.find(p=>p.descriptor==='aad.alice'),license=alice.accessLevel;
    alice.accessLevel=null;model=AccessExplorerModel.indexSnapshot(data);selectUser('aad.alice');q(`#user-tree [data-resource="${app}"]`).click();
    assert(q(`#user-tree [data-resource="${app}"]`).classList.contains('hit'),'unverified license preserves configured Git Read highlight');
    renderResource(model.resources.get(app));
    assert(q('#resource-access [data-principal="aad.alice"]').closest('tr').textContent.includes('license unverified'),'Git resource summary visibly identifies unverified user license');
    alice.accessLevel={...license,accountLicenseType:'stakeholder'};model=AccessExplorerModel.indexSnapshot(data);selectUser('aad.alice');
    assert(!q(`#user-tree [data-resource="${app}"]`).classList.contains('hit')&&actionRow(host,'Read').cells[1].textContent==='Allow','explicit license denial removes highlight without hiding Git ACL Allow');
    alice.accessLevel=license;model=AccessExplorerModel.indexSnapshot(data);
    detailsUser='aad.alice';renderUserDetails();q('#tab-details').click();q('#scopes-toggle').click();
    q('#details-filter').value='Application';q('#details-filter').dispatchEvent(new Event('input'));
    assert(q('#scopes-results tbody').rows.length>0&&q('#scopes-results').textContent.includes('Contribute'),'details include filterable repository assignments');
    selectGroup('vssgp.contributors');q('#tab-groups').click();
    assert(q('#group-card').textContent.includes('Git configured permissions')&&q('#group-card').textContent.includes('Read'),'group card links Git permission scopes');
    const legacy=structuredClone(original.snapshot);legacy.schemaVersion=2;legacy.metadata.scope='organization-project';
    legacy.resources=legacy.resources.filter(r=>['organization','project'].includes(r.kind));
    legacy.securityNamespaces=legacy.securityNamespaces.filter(n=>n.id!==ns);
    legacy.securityBindings=legacy.securityBindings.filter(b=>b.namespaceId!==ns);
    legacy.assignments=legacy.assignments.filter(a=>a.namespaceId!==ns);
    model=AccessExplorerModel.indexSnapshot(legacy);selectUser('aad.alice');renderUserResource(model.resources.get(repos));
    assert(q('#user-access').textContent.includes('Git permissions were not collected')&&!q('#user-access table'),'legacy user Git scope asks for new export without fabricated permissions');
    renderResource(model.resources.get(repos));
    assert(q('#resource-access').textContent.includes('Re-export')&&!q('#resource-access table'),'legacy resource Git scope asks for new export');
    assert([...model.resources.values()].every(r=>r.kind!=='repository'),'legacy snapshot does not invent repositories');
    return checks;
  }finally{
    model=original;change(inherited,true);change(resourceInherited,true);change(services,false);
    detailsUser=oldDetails;renderUserDetails();selectGroup(oldGroup);selectedResource=oldResource;selectUser(oldUser);
    if(oldList)renderResource(oldList);q('#note-dialog').hidePopover();q('#tab-user').click();
  }
}

function runOrganizationChipsBrowserChecks(){
  const checks=[],assert=(value,label)=>{if(!value)throw new Error(label);checks.push(label);};
  const organization=snapshot.metadata.organization,originalName=organization.name;
  const chips=()=>[...document.querySelectorAll('#report-chips .chip')];
  try{
    assert(chips().length===2&&chips().every(chip=>chip.tagName==='A'&&chip.getAttribute('href')===`https://dev.azure.com/${encodeURIComponent(originalName)}/`),'both organization chips link to exported organization');
    organization.name='A B/#?%';renderOrganizationChips();
    for(const chip of chips()){
      assert(chip.getAttribute('href')==='https://dev.azure.com/A%20B%2F%23%3F%25/','organization chip URL encodes organization as one path segment');
      assert(chip.target==='_blank'&&chip.rel==='noopener noreferrer'&&chip.title==='Open A B/#?% in Azure DevOps','organization chip safely opens titled new tab');
      chip.focus();assert(document.activeElement===chip&&chip.tabIndex===0,'organization chip keyboard-focusable');
    }
    assert(chips()[0].textContent==='Organization: A B/#?%'&&chips()[1].textContent===`Organization ID: ${organization.id}`,'linked chips retain name and ID text');
    for(const name of [undefined,'','   ']){
      organization.name=name;renderOrganizationChips();
      assert(chips().length===2&&chips().every(chip=>chip.tagName==='SPAN'&&!chip.hasAttribute('href')&&!chip.hasAttribute('target')),'missing organization name renders plain chips '+String(name));
    }
    return checks;
  }finally{organization.name=originalName;renderOrganizationChips();}
}

function runHelpAndGroupLabelsBrowserChecks(){
  const checks=[],assert=(value,label)=>{if(!value)throw new Error(label);checks.push(label);};
  const q=s=>document.querySelector(s),original=model,previous=selectedGroup;
  const groups=()=>[...model.principals.values()].filter(p=>p.kind==='group');
  const refresh=()=>combos.groups.setItems(groups().map(group=>({key:group.descriptor,label:groupPickerLabel(group),sub:group.descriptor})));
  try{
    assert(!q('#about-dialog')&&!q('#report-chips button')&&!q('#about-coverage'),'coverage banner and popup removed');
    for(const [tab,count] of [['user',4],['resource',3],['details',4],['groups',2]]){
      q(`[data-help="${tab}"]`).click();
      const body=q('#help-body');
      assert(body.children.length===2&&body.firstElementChild.tagName==='P'&&body.querySelectorAll('ul li').length===count,'help has purpose and short field bullets '+tab);
      assert(!/default|qualifying|namespace|coverage|snapshot|license tier/i.test(body.textContent),'help omits defaults and implementation details '+tab);
      q('[data-close="help-dialog"]').click();
    }
    q('#tab-groups').click();
    const picker=q('#group-picker');picker.focus();picker.dispatchEvent(new FocusEvent('focus'));
    const labels=[...q('#group-combo .list').querySelectorAll('.opt > span')].map(node=>node.textContent);
    assert(labels.every(label=>/^\[(Group|Team)\] \[[^\]]+\] .+/.test(label)),'all group options show type and project or organization');
    assert(labels.includes('[Group] [Delivery] Contributors')&&labels.includes('[Team] [Delivery] Delivery Team'),'project group and team labels include project');
    const data=structuredClone(model.snapshot);
    data.principals.push({kind:'group',descriptor:'test.multi',displayName:'[Delivery]\\Scoped group',scopeResourceIds:['project:research','project:delivery']});
    data.principals.push({kind:'group',descriptor:'test.org',displayName:'Organization group',scopeResourceIds:[]});
    model=AccessExplorerModel.indexSnapshot(data);refresh();
    picker.value='Delivery, Research';picker.dispatchEvent(new Event('input'));
    const option=q('#group-combo .opt');
    assert(option?.textContent.includes('[Group] [Delivery, Research] Scoped group'),'multi-project label searchable and strips scope prefix');
    picker.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
    assert(selectedGroup==='test.multi'&&picker.value==='[Group] [Delivery, Research] Scoped group','scoped label selection keeps exact descriptor navigation');
    picker.focus();picker.dispatchEvent(new FocusEvent('focus'));picker.value='[Contoso-Demo]';picker.dispatchEvent(new Event('input'));
    assert(q('#group-combo .list').textContent.includes('[Group] [Contoso-Demo] Organization group'),'organization label searchable');
    return checks;
  }finally{
    model=original;refresh();selectGroup(previous);q('#note-dialog').hidePopover();q('#tab-user').click();
  }
}

function runResourceServiceAccountBrowserChecks(){
  const checks=[],assert=(value,label)=>{if(!value)throw new Error(label);checks.push(label);};
  const q=s=>document.querySelector(s),original=model,previous=selectedResourceForList,previousSort={...resourceSort};
  const toggle=q('#resource-services'),service='svc.resource-test',serviceGroup='svc.resource-group';
  const treeState=()=>[...q('#resource-tree').querySelectorAll('.row')].map(row=>`${row.dataset.resource}:${row.className}:${row.querySelector('.desc-notice')?.textContent}`).join('|');
  const change=value=>{toggle.checked=value;toggle.dispatchEvent(new Event('change'));};
  try{
    assert(!toggle.checked,'resource service checkbox defaults unchecked');
    assert(toggle.closest('.controls')===q('#resource-inherited').closest('.controls'),'resource service checkbox next to inheritance');
    q('#tab-resource').click();selectedResourceForList=null;
    toggle.focus();change(true);change(false);
    assert(document.activeElement===toggle,'resource service toggle works without a selected resource');
    const data=structuredClone(model.snapshot);
    data.principals.push({kind:'user',descriptor:service,displayName:'Resource service test',accessLevel:structuredClone(data.principals.find(p=>p.descriptor==='aad.alice').accessLevel)});
    data.principals.push({kind:'group',descriptor:serviceGroup,displayName:'Resource service group'});
    data.assignments.push({kind:'project-entitlement',resourceId:'project:delivery',principalDescriptor:service});
    const projectAcl=data.assignments.find(item=>item.kind==='acl'&&item.resourceId==='project:delivery'&&item.allow);
    data.assignments.push({...projectAcl,principalDescriptor:serviceGroup});
    model=AccessExplorerModel.indexSnapshot(data);q('#tab-resource').click();
    renderResource(model.resources.get('project:delivery'));refreshResourceHighlights();
    const normalRows=()=>[...q('#resource-access').querySelectorAll('tbody tr')].filter(row=>!row.querySelector('[data-principal]')?.dataset.principal.startsWith('svc.')).map(row=>row.textContent).sort().join('|');
    const normal=normalRows(),tree=treeState(),selected=selectedResourceForList,otherModes=[q('#user-services').checked,q('#details-services').checked,q('#resource-inherited').checked].join('|');
    assert(!q('#resource-access').querySelector('[data-principal^="svc."]')&&q('#resource-access').textContent.includes('Alice')&&q('#resource-access').textContent.includes('Contributors'),'resource default hides only svc principals, retaining normal users and groups');
    q('#resource-access th button').click();q('#resource-access th button').click();
    const focused=q('#resource-services');focused.focus();
    openPrincipalNote(model.principals.get('aad.alice'));q('#note-text').value='Resource service filter draft';
    change(true);
    assert(q('#resource-access').querySelector(`[data-principal="${service}"]`)&&q('#resource-access').querySelector(`[data-principal="${serviceGroup}"]`),'resource checkbox includes svc user and svc group');
    assert(q('#resource-access th').getAttribute('aria-sort')==='descending'&&q('#resource-access th').textContent.includes('▼'),'resource toggle retains descending sort');
    assert(normalRows()===normal,'resource toggle preserves normal user and group rows');
    assert(selectedResourceForList===selected&&document.activeElement===focused,'resource toggle retains selection and focus');
    assert(treeState()===tree&&[q('#user-services').checked,q('#details-services').checked,q('#resource-inherited').checked].join('|')===otherModes,'resource toggle leaves tree and other checkbox states unchanged');
    assert(q('#note-text').value==='Resource service filter draft'&&q('#note-dialog').matches(':popover-open'),'resource service toggle preserves principal note draft');
    change(false);change(true);
    assert(q('#resource-access th').getAttribute('aria-sort')==='descending','repeated resource toggles retain sort state');
    data.assignments=data.assignments.filter(item=>item.resourceId!=='project:delivery'||item.principalDescriptor===service);
    data.securityBindings=data.securityBindings.filter(item=>item.resourceId!=='organization:Contoso-Demo'||item.namespaceId!==projectAcl.namespaceId);
    model=AccessExplorerModel.indexSnapshot(data);refreshResourceHighlights();
    change(false);
    assert(!q('#resource-access table')&&q('#resource-access').textContent.includes('Only service-account access returned'),'service-only scope has filter-specific empty state');
    const serviceOnlyTree=treeState();
    assert(q('#resource-tree [data-resource="project:delivery"]').classList.contains('hit'),'service-only scope keeps grant tree highlight');
    change(true);
    assert(q('#resource-access').querySelector(`[data-principal="${service}"]`)&&treeState()===serviceOnlyTree,'service-only list restores without changing tree markers');
    q('[data-help="resource"]').click();
    assert(q('#help-body').textContent.includes('Include service accounts: show service identities in the Access list.'),'resource help explains service-account filter');
    q('[data-close="help-dialog"]').click();
    return checks;
  }finally{
    model=original;toggle.checked=false;selectedResourceForList=previous;resourceSort=previousSort;
    refreshResourceHighlights();if(previous)renderResource(previous);
    q('#note-dialog').hidePopover();q('#tab-user').click();
  }
}

function runDetailsFilteringSortingBrowserChecks(){
  const checks=[],assert=(value,label)=>{if(!value)throw new Error(label);checks.push(label);};
  const q=s=>document.querySelector(s),previous=detailsUser;
  const input=(id,value)=>{const node=q('#'+id);node.value=value;node.focus();node.dispatchEvent(new Event('input'));return node;};
  const verifySort=(host,columns)=>{
    for(let column=0;column<columns;column++){
      const header=host.querySelectorAll('th[data-sort]')[column];
      for(const direction of ['ascending','descending']){
        // A column already sorted ascending must first be switched away to exercise both directions.
        if(direction==='ascending'&&header.getAttribute('aria-sort')==='ascending')header.querySelector('button').click();
        header.querySelector('button').click();
        assert(header.getAttribute('aria-sort')===direction&&header.textContent.includes(direction==='ascending'?'▲':'▼'),'sort direction visible and accessible '+host.id+' '+column+' '+direction);
        const values=[...host.querySelectorAll('tbody tr')].map(row=>row.cells[column].textContent);
        assert(values.every((value,index)=>!index||values[index-1].localeCompare(value)*(direction==='ascending'?1:-1)<=0),'rows follow direction '+host.id+' '+column+' '+direction);
        assert([...host.querySelectorAll('th[data-sort]')].every(th=>th===header||(th.getAttribute('aria-sort')==='none'&&th.textContent.includes('⇅'))),'inactive columns reset sort indicators '+host.id+' '+column+' '+direction);
      }
    }
  };
  try{
    detailsUser=null;renderUserDetails();detailsUser='aad.alice';renderUserDetails();q('#tab-details').click();
    assert(q('#details-memberships').contains(q('#memberships-filter'))&&q('#details-table').contains(q('#details-filter')),'both filters live inside collapsed panels');
    assert(!q('#memberships-filter').getClientRects().length&&!q('#details-filter').getClientRects().length,'folded panels hide filters');
    q('#memberships-toggle').click();q('#scopes-toggle').click();
    const total=q('#memberships-results').querySelectorAll('tbody tr').length;
    assert(q('#memberships-results th[aria-sort="ascending"]').dataset.sort==='Membership','memberships default Direct before Nested has sort indicator');
    for(const term of ['Team','Group','Direct','Nested','Alice','Contributors']){
      const field=input('memberships-filter',term);
      const rows=[...q('#memberships-results').querySelectorAll('tbody tr')];
      assert(rows.length>0&&rows.every(row=>row.textContent.toLowerCase().includes(term.toLowerCase())),'membership filter covers label or path '+term);
      assert(document.activeElement===field&&!q('#details-memberships').hidden,'membership filtering retains focus and expansion '+term);
      assert(q('#memberships-toggle').textContent.includes(`(${rows.length}/${total})`),'membership filtered count '+term);
    }
    input('memberships-filter','no-matching-membership');
    assert(q('#memberships-results').textContent==='No matching memberships.','membership filter explicit empty result');
    q('#memberships-toggle').click();q('#memberships-toggle').click();
    assert(q('#memberships-toggle').textContent.includes(`(0/${total})`),'folding preserves filtered count');
    input('memberships-filter','');
    verifySort(q('#memberships-results'),4);
    const scopeTotal=q('#scopes-results').querySelectorAll('tbody tr').length;
    const field=input('details-filter','no-matching-scope');
    assert(q('#scopes-results').textContent.includes('No matching configured assignments.')&&q('#scopes-toggle').textContent.includes(`(0/${scopeTotal})`),'scope filter shows empty result and filtered count');
    assert(document.activeElement===field&&!q('#details-table').hidden,'scope filter keeps focus and expansion');
    input('details-filter','');
    verifySort(q('#scopes-results'),5);
    input('memberships-filter','Nested');input('details-filter','Delivery');
    detailsUser='aad.carol';renderUserDetails();
    assert(q('#memberships-filter').value===''&&q('#details-filter').value==='','changing user resets both details filters');
    assert(q('#details-memberships').hidden&&q('#details-table').hidden,'changing filtered user preserves folded defaults');
    q('#tab-resource').click();renderResource(model.resources.get('project:delivery'));
    verifySort(q('#resource-access'),4);
    return checks;
  }finally{
    detailsUser=previous;renderUserDetails();q('#tab-user').click();
  }
}

function runDetailsControlsBrowserChecks(){
  const checks=[],assert=(value,label)=>{if(!value)throw new Error(label);checks.push(label);};
  const q=s=>document.querySelector(s),original=model,previous=detailsUser,previousUser=selectedUser;
  const checkbox=q('#details-services'),oldMode=checkbox.checked;
  const options=()=>{q('#details-user').focus();q('#details-user').dispatchEvent(new FocusEvent('focus'));return q('#details-combo .list').textContent;};
  try{
    assert(!checkbox.checked,'details service-account checkbox defaults unchecked');
    detailsUser=null;renderUserDetails();detailsUser='aad.alice';renderUserDetails();q('#tab-details').click();
    assert(q('#details-memberships').hidden&&q('#details-table').hidden,'details membership and scopes folded for new selection');
    for(const id of ['memberships-toggle','scopes-toggle']){
      const button=q('#'+id),host=q('#'+button.getAttribute('aria-controls'));
      assert(button.tagName==='BUTTON'&&button.getAttribute('aria-expanded')==='false'&&/\(\d+\)/.test(button.textContent),'counted details header is accessible '+id);
      button.focus();button.click();
      assert(!host.hidden&&button.getAttribute('aria-expanded')==='true','details header expands controlled contents '+id);
    }
    renderUserDetails();
    assert(!q('#details-memberships').hidden&&!q('#details-table').hidden,'same-user rerender preserves expanded sections');
    detailsUser='aad.carol';renderUserDetails();
    assert(q('#details-memberships').hidden&&q('#details-table').hidden,'changing details user refolds both sections');
    const data=structuredClone(model.snapshot),descriptor='svc.details-test';
    data.principals.push({kind:'user',descriptor,displayName:'Details service test'});
    data.assignments.push({kind:'project-entitlement',resourceId:'project:delivery',principalDescriptor:descriptor});
    model=AccessExplorerModel.indexSnapshot(data);refreshDetailsOptions();
    assert(!options().includes('Details service test'),'details hides service users by default');
    const accessMode=q('#user-services').checked;
    checkbox.checked=true;checkbox.dispatchEvent(new Event('change'));
    assert(options().includes('Details service test')&&q('#user-services').checked===accessMode,'details service toggle independent of access tab');
    q('#details-user').blur();detailsUser=descriptor;combos.details.select(descriptor);renderUserDetails();
    checkbox.focus();checkbox.checked=false;checkbox.dispatchEvent(new Event('change'));
    assert(detailsUser===null&&q('#details-card').textContent==='Select a user.'&&document.activeElement===checkbox,'hiding selected details service clears selection and retains focus');
    selectUser(descriptor);q('#user-memberships-link').click();
    assert(checkbox.checked&&detailsUser===descriptor&&q('#details-user').value==='Details service test'&&q('#tab-details').getAttribute('aria-selected')==='true','service membership link auto-enables details filter and selects service');
    assert(q('#details-memberships').hidden&&q('#details-table').hidden,'linked service selection starts folded');
    return checks;
  }finally{
    model=original;checkbox.checked=oldMode;detailsUser=previous;refreshDetailsOptions();renderUserDetails();
    selectUser(previousUser);q('#note-dialog').hidePopover();q('#tab-user').click();
  }
}

function runMembershipDetailsBrowserChecks(){
  const checks=[],assert=(value,label)=>{if(!value)throw new Error(label);checks.push(label);};
  const q=selector=>document.querySelector(selector),previous=selectedUser,previousDetails=detailsUser,previousGroup=selectedGroup;
  try{
    q('#tab-user').click();selectUser('aad.alice');
    assert(!q('#user-card').textContent.includes('Direct and nested groups'),'user card removes inline membership list');
    const link=q('#user-memberships-link');
    assert(link.tagName==='BUTTON'&&link.type==='button','membership navigation is keyboard-accessible link-style button');
    link.click();
    assert(detailsUser==='aad.alice'&&q('#tab-details').getAttribute('aria-selected')==='true'&&q('#details-user').value.includes('Alice'),'membership link selects same user in details tab');
    const rows=[...q('#details-memberships').querySelectorAll('tbody tr')];
    assert(rows.some(r=>r.textContent.includes('Team')&&r.cells[2].textContent==='Direct'),'membership card labels direct team');
    assert(rows.some(r=>r.textContent.includes('Contributors')&&r.cells[1].textContent==='Group'&&r.cells[2].textContent==='Nested'&&r.cells[3].textContent.includes('Alice')),'membership card labels nested group with via path');
    const paths=AccessExplorerModel.membershipPaths(model,'aad.alice');
    assert(rows.length===paths.length,'membership card lists every returned membership path');
    assert(rows.findIndex(r=>r.cells[2].textContent==='Nested')>=rows.filter(r=>r.cells[2].textContent==='Direct').length,'direct memberships sort before nested memberships');
    const groupRow=rows.find(r=>r.textContent.includes('Contributors'));
    groupRow.querySelector('button').click();
    assert(q('#tab-groups').getAttribute('aria-selected')==='true'&&selectedGroup==='vssgp.contributors','membership entry navigates to Teams/groups selection');
    detailsUser='aad.carol';renderUserDetails();
    assert(q('#memberships-results').textContent==='None reported','membership card has explicit empty state');
    detailsUser=null;renderUserDetails();
    assert(q('#memberships-results').textContent==='Select a user.','clearing details user clears memberships');
    return checks;
  }finally{
    detailsUser=previousDetails;combos.details.select(detailsUser);renderUserDetails();
    selectGroup(previousGroup);selectUser(previous);q('#note-dialog').hidePopover();q('#tab-user').click();
  }
}

function runUnverifiedLicenseBrowserChecks() {
  const checks=[],assert=(value,label)=>{if(!value)throw new Error(label);checks.push(label);};
  const q=selector=>document.querySelector(selector),original=model,previousUser=selectedUser;
  const previousMode=q('#user-inherited').checked;
  const org='organization:Contoso-Demo',project='project:delivery';
  try {
    const data=structuredClone(model.snapshot);
    data.principals.find(p=>p.descriptor==='aad.alice').accessLevel={
      licensingSource:'msdn',msdnLicenseType:'eligible',accountLicenseType:'none',status:'pending',
      licenseDisplayName:'Visual Studio Subscriber',statusMessage:'Subscription will be validated when the user signs in'
    };
    const sid='S-1-9-1551374245-123-456-789-0-0-0-0-1',admin=`vssgp.${btoa(sid).replace(/=/g,'')}`;
    data.principals.push({kind:'group',descriptor:admin,displayName:'Project Collection Administrators',
      principalName:'[Contoso-Demo]\\Project Collection Administrators',scopeResourceIds:[]});
    data.memberships.push({memberDescriptor:'aad.alice',containerDescriptor:admin});
    data.memberships.push({memberDescriptor:'vssgp.team',containerDescriptor:admin});
    model=AccessExplorerModel.indexSnapshot(data);
    q('#user-inherited').checked=true;refreshUserOptions();
    q('#tab-user').click();selectUser('aad.alice');
    q('#user-picker').focus();q('#user-picker').dispatchEvent(new FocusEvent('focus'));
    assert(q('#user-combo .list').textContent.includes('Alice'),'pending eligible user remains in access picker');
    q('#user-picker').blur();
    for(const id of [org,project,`${project}:pipelines`,`${project}:test-plans`])
      assert(document.querySelector(`#user-tree [data-resource="${id}"]`).classList.contains('hit'),`unverified license preserves configured highlight ${id}`);
    renderUserResource(model.resources.get(project));
    assert(q('#user-access').textContent.includes('license unverified')&&q('#user-access').textContent.includes('Subscription will be validated'),'Access details clearly flag unverified license with status message');
    renderResource(model.resources.get(project));
    assert([...q('#resource-access').querySelectorAll('tbody tr')].some(row=>row.textContent.includes('Alice')&&row.textContent.includes('license unverified')),'resource access retains pending eligible user with unverified indicator');
    renderUserResource(model.resources.get(org));
    assert(q('#collection-admin-note')?.textContent.includes('including every project, regardless of project-level permissions'),'organization shows global administrative access note');
    assert(q('#collection-admin-note').textContent.includes('Direct membership')&&q('#collection-admin-note').textContent.includes('Via group'),'administrator note includes direct and nested membership paths');
    assert(q('#user-card').lastElementChild===q('#collection-admin-note')&&!q('#user-access #collection-admin-note'),'administrator note is last in user card, never inside Access box');
    selectedResource=null;selectUser('aad.alice');
    assert(!!q('#user-card #collection-admin-note'),'administrator note visible without resource selection');
    renderUserResource(model.resources.get(project));
    assert(!!q('#user-card #collection-admin-note')&&!q('#user-access #collection-admin-note'),'administrator note persists when project selected');
    selectUser('aad.carol');renderUserResource(model.resources.get(org));
    assert(!q('#collection-admin-note'),'administrator note absent for nonmember');
    const projectAdmin=`vssgp.${btoa('S-1-9-1551374245-999-888-777-0-0-0-0-1').replace(/=/g,'')}`;
    data.principals.push({kind:'group',descriptor:projectAdmin,displayName:'Project Administrators',
      principalName:'[Delivery]\\Project Administrators',scopeResourceIds:[project]});
    data.memberships.push({memberDescriptor:'aad.carol',containerDescriptor:projectAdmin});
    model=AccessExplorerModel.indexSnapshot(data);selectUser('aad.carol');renderUserResource(model.resources.get(org));
    assert(!q('#collection-admin-note'),'project administrator with same SID suffix receives no collection administrator note');
    data.principals.at(-1).principalName='[Contoso-Demo]\\Project Collection Administrators';
    model=AccessExplorerModel.indexSnapshot(data);renderUserResource(model.resources.get(org));
    assert(!q('#collection-admin-note'),'project-scoped lookalike collection administrator group receives no note');
    data.principals.find(p=>p.descriptor==='aad.alice').accessLevel.status='disabled';
    model=AccessExplorerModel.indexSnapshot(data);refreshUserOptions();selectUser('aad.alice');
    assert(!document.querySelector('#user-tree .row.hit'),'explicit disabled license still suppresses all highlights');
    refreshUserOptions();
    q('#user-picker').focus();q('#user-picker').dispatchEvent(new FocusEvent('focus'));
    assert(!q('#user-combo .list').textContent.includes('Alice'),'explicit license denial keeps user out of access picker');
    return checks;
  } finally {
    model=original;q('#user-inherited').checked=previousMode;refreshUserOptions();selectUser(previousUser);
    refreshResourceHighlights();if(selectedResourceForList)renderResource(selectedResourceForList);
    q('#note-dialog').hidePopover();q('#tab-user').click();
  }
}

function runServiceAccountBrowserChecks() {
  const checks=[],assert=(value,label)=>{if(!value)throw new Error(label);checks.push(label);};
  const q=selector=>document.querySelector(selector),original=model,previousUser=selectedUser;
  const toggle=q('#user-services'),service='svc.synthetic';
  const pickerText=()=>{q('#user-picker').focus();q('#user-picker').dispatchEvent(new FocusEvent('focus'));return q('#user-combo .list').textContent;};
  try{
    assert(!toggle.checked,'Include service accounts defaults unchecked');
    assert(toggle.closest('.controls')===q('#user-inherited').closest('.controls'),'service checkbox sits beside inheritance control');
    const data=structuredClone(model.snapshot);
    data.principals.push({kind:'user',descriptor:service,displayName:'Synthetic service user',
      accessLevel:structuredClone(data.principals.find(p=>p.descriptor==='aad.alice').accessLevel)});
    data.principals.push({kind:'user',descriptor:'svc.no-access',displayName:'Service without grants'});
    data.assignments.push({kind:'project-entitlement',resourceId:'project:delivery',principalDescriptor:service});
    model=AccessExplorerModel.indexSnapshot(data);refreshUserOptions();
    assert(!pickerText().includes('Synthetic service user'),'eligible svc user hidden by default');
    const resourceMode=q('#resource-inherited').checked,detailsBefore=detailsUser;
    toggle.checked=true;toggle.dispatchEvent(new Event('change'));
    assert(pickerText().includes('Synthetic service user')&&!pickerText().includes('Service without grants'),'checking includes eligible svc users without bypassing grant filter');
    q('#user-picker').blur();selectUser(service);
    assert(q('#user-picker').value==='Synthetic service user'&&document.querySelector('#user-tree .row.hit'),'service account can be selected and highlights configured access');
    renderResource(model.resources.get('project:delivery'));
    toggle.focus();toggle.checked=false;toggle.dispatchEvent(new Event('change'));
    assert(selectedUser===null&&!document.querySelector('#user-tree .row.hit'),'unchecking clears selected svc user and highlights');
    assert(document.activeElement===toggle,'service toggle retains keyboard focus');
    assert(!q('#resource-access').textContent.includes('Synthetic service user')&&q('#resource-inherited').checked===resourceMode&&detailsUser===detailsBefore,'service picker filter leaves resource list and other-tab state unchanged');
    return checks;
  }finally{
    model=original;toggle.checked=false;refreshUserOptions();selectUser(previousUser);
    refreshResourceHighlights();if(selectedResourceForList)renderResource(selectedResourceForList);
    q('#note-dialog').hidePopover();q('#tab-user').click();
  }
}

function runIdentityBrowserChecks() {
  const checks=[],assert=(value,label)=>{if(!value)throw new Error(label);checks.push(label);};
  const q=selector=>document.querySelector(selector);
  const original=model,originalUser=selectedUser,originalGroup=selectedGroup,originalDetails=detailsUser;
  const originalMode=q('#user-inherited').checked;
  const row=id=>document.querySelector(`#user-tree [data-resource="${id}"]`);
  const openPicker=()=>{
    q('#user-picker').focus();
    q('#user-picker').dispatchEvent(new FocusEvent('focus'));
    return [...document.querySelectorAll('#user-combo [role=option]')].map(option=>option.textContent).join('|');
  };
  try {
    q('#tab-user').click();
    const data=structuredClone(original.snapshot);
    const sid='S-1-9-123456-654321-7',graph=`vssgp.${btoa(sid).replace(/=/g,'')}`;
    const legacy=`Microsoft.TeamFoundation.Identity;${sid}`;
    data.principals.find(p=>p.descriptor==='vssgp.contributors').descriptor=graph;
    for(const edge of data.memberships){
      if(edge.memberDescriptor==='vssgp.contributors')edge.memberDescriptor=graph;
      if(edge.containerDescriptor==='vssgp.contributors')edge.containerDescriptor=graph;
    }
    for(const assignment of data.assignments)if(assignment.principalDescriptor==='vssgp.contributors')assignment.principalDescriptor=legacy;
    const serviceKey='12345678-abcd-1234-abcd-123456789012:Build:project-id';
    const service=`svc.${btoa(serviceKey).replace(/=/g,'')}`;
    data.principals.push({kind:'group',descriptor:service,displayName:'Synthetic build service'});
    const namespaceId=data.securityNamespaces.find(n=>n.name==='Project').id;
    data.assignments.push({kind:'acl',resourceId:'project:research',namespaceId,
      principalDescriptor:`Microsoft.TeamFoundation.ServiceIdentity;${serviceKey}`,allow:1,deny:0});
    const active=data.principals.find(p=>p.descriptor==='aad.alice').accessLevel;
    data.principals.push({kind:'user',descriptor:'aad.no-access',displayName:'No granted levels',accessLevel:structuredClone(active)});
    data.principals.push({kind:'user',descriptor:'aad.ancestor',displayName:'Ancestor only user',accessLevel:structuredClone(active)});
    data.principals.push({kind:'group',descriptor:'vssgp.ancestor',displayName:'Ancestor source'});
    data.memberships.push({memberDescriptor:'aad.ancestor',containerDescriptor:'vssgp.ancestor'});
    const rootAssignment=data.assignments.find(a=>a.bindingId && a.resourceId==='organization:Contoso-Demo' && a.namespaceId===namespaceId);
    assert(rootAssignment,'fixture has Project root defaults binding');
    data.assignments.push({...rootAssignment,principalDescriptor:'vssgp.ancestor',allow:1,deny:0});
    model=AccessExplorerModel.indexSnapshot(data);
    q('#user-inherited').checked=true;refreshUserOptions();selectUser('aad.alice');
    assert(row('project:delivery').classList.contains('hit')&&row('project:delivery:pipelines').classList.contains('hit'),'legacy group ACL highlights project and categories through nested membership');
    row('project:delivery').click();
    assert(q('#user-access').textContent.includes('Contributors')&&!q('#user-access').textContent.includes('Microsoft.TeamFoundation.Identity;'),'grant details use canonical group name instead of legacy descriptor');
    data.memberships.push({memberDescriptor:'aad.alice',containerDescriptor:graph});
    model=AccessExplorerModel.indexSnapshot(data);
    selectUser('aad.alice');
    assert(AccessExplorerModel.matchingAssignments(model,'project:delivery','aad.alice',false).some(a=>a.principalDescriptor===graph&&a.grantPath.length===2)&&row('project:delivery').classList.contains('hit'),'direct group membership resolves legacy ACL project grant');
    const picker=openPicker();
    assert(!picker.includes('No granted levels')&&picker.includes('Ancestor only user'),'access picker excludes zero-highlight user but includes inherited access user');
    combos.details.setItems(data.principals.filter(p=>p.kind==='user').map(p=>({key:p.descriptor,label:p.displayName,sub:p.descriptor})));
    assert(!AccessExplorerModel.grantedResources(model,'aad.no-access').size,'excluded user really has no highlight at any level');
    q('#user-picker').blur();
    selectUser('aad.ancestor');
    q('#user-inherited').checked=false;q('#user-inherited').dispatchEvent(new Event('change'));
    assert(!openPicker().includes('Ancestor only user'),'direct-only picker removes ancestor-only user');
    assert(selectedUser===null&&!document.querySelector('#user-tree .row.hit'),'filter clears now-ineligible selection and its highlights');
    q('#user-picker').blur();
    q('#tab-resource').click();
    q('#resource-services').checked=true;
    renderResource(model.resources.get('project:research'));
    assert(q('#resource-access').textContent.includes('Synthetic build service'),'resource Access list resolves legacy service identity');
    selectGroup(graph);q('#tab-groups').click();
    assert(q('#group-card').textContent.includes('Contributors'),'Teams/groups resolves canonical group selection');
    detailsUser='aad.alice';renderUserDetails();
    assert(q('#details-table').textContent.includes('Contributors')&&!q('#details-table').textContent.includes(legacy),'configured assignment details resolve legacy group source');
    return {checks};
  } finally {
    q('#resource-services').checked=false;
    model=original;q('#user-inherited').checked=originalMode;refreshUserOptions();
    combos.details.setItems([...model.principals.values()].filter(p=>p.kind==='user').map(p=>({key:p.descriptor,label:p.displayName,sub:p.principalName||p.descriptor})));
    detailsUser=originalDetails;combos.details.select(detailsUser);renderUserDetails();
    selectedGroup=originalGroup;if(originalGroup)selectGroup(originalGroup);
    selectUser(originalUser);refreshResourceHighlights();
    if(selectedResourceForList)renderResource(selectedResourceForList);
    q('#note-dialog').hidePopover();q('#tab-user').click();
  }
}

function runResourceHighlightBrowserChecks() {
  const checks=[];
  const assert=(value,label)=>{if(!value)throw new Error(label);checks.push(label);};
  const q=selector=>document.querySelector(selector);
  const row=id=>document.querySelector(`#resource-tree [data-resource="${id}"]`);
  const toggle=q('#resource-inherited'),userToggle=q('#user-inherited');
  const original=model,originalUser=selectedUser,originalResource=selectedResourceForList;
  const nodes=[...document.querySelectorAll('#resource-tree .row')];
  const change=checked=>{toggle.checked=checked;toggle.dispatchEvent(new Event('change'));};
  try {
    q('#tab-resource').click();change(true);
    assert(row('project:delivery:pipelines').classList.contains('hit'),'checked resource tree highlights inherited service grants');
    row('project:delivery:pipelines').click();
    openPrincipalNote(model.principals.get('aad.alice'));
    q('#note-text').value='Resource toggle draft';
    toggle.focus();change(false);
    assert(document.activeElement===toggle&&q('#note-dialog').matches(':popover-open')&&q('#note-text').value==='Resource toggle draft','resource highlight refresh preserves checkbox focus and note draft');
    assert(selectedResourceForList.id==='project:delivery:pipelines'&&row('project:delivery:pipelines').classList.contains('selected'),'resource highlight refresh preserves selected level');
    assert(q('#resource-access').textContent.includes('No direct access'),'same resource toggle refreshes access list');
    assert(row('project:delivery').classList.contains('hit')&&row('project:research').classList.contains('hit'),'unchecked resource highlights exact group and direct-user scopes');
    assert(!row('project:delivery:pipelines').classList.contains('hit')&&row('project:delivery:pipelines').dataset.access==='None','unchecked resource excludes locally derived services');
    assert(nodes.every((node,index)=>node===document.querySelectorAll('#resource-tree .row')[index]),'resource tree remains complete with stable rows');
    const highlights=()=>[...document.querySelectorAll('#resource-tree .row')].map(node=>node.dataset.access).join('|');
    const before=highlights();
    selectUser('aad.bob');
    assert(highlights()===before,'resource highlights independent of user selection');
    const userBefore=[...document.querySelectorAll('#user-tree .row.hit')].map(node=>node.dataset.resource).join('|'),checked=userToggle.checked;
    change(true);
    assert(userToggle.checked===checked&&[...document.querySelectorAll('#user-tree .row.hit')].map(node=>node.dataset.resource).join('|')===userBefore,'resource highlight toggle leaves user highlights and checkbox unchanged');
    q('#note-dialog').hidePopover();
    const data=structuredClone(original.snapshot);
    data.memberships=[];
    data.assignments=data.assignments.filter(item=>item.namespaceId!=='2e9eb7ed-3c0a-47d4-87c1-0ffdd275fd87');
    model=AccessExplorerModel.indexSnapshot(data);change(false);
    assert(row('project:delivery').classList.contains('hit'),'memberless configured group still highlights exact scope');
    data.assignments=data.assignments.filter(item=>item.resourceId!=='project:delivery');
    data.memberships=structuredClone(original.snapshot.memberships);
    model=AccessExplorerModel.indexSnapshot(data);change(false);
    assert(row('project:delivery').dataset.access==='None','ancestor-only descendant unmarked in direct-only resource view');
    change(true);
    assert(row('project:delivery').classList.contains('hit'),'ancestor-only descendant highlighted with inheritance included');
    data.assignments=data.assignments.filter(item=>item.resourceId!=='project:research');
    data.assignments.push({kind:'acl',resourceId:'project:research',namespaceId:data.securityNamespaces.find(item=>item.name==='Project').id,principalDescriptor:'unresolved',allow:0,deny:1});
    model=AccessExplorerModel.indexSnapshot(data);change(false);
    assert(row('project:research').classList.contains('denied')&&!row('project:research').classList.contains('hit'),'deny-only exact scope has distinct red marker, never grant highlight');
    row('project:research').click();
    assert(!q('#resource-access table'),'deny presence marker does not invent granted-access rows');
    q('[data-collapse="resource"]').click();
    assert(row('organization:Contoso-Demo').classList.contains('has-descendant'),'collapsed ancestor notice includes deny-only marked descendant');
    data.assignments.at(-1).allow=2;
    model=AccessExplorerModel.indexSnapshot(data);change(false);
    assert(row('project:research').classList.contains('configured')&&!row('project:research').classList.contains('hit'),'non-view configured permissions use distinct blue presence marker');
    data.assignments.pop();
    model=AccessExplorerModel.indexSnapshot(data);change(false);
    assert(!row('project:research').classList.contains('configured')&&!row('project:research').classList.contains('denied'),'resource refresh clears stale configured and deny markers');
    assert(!row('organization:Contoso-Demo').classList.contains('has-descendant'),'collapsed resource notice clears when no marked descendants remain');
    return {passed:checks.length,checks};
  }finally{
    model=original;toggle.checked=true;refreshResourceHighlights();
    if(originalResource)renderResource(originalResource);
    selectUser(originalUser);
    q('#note-dialog').hidePopover();q('#tab-user').click();
  }
}

async function runInheritanceBrowserChecks() {
  const checks=[];
  const assert=(value,label)=>{if(!value)throw new Error(label);checks.push(label);};
  const query=selector=>document.querySelector(selector);
  const userToggle=query('#user-inherited'),resourceToggle=query('#resource-inherited');
  const row=id=>document.querySelector(`#user-tree [data-resource="${id}"]`);
  const resourceRow=id=>document.querySelector(`#resource-tree [data-resource="${id}"]`);
  const change=(toggle,checked)=>{toggle.checked=checked;toggle.dispatchEvent(new Event('change',{bubbles:true}));};
  const originalModel=model,originalUser=selectedUser,originalResource=selectedResource,originalList=selectedResourceForList;
  const rows=[...document.querySelectorAll('#user-tree .row')];
  const originalNotes=JSON.stringify([...notes.values()]);
  try {
    assert(userToggle.checked&&resourceToggle.checked,'both Include inherited controls default checked independently');
    query('#tab-user').click();selectUser('aad.alice');
    row('project:delivery:pipelines').click();
    assert(query('#user-access').textContent.includes('Allowed'),'checked inheritance preserves service access details');
    query('[data-collapse="user"]').click();
    openPrincipalNote(model.principals.get('aad.alice'));
    query('#note-text').value='Unchanged draft';
    userToggle.focus();change(userToggle,false);
    assert(document.activeElement===userToggle,'user inheritance toggle retains focus');
    assert(selectedUser==='aad.alice'&&selectedResource.id==='project:delivery:pipelines','user toggle retains principal and selected resource');
    assert(query('#note-dialog').matches(':popover-open')&&query('#note-text').value==='Unchanged draft','inheritance toggle preserves note popup draft');
    assert(JSON.stringify([...notes.values()])===originalNotes,'inheritance toggle never mutates saved notes');
    assert(query('#user-picker').value.includes('Alice'),'user toggle retains autocomplete selection');
    assert(rows.every((item,index)=>item===document.querySelectorAll('#user-tree .row')[index]),'inheritance toggle retains complete tree DOM');
    assert(row('project:delivery').classList.contains('hit'),'direct-only user highlights nested team group grant at project');
    assert(!row('project:delivery:pipelines').classList.contains('hit'),'direct-only user does not highlight derived service');
    assert(query('#user-access').textContent.includes('No direct view access was returned at this level'),'direct-only details explain no exact-scope service assignment');
    assert(row('project:delivery').classList.contains('has-descendant'),'collapsed project notice retains exact Git grants below');
    assert(row('organization:Contoso-Demo').classList.contains('has-descendant'),'collapsed organization retains notice for exact project grant below');
    assert(resourceToggle.checked,'per-user toggle does not change resource inheritance option');
    row('project:delivery').click();
    assert(query('#user-access').textContent.includes('Contributors')&&query('#user-access').textContent.includes('Delivery Team'),'direct-only project details keep nested group route');
    query('#note-dialog').hidePopover();
    query('#tab-resource').click();
    resourceRow('project:delivery:pipelines').click();
    assert(query('#resource-access').textContent.includes('Alice'),'resource checked mode still lists licensed inherited service users');
    resourceToggle.focus();change(resourceToggle,false);
    assert(document.activeElement===resourceToggle,'resource inheritance toggle retains focus');
    assert(query('#resource-access').textContent.includes('No direct access returned at this level.')&&!query('#resource-access table'),'resource direct-only service list has explicit empty state');
    assert(!userToggle.checked,'per-resource toggle does not change user inheritance option');
    assert(selectedResourceForList.id==='project:delivery:pipelines','resource toggle retains selected resource');
    resourceRow('project:delivery').click();
    const list=query('#resource-access');
    assert(list.textContent.includes('Alice')&&list.textContent.includes('Contributors')&&list.textContent.includes('Delivery Team'),'resource direct-only list retains users and nested team/group source rows');
    assert(!list.querySelector('[data-principal="vssgp.org"]'),'resource direct-only list excludes ancestor-only organization group');
    resourceRow('project:research').click();
    assert(query('#resource-access').textContent.includes('Bob')&&!query('#resource-access').textContent.includes('Alice'),'resource direct-only public project lists exact direct user only');
    change(resourceToggle,true);
    assert(!userToggle.checked,'restoring resource inheritance leaves user mode unchanged');
    query('#tab-details').click();
    detailsUser='aad.alice';renderUserDetails();
    const details=query('#details-table').textContent;
    query('#tab-user').click();change(userToggle,true);
    assert(row('project:delivery:pipelines').classList.contains('hit')&&row('project:delivery').classList.contains('has-descendant'),'restoring inheritance restores category highlights and collapsed notice');
    query('#tab-details').click();renderUserDetails();
    assert(query('#details-table').textContent===details,'user details assignments unaffected by either inheritance filter');
    const data=structuredClone(originalModel.snapshot);
    data.assignments=data.assignments.filter(item=>item.resourceId!=='project:delivery'||item.principalDescriptor!=='vssgp.admins');
    model=AccessExplorerModel.indexSnapshot(data);
    query('#tab-user').click();selectUser('aad.bob');
    assert(row('project:delivery').classList.contains('hit'),'ancestor-only grant highlights project when inherited included');
    change(userToggle,false);
    assert(!row('project:delivery').classList.contains('hit')&&row('project:research').classList.contains('hit'),'direct-only excludes ancestor-only project but retains exact direct user project');
    query('#tab-resource').click();resourceRow('project:delivery').click();
    assert(query('#resource-access').querySelector('[data-principal="aad.bob"]'),'ancestor-only user listed when resource inheritance checked');
    change(resourceToggle,false);
    assert(!query('#resource-access').querySelector('[data-principal="aad.bob"]'),'ancestor-only user absent when resource inheritance unchecked');
    data.principals.find(item=>item.descriptor==='aad.carol').accessLevel.status='disabled';
    model=AccessExplorerModel.indexSnapshot(data);
    renderResource(model.resources.get('project:delivery'));
    assert(!query('#resource-access').querySelector('[data-principal="aad.carol"]'),'direct-only resource list retains disabled-license gate');
    query('#tab-user').click();selectUser('aad.carol');
    assert(!document.querySelector('#user-tree .row.hit'),'direct-only disabled user has no access highlights');
    return {passed:checks.length,checks};
  }finally{
    model=originalModel;userToggle.checked=true;resourceToggle.checked=true;
    selectedResource=originalResource;
    selectUser(originalUser);
    if(originalList)renderResource(originalList);
    query('#note-dialog').hidePopover();
    query('#tab-user').click();
  }
}

async function runPrincipalNoteBrowserChecks() {
  const checks=[];
  const assert=(value,label)=>{if(!value)throw new Error(label);checks.push(label);};
  const query=selector=>document.querySelector(selector);
  const key=(target,value,extra={})=>target.dispatchEvent(new KeyboardEvent('keydown',{key:value,bubbles:true,cancelable:true,...extra}));
  const choose=(id,value)=>{
    const input=query(id);
    input.focus();input.dispatchEvent(new FocusEvent('focus'));
    input.value=value;input.dispatchEvent(new Event('input'));key(input,'Enter');
  };
  const popup=query('#note-dialog');
  const alice=[...model.principals.values()].find(item=>item.displayName.includes('Alice'));
  const team=[...model.principals.values()].find(item=>item.isTeam);
  const storageKey=`ado-access-notes:${snapshot.metadata.organization.id}`;
  const stored=localStorage.getItem(storageKey);
  const before=new Map(notes);
  const wait=()=>new Promise(resolve=>setTimeout(resolve,40));
  try {
    notes.clear();persistNotes();
    query('#tab-user').click();
    choose('#user-picker','alice');
    assert(popup.matches(':popover-open')&&!document.querySelector('dialog[open]'),'principal selection opens nonmodal note popup');
    assert(!document.querySelector('#user-resource')&&document.querySelectorAll('#pane-user .details > .card').length===2,'redundant per-user resource card removed');
    const labels=[...document.querySelectorAll('#user-card dt')].map(item=>item.textContent);
    assert(!['Mail','License source','License status','License coverage'].some(label=>labels.includes(label)),'removed identity fields are absent from per-user summary');
    assert(labels.includes('License')&&labels.includes('License assignment source'),'remaining identity/license fields retained');
    assert(![...document.querySelectorAll('button')].some(button=>button.textContent.trim()==='Add note'),'no Add note action button remains');
    query('#note-text').value='Discarded';
    assert(query('#note-dialog .dialog-actions [data-close]').textContent==='Cancel','popup retains readable Cancel action');
    query('#note-dialog .dialog-actions [data-close]').click();
    assert(!popup.matches(':popover-open')&&!notes.size,'Cancel dismisses without saving');
    key(query('#user-picker'),'n',{altKey:true});
    assert(popup.matches(':popover-open')&&document.activeElement===query('#note-text'),'Alt+N opens keyboard-accessible principal editor');
    key(query('#note-text'),'Escape');
    assert(!popup.matches(':popover-open')&&!notes.size,'Escape dismisses without saving');
    openPrincipalNote(alice);
    query('[data-expand="user"]').click();
    assert(!popup.matches(':popover-open')&&!notes.size,'outside control click dismisses popup without saving');
    openPrincipalNote(alice,true);
    query('#note-text').value=' ';
    query('#note-save').click();
    assert(query('#note-status').textContent.includes('Enter note text')&&!notes.size,'empty popup save reports validation without fabricating a note');
    query('#note-text').value='Alice review';
    key(query('#note-text'),'Enter',{ctrlKey:true});
    assert(!popup.matches(':popover-open')&&notes.get(principalNoteKey(alice)).text==='Alice review','Ctrl+Enter saves name-keyed user note');
    assert(query('#user-card [data-principal]').classList.contains('has-note'),'user summary highlights noted principal immediately');
    const selectedName=query('#user-card [data-principal]');
    const range=document.createRange();range.selectNodeContents(selectedName);
    const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
    document.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));
    assert(popup.matches(':popover-open')&&query('#note-text').value==='Alice review','selected principal name text opens matching note popup');
    selection.removeAllRanges();popup.hidePopover();
    assert(query('#user-picker').classList.contains('has-note'),'selected user input highlights noted identity');
    query('#user-picker').dispatchEvent(new FocusEvent('focus'));
    assert([...document.querySelectorAll('#user-combo .opt.has-note')].some(item=>item.textContent.includes('Alice')),'picker options share note indicator');
    query('#user-picker').blur();query('#user-picker').dispatchEvent(new FocusEvent('blur'));
    query('#tab-resource').click();
    query('#resource-tree [data-resource="project:delivery"]').click();
    assert(query(`#resource-access [data-principal="${alice.descriptor}"]`).classList.contains('has-note'),'resource user list highlights same name note');
    popup.hidePopover();
    query('#resource-tree [data-resource="project:delivery:pipelines"]').click();
    assert(!popup.matches(':popover-open'),'resource selection does not open principal popup');
    query('#tab-details').click();
    choose('#details-user','alice');
    assert(query('#details-card [data-principal]').classList.contains('has-note'),'user details summary shares note indicator');
    query('#tab-groups').click();
    choose('#group-picker',team.descriptor);
    assert(![...query('#group-card').querySelectorAll('dt')].some(item=>item.textContent==='License'),'team summary has no license field');
    const ordinaryGroup=[...model.principals.values()].find(item=>item.kind==='group'&&!item.isTeam);
    selectGroup(ordinaryGroup.descriptor);
    assert(![...query('#group-card').querySelectorAll('dt')].some(item=>item.textContent==='License'),'ordinary group summary has no license field');
    selectGroup(team.descriptor);
    assert(query('#group-members').textContent.includes('user license: Basic'),'member user license display remains supported');
    assert(popup.matches(':popover-open')&&query('#note-target').textContent.startsWith('group:'),'team selection uses group note semantics');
    query('#note-text').value='Team review';query('#note-save').click();
    assert(query('#group-card [data-principal]').classList.contains('has-note'),'group summary highlights after save');
    assert(query('#group-members').querySelector(`[data-principal="${alice.descriptor}"].has-note`),'group member list highlights noted user');
    assert(!query('#group-members').classList.contains('empty'),'loaded group members use normal display styling');
    query('#tab-user').click();
    choose('#user-picker','alice');
    query('#user-memberships-link').click();
    assert(query('#details-memberships').querySelector(`[data-principal="${team.descriptor}"].has-note`),'membership details share group note indicator');
    query('#tab-user').click();
    popup.hidePopover();
    const principal=query('#user-card [data-principal]');
    principal.focus();key(principal,'Enter');
    assert(popup.matches(':popover-open')&&query('#note-text').value==='Alice review','Enter on noted principal opens existing note');
    query('#note-text').value='Edited review';query('#note-save').click();
    assert(query('#user-card [data-principal]').title.includes('Edited review'),'edit refreshes note tooltip across existing view');
    notes=new Map();readNotes();
    assert(notes.get(principalNoteKey(alice)).text==='Edited review','local storage reload retains name-keyed note');
    let exported;
    const create=URL.createObjectURL,click=HTMLAnchorElement.prototype.click;
    try {
      URL.createObjectURL=blob=>{exported=blob;return create.call(URL,blob);};
      HTMLAnchorElement.prototype.click=()=>{};
      exportNotes();
    }finally{URL.createObjectURL=create;HTMLAnchorElement.prototype.click=click;}
    const payload=JSON.parse(await exported.text());
    assert(payload.schemaVersion===2&&payload.notes.every(item=>item.keyVersion===2),'JSON export preserves versioned name keys');
    const incoming={...payload,notes:[{...payload.notes.find(item=>item.id===alice.descriptor),text:'Imported review'}]};
    importNotes(new File([JSON.stringify({...incoming,organizationId:'wrong-org'})],'wrong-notes.json',{type:'application/json'}));
    await wait();
    assert(!query('#notes-review').open&&query('#notes-warning').textContent.includes('different organization'),'foreign-organization import reports error without modifying notes');
    importNotes(new File([JSON.stringify(incoming)],'notes.json',{type:'application/json'}));
    await wait();
    assert(query('#notes-review').open&&query('#notes-conflicts input'),'import requires explicit replacement for conflicting note');
    query('#notes-apply-import').click();
    assert(notes.get(principalNoteKey(alice)).text==='Edited review','unchecked conflict never overwrites existing note');
    importNotes(new File([JSON.stringify(incoming)],'notes.json',{type:'application/json'}));
    await wait();query('#notes-conflicts input').checked=true;query('#notes-apply-import').click();
    assert(query('#user-card [data-principal]').title.includes('Imported review'),'confirmed import refreshes all existing indicators');
    openPrincipalNote(alice,true);query('#note-delete').click();
    assert(!query(`#resource-access [data-principal="${alice.descriptor}"]`).classList.contains('has-note')&&!query('#user-picker').classList.contains('has-note'),'deletion clears existing cross-view indicators');
    importNotes(new File([JSON.stringify(payload)],'notes.json',{type:'application/json'}));
    await wait();query('#notes-apply-import').click();
    assert(query('#user-card [data-principal]').classList.contains('has-note'),'new note import restores cross-view indicator');
    const confirmOriginal=window.confirm;
    try{window.confirm=()=>true;query('#notes-clear').click();}finally{window.confirm=confirmOriginal;}
    assert(!notes.size&&!document.querySelector('[data-principal].has-note'),'clear removes every principal indicator');
    const comboRect=query('#user-combo').getBoundingClientRect(),filterRect=query('#user-search').getBoundingClientRect();
    if(innerWidth>=1100)assert(Math.abs(comboRect.top-filterRect.top)<5,'desktop per-user filter sits beside selector');
    query('#tab-groups').click();
    const groupRect=query('#group-combo').getBoundingClientRect(),memberFilter=query('#group-filter').getBoundingClientRect(),card=query('#group-card').parentElement.getBoundingClientRect();
    assert(groupRect.width<=320.5,'group autocomplete has bounded compact width');
    if(innerWidth>=1100)assert(Math.abs(groupRect.top-memberFilter.top)<5,'group filter sits beside dropdown');
    assert(card.top-groupRect.bottom<30,'group display card follows controls without large gap');
    popup.hidePopover();
    return {passed:checks.length,checks};
  }finally{
    notes=before;
    if(stored===null)localStorage.removeItem(storageKey);else localStorage.setItem(storageKey,stored);
    refreshPrincipalNotes();
    query('#notes-open').textContent=`Notes (${notes.size})`;
    popup.hidePopover();
    query('#tab-user').click();
  }
}
