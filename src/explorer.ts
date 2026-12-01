import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createExplorerServer } from './explorer-server.ts';

export function explorerAssets(options: {demo?:boolean} = {}) {
  const assets=Object.fromEntries([
    ['/','index.html','text/html'],
    ['/app.js','app.js','text/javascript'],
    ['/style.css','style.css','text/css']
  ].map(([route,file,mime])=>[route,{body:readFileSync(new URL('../explorer/'+file,import.meta.url),'utf8'),contentType:mime+'; charset=utf-8'}]));
  if(options.demo) assets['/'].body=assets['/'].body.replace('CAPABILITY EXPLORER · ALPHA','SYNTHETIC DEMO · NO LIVE PROVIDERS');
  return assets;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const port=Number(process.env.IR_EXPLORER_PORT??'8790');
    if(!Number.isInteger(port)||port<1||port>65535)throw new Error('invalid port');
    const server=createExplorerServer({port:Number(process.env.IR_MCP_PORT??'8789'),
      token:process.env.IR_MCP_TOKEN??'',scope:JSON.parse(process.env.IR_MCP_SCOPE??'null')},explorerAssets());
    server.listen(port,'127.0.0.1',()=>console.log('Explorer: http://127.0.0.1:'+port));
    server.on('error',()=>{process.stderr.write('Explorer listen failed\n');process.exitCode=1;});
  }catch{process.stderr.write('Explorer configuration failed\n');process.exitCode=1;}
}
