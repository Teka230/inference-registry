import { createDiscoveryApi, modelsDevAdapter, openSnapshotStore } from '../src/index.ts';
import { readFileSync } from 'node:fs';

const token=process.env.IR_MCP_TOKEN??'';
const port=Number(process.env.IR_MCP_PORT??'8789');
if(!Number.isInteger(port)||port<1||port>65535||Buffer.byteLength(token)<32)throw new Error('configure demo port and token');
const scope={...JSON.parse(readFileSync(new URL('./unqualified.profile.json',import.meta.url),'utf8')).scope,
  engineId:'fixture',connectorId:'catalog',providerId:'fixture',modelId:'demo-model'};
const adapter=modelsDevAdapter({fixture:{models:{'demo-model':{modalities:{input:['text'],output:['text']},
  limit:{context:16384,output:2048}}}}});
const store=openSnapshotStore(':memory:');
const server=createDiscoveryApi(store,[{id:'demo',adapter,scope,ttlMs:60000}],token);
server.listen(port,'127.0.0.1',()=>process.stderr.write('Synthetic catalog ready on loopback; explicitly refresh demo.\n'));
