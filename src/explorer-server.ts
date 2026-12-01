import { createServer } from 'node:http';
import { createRegistryTools } from './mcp-tools.ts';
import { taxonomy } from './core.ts';

export interface ExplorerAsset { body: string; contentType: string }
export function createExplorerServer(options: Parameters<typeof createRegistryTools>[0],
  assets: Readonly<Record<string,ExplorerAsset>>) {
  const tools=createRegistryTools(options);
  const routes=new Map(Object.entries(assets).filter(([path])=>['/','/app.js','/style.css'].includes(path)));
  const server=createServer(async(req,res)=>{
    const send=(status:number,body:string,contentType='application/json; charset=utf-8')=>{
      if(res.destroyed||res.writableEnded)return;
      res.writeHead(status,{'content-type':contentType,'cache-control':'no-store',
        'x-content-type-options':'nosniff','x-frame-options':'DENY','referrer-policy':'no-referrer',
        'content-security-policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"});
      res.end(body);
    };
    const json=(status:number,body:unknown)=>send(status,JSON.stringify(body));
    const host='127.0.0.1:'+req.socket.localPort;
    const origin='http://'+host;
    if(req.socket.remoteAddress!=='127.0.0.1'||req.headers.host!==host||
       (req.headers.origin!==undefined&&req.headers.origin!==origin)||
       req.headers['sec-fetch-site']==='cross-site')return json(403,{error:'local_only'});
    const path=req.url??'/';
    if(req.method==='GET'){
      if(path==='/api/taxonomy')return json(200,taxonomy);
      const asset=routes.get(path);
      if(asset)return send(200,asset.body,asset.contentType);
    }
    if(req.method!=='POST'||!['/api/compare','/api/search'].includes(path))return json(404,{error:'not_found'});
    if(req.headers.origin!==origin||req.headers['x-ir-explorer']!=='1')return json(403,{error:'same_origin_required'});
    if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']??''))return json(415,{error:'json_required'});
    try {
      const chunks:Buffer[]=[];let size=0;
      for await(const chunk of req){
        size+=chunk.length;
        if(size>65536){res.setHeader('connection','close');return json(413,{error:'body_too_large'});}
        chunks.push(chunk);
      }
      const args=JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const result=await tools.call(path==='/api/compare'?'registry_compare':'registry_search',args);
      if(result.isError)return json(400,{error:result.content[0]?.text??'catalog_error'});
      if(!result.structuredContent)return json(502,{error:'catalog_response_missing'});
      return json(200,result.structuredContent);
    } catch {return json(400,{error:'invalid_request'});}
  });
  server.requestTimeout=10000;
  server.headersTimeout=5000;
  server.setTimeout(15000,socket=>socket.destroy());
  return server;
}
