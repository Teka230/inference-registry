import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRegistryTools} from '../src/mcp-tools.ts';
const scope={consumerRef:'fixture',workspaceRef:null};
const token='fixture-token-not-a-real-credential-0000';
test('read-only tools expose taxonomy and pin the scope',async()=>{
  let calls=0;
  const tools=createRegistryTools({scope,token,fetcher:async(url,init)=>{
    calls++;assert.equal(url,'http://127.0.0.1:8789/v1/catalog/search');
    assert.equal(init?.redirect,'error');
    assert.deepEqual(JSON.parse(String(init?.body)).scope,scope);
    return Response.json({schemaVersion:'compatibility-search/v1',results:[]});
  }});
  assert.equal(tools.list().length,3);
  assert.equal(JSON.parse((await tools.call('registry_taxonomy')).content[0].text).definitions.length,89);
  assert.equal(calls,0);
  assert.equal((await tools.call('registry_search',{required:['output.text'],scope:{consumerRef:'other'}})).isError,true);
  assert.equal((await tools.call('registry_refresh',{})).isError,true);
  assert.equal(calls,0);
  const r=await tools.call('registry_search',{required:['output.text']});
  assert.equal(r.isError,undefined);assert.equal(calls,1);
});
test('errors never echo upstream diagnostics or credentials',async()=>{
  const tools=createRegistryTools({scope,token,fetcher:async()=>new Response('private token',{status:500})});
  assert.deepEqual(await tools.call('registry_compare',{capabilityIds:['output.text']}),
    {isError:true,content:[{type:'text',text:'registry_request_failed'}]});
  assert.equal((await tools.call('registry_compare',{})).isError,true);
});
test('bridge rejects catalog rows outside the fixed scope',async()=>{
  const full={consumerRef:'fixture',workspaceRef:null,accountRef:null,sessionRef:null};
  const bodies=[
    {schemaVersion:'compatibility-search/v1',results:[{scope:{consumerRef:'fixture',accountRef:null,sessionRef:null}}]},
    {schemaVersion:'compatibility-search/v1',results:[{scope:{...full,workspaceRef:'other'}}]},
    {schemaVersion:'compatibility-search/v1',results:[{scope:full}]},
    {schemaVersion:'capability-matrix/v1',columns:[{scope:{...full,consumerRef:'other'}}]},
    {schemaVersion:'capability-matrix/v1',columns:[{scope:full}]},
  ];
  let n=0;
  const tools=createRegistryTools({scope,token,fetcher:async()=>Response.json(bodies[n++])});
  assert.equal((await tools.call('registry_search',{required:['output.text']})).content[0].text,'invalid_registry_response');
  assert.equal((await tools.call('registry_search',{required:['output.text']})).content[0].text,'scope_mismatch');
  assert.equal((await tools.call('registry_search',{required:['output.text']})).isError,undefined);
  assert.equal((await tools.call('registry_compare',{capabilityIds:['output.text']})).content[0].text,'scope_mismatch');
  assert.equal((await tools.call('registry_compare',{capabilityIds:['output.text']})).isError,undefined);
});
test('configuration and response version fail closed',async()=>{
  assert.throws(()=>createRegistryTools({scope,token:'short'}));
  const tools=createRegistryTools({scope,token,fetcher:async()=>Response.json({schemaVersion:'wrong'})});
  assert.equal((await tools.call('registry_search',{required:['output.text']})).isError,true);
});
