import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { makeRegistry, match, taxonomy, profileSchema, type Registry } from './core.ts';

export function createApi(registry: Registry) {
  return createServer(async (req,res) => {
    const send=(status:number,body:unknown)=>{res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});res.end(JSON.stringify(body));};
    // Local, single-trust-domain alpha. The peer must be IPv4 loopback even if a caller binds wider.
    if(req.socket.remoteAddress!=='127.0.0.1' || req.headers.origin || req.headers['sec-fetch-site']==='cross-site' ||
      !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host??'')) return send(403,{error:'local_only'});
    try {
      const path=new URL(req.url??'/', 'http://127.0.0.1').pathname;
      if(req.method==='GET'&&path==='/health') return send(200,{status:'ok',mode:'read-only'});
      if(req.method==='GET'&&path==='/v1/taxonomy') return send(200,taxonomy);
      if(req.method==='GET'&&path==='/v1/schema/profile') return send(200,profileSchema);
      if(req.method==='GET'&&path==='/v1/profiles') return send(200,registry.profiles());
      if(req.method==='GET'&&path.startsWith('/v1/profiles/')) {const p=registry.get(decodeURIComponent(path.slice(13)));return send(p?200:404,p??{error:'not_found'});}
      if(req.method==='POST'&&path==='/v1/match') {
        if(!req.headers['content-type']?.startsWith('application/json')) return send(415,{error:'json_required'});
        const chunks:Buffer[]=[];let size=0;
        for await(const chunk of req){ size+=chunk.length;if(size>65536){send(413,{error:'body_too_large'});return;}chunks.push(chunk); }
        return send(200,match(registry,JSON.parse(Buffer.concat(chunks).toString('utf8'))));
      }
      return send(404,{error:'not_found'});
    } catch { if(!res.headersSent) send(400,{error:'invalid_request'}); }
  }).setTimeout(5000, socket=>socket.destroy());
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const path=process.env.INFERENCE_REGISTRY_PROFILES;
  const data=path?JSON.parse(readFileSync(path,'utf8')):[];
  const registry=makeRegistry(data);
  const port=Number(process.env.PORT??'8788');
  if(!Number.isInteger(port)||port<1||port>65535) throw new Error('invalid PORT');
  createApi(registry).listen(port,'127.0.0.1',()=>console.log(`Inference Registry: http://127.0.0.1:${port}`));
}
