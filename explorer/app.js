const $=id=>document.getElementById(id);
const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=String(text);if(cls)e.className=cls;return e;};
const append=(parent,...children)=>{parent.append(...children);return parent;};
const clear=id=>{const e=$(id);e.replaceChildren();return e;};
const option=(value,label)=>{const e=node('option',label);e.value=value;return e;};
const state={definitions:[],matrix:null,loading:false,searchGeneration:0};
const titles={overview:['Overview','Inspect the current registry without invoking a model.'],matrix:['Capability matrix','Compare evidence and effective access across profiles.'],resources:['Resource explorer','Inspect inventory completeness and typed resource metadata.'],search:['Compatibility search','Describe requirements; the registry explains compatible candidates.']};
const kinds=['models','agents','tools','skills','mcp','plugins','apps','commands','profiles'];
function tag(value){return node('span',value,'tag '+(['qualified','eligible','discovered','declared','candidate','unknown','unverified','blocked','excluded'].includes(value)?value:'unknown'));}
function details(entries){const dl=node('dl');for(const [k,v] of entries)append(dl,node('dt',k),node('dd',v==null?'Unknown':Array.isArray(v)?v.join(', ')||'None':String(v)));return dl;}
function empty(parent,text){parent.append(node('p',text,'panel'));}
async function request(path,args){
  const res=await fetch(path,args===undefined?{}:{method:'POST',headers:{'content-type':'application/json','x-ir-explorer':'1'},body:JSON.stringify(args)});
  if(!res.ok)throw new Error('Request failed ('+res.status+')');
  return res.json();
}
function view(name){
  for(const key of Object.keys(titles))$(key).hidden=key!==name;
  for(const button of document.querySelectorAll('nav button')){if(button.dataset.view===name)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');}
  $('heading').textContent=titles[name][0];$('subtitle').textContent=titles[name][1];
}
function overview(){
  const target=clear('overview'),m=state.matrix;
  if(!m)return;
  const cells=m.rows.flatMap(r=>r.cells),kpis=node('div',undefined,'kpis');
  for(const [label,value] of [['Profiles',m.columns.length],['Capabilities',m.rows.length],['Qualified cells',cells.filter(c=>c.eligible).length],['Conflicts',m.columns.reduce((n,c)=>n+c.conflicts.length,0)]])
    append(kpis,append(node('div',undefined,'metric'),node('small',label),node('strong',value)));
  append(target,kpis,node('h2','Inference profiles'));
  const cards=node('div',undefined,'cards');
  for(const c of m.columns)append(cards,append(node('article',undefined,'profile-card'),node('h3',c.profileId),tag(c.origin),details([['Engine',c.scope.engineId],['Connector',c.scope.connectorId],['Model',c.scope.modelId],['Snapshots',c.snapshotIds.length],['Conflicts',c.conflicts.length]])));
  if(!m.columns.length)empty(cards,'No profiles in the configured scope.');
  target.append(cards);
}
function inspector(row,cell,column){
  const target=clear('evidence');
  append(target,node('h2','Evidence · '+row.id),tag(cell.status),details([['Profile',cell.profileId],['Support',cell.support],['Availability',cell.availability],['Authorization',cell.authorization],['Qualification',cell.qualification],['Eligible',cell.eligible],['Evidence kinds',cell.evidenceKinds],['Exclusion reasons',cell.reasons],['Snapshot IDs',column.snapshotIds],['Conflicts',column.conflicts]]));
  const def=state.definitions.find(d=>d.id===row.id);
  if(def)append(target,node('h3','Qualification criterion'),node('p',def.qualificationCriterion));
}
function matrix(){
  const target=clear('matrix-table'),m=state.matrix;if(!m)return;
  const q=$('filter').value.toLowerCase(),category=$('category').value,status=$('state').value;
  const rows=m.rows.filter(r=>{const d=state.definitions.find(x=>x.id===r.id);return (!category||r.id.startsWith(category+'.'))&&(!q||(r.id+' '+(d?.label??'')).toLowerCase().includes(q))&&(!status||r.cells.some(c=>c.status===status));});
  if(!m.columns.length||!rows.length){empty(target,'No matching capabilities or profiles.');return;}
  const table=node('table'),head=node('thead'),tr=node('tr');
  append(tr,node('th','Capability'));for(const c of m.columns)append(tr,node('th',c.profileId));
  append(table,append(head,tr));const body=node('tbody');
  for(const r of rows){const line=node('tr');const label=node('th',r.id);label.scope='row';append(line,label);
    for(const c of r.cells){const b=node('button',c.status,'cell '+c.status);b.type='button';b.setAttribute('aria-label',r.id+' · '+c.profileId+' · '+c.status);b.addEventListener('click',()=>inspector(r,c,m.columns.find(x=>x.profileId===c.profileId)));append(line,append(node('td'),b));}
    append(body,line);}
  append(target,append(table,body));
}
function resources(){
  const target=clear('resource-list'),m=state.matrix;if(!m)return;
  const c=m.columns.find(c=>c.profileId===$('resource-profile').value);
  if(!c){empty(target,'No profile selected.');return;}
  for(const kind of kinds.filter(k=>!$('resource-kind').value||$('resource-kind').value===k)){
    const inv=c.resourceInventories[kind],panel=node('article',undefined,'panel');
    append(panel,node('h2',kind),tag(inv?.state??'unknown'));
    if(!inv?.refs.length)append(panel,node('p',inv?.state==='complete'?'Confirmed empty inventory.':'No known references.'));
    else{const ul=node('ul',undefined,'refs');for(const ref of inv.refs){
      const d=c.resources.find(r=>r.kind===kind&&r.ref===ref),li=node('li',ref);
      if(d&&Object.keys(d.metadata).length)append(li,details(Object.entries(d.metadata)));append(ul,li);}
      append(panel,ul);}
    append(target,panel);}
}
async function load(){
  if(state.loading)return;state.loading=true;$('reload').disabled=true;$('status').textContent='Loading catalog…';state.searchGeneration++;clear('search-results');
  try{
    const taxonomy=await request('/api/taxonomy');state.definitions=taxonomy.definitions;
    const ids=state.definitions.map(d=>d.id);
    state.matrix=await request('/api/compare',{capabilityIds:ids});
    $('category').replaceChildren(option('','All categories'),...[...new Set(ids.map(id=>id.split('.')[0]))].map(x=>option(x,x)));
    $('required').replaceChildren(...ids.map(id=>option(id,id)));
    if(ids.includes('output.text'))$('required').value='output.text';
    $('resource-profile').replaceChildren(...state.matrix.columns.map(c=>option(c.profileId,c.profileId)));
    clear('evidence').append(node('h2','Evidence inspector'),node('p','Select a capability cell to inspect its evidence and eligibility.'));
    overview();matrix();resources();$('status').textContent='Catalog as of '+state.matrix.asOf+' · Read-only view';
  }catch(e){state.matrix=null;for(const id of ['overview','matrix-table','resource-list','evidence'])clear(id);$('status').textContent='Catalog unavailable. '+e.message; }
  finally{state.loading=false;$('reload').disabled=false;}
}
for(const b of document.querySelectorAll('nav button'))b.addEventListener('click',()=>view(b.dataset.view));
for(const id of ['filter','category','state'])$(id).addEventListener('input',matrix);
for(const id of ['resource-profile','resource-kind'])$(id).addEventListener('change',resources);
for(const kind of kinds){$('resource-kind').append(option(kind,kind));$('search-kind').append(option(kind,kind));}
$('reload').addEventListener('click',load);
$('requirements').addEventListener('submit',async e=>{
  e.preventDefault();const generation=++state.searchGeneration,target=clear('search-results');
  const required=[...$('required').selectedOptions].map(o=>o.value),kind=$('search-kind').value,ref=$('search-ref').value.trim(),context=$('context').value;
  if(!required.length||Boolean(kind)!==Boolean(ref)||context&&(!Number.isSafeInteger(Number(context))||Number(context)<1)){empty(target,'Select capabilities and provide a valid resource pair and context limit.');return;}
  const args={required,allowEmulated:$('emulation').checked};if(kind)args.resources=[{kind,ref}];if(context)args.limits={minContextTokens:Number(context)};
  empty(target,'Searching the current catalog…');
  try{const response=await request('/api/search',args);if(generation!==state.searchGeneration)return;target.replaceChildren();if(!response.results.length)empty(target,'No profiles in scope.');
    for(const r of response.results){const panel=node('article',undefined,'panel');append(panel,node('h2',r.profileId),tag(r.status),node('p',r.eligible?'Qualified capability-only match. Runtime revalidation is still required.':'Not execution-authorized.'));
      const ul=node('ul');for(const c of r.required)append(ul,node('li',c.id+' · '+c.state+' · '+c.reason+(c.value===undefined?'':' ('+c.value+')')));append(target,append(panel,ul));}
  }catch(e){if(generation===state.searchGeneration){target.replaceChildren();empty(target,'Search unavailable. '+e.message);}}
});
load();
