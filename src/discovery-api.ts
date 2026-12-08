import { createServer } from 'node:http';
import { timingSafeEqual, createHash, randomBytes } from 'node:crypto';
import { runDiscovery, discoveryProfile, type DiscoveryAdapter, type DiscoveryScope } from './discovery.ts';
import { makeSnapshot, opaqueRef } from './snapshot.ts';
import { resolveSnapshots } from './resolve-snapshots.ts';
import type { SnapshotStore } from './snapshot-store.ts';
import { compareCatalog, discoveryEntry, trustedEntry, type CatalogEntry } from './capability-matrix.ts';
import { searchCatalog } from './compatibility-search.ts';

export interface DiscoverySource {
  id: string;
  adapter: DiscoveryAdapter;
  scope: DiscoveryScope;
  ttlMs: number;
}
export function createDiscoveryApi(store: SnapshotStore, configured: DiscoverySource[], token: string, options: {trustedProfiles?: readonly unknown[]} = {}) {
  if (typeof token !== 'string' || Buffer.byteLength(token) < 32) throw new Error('discovery token too short');
  const hash = (s: string) => createHash('sha256').update(s).digest();
  const expected = hash('Bearer '+token);
  const sources = new Map<string,DiscoverySource & {scopeKey:string}>();
  const bindings = new Set<string>();
  for (const raw of configured) {
    const source = {...raw,scope:structuredClone(raw.scope)};
    if (!opaqueRef(source.id) || !/^[A-Za-z0-9._~-]+$/.test(source.id) || !opaqueRef(source.adapter.id) || sources.has(source.id) ||
        !Number.isSafeInteger(source.ttlMs) || source.ttlMs < 1000 || source.ttlMs > 86400000)
      throw new Error('invalid configured source');
    const at = new Date().toISOString();
    const scopeKey = makeSnapshot({schemaVersion:'discovery-snapshot/v1',adapterId:source.adapter.id,
      profile:discoveryProfile(source.adapter.id,source.scope,source.id,{},at),
      expiresAt:new Date(Date.parse(at)+source.ttlMs).toISOString(),resources:[]}).scopeKey;
    const binding = scopeKey + ':' + source.adapter.id;
    if (bindings.has(binding)) throw new Error('duplicate scope adapter binding');
    bindings.add(binding);
    sources.set(source.id,{...source,scopeKey});
  }
  const trusted = (options.trustedProfiles??[]).map(trustedEntry);
  const knownIds = new Set(sources.keys());
  for (const entry of trusted) {
    if (knownIds.has(entry.profile.id)) throw new Error('duplicate catalog profile ID');
    knownIds.add(entry.profile.id);
  }
  const claimOwner = randomBytes(16).toString('hex');
  const server = createServer(async (req,res) => {
    const send=(status:number,body:unknown)=>{
      if (res.destroyed || res.writableEnded) return;
      res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});
      res.end(JSON.stringify(body));
    };
    if (req.socket.remoteAddress !== '127.0.0.1' || req.headers.origin || req.headers['sec-fetch-site']==='cross-site' ||
      !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host??'')) return send(403,{error:'local_only'});
    if (typeof req.headers.authorization !== 'string' ||
      !timingSafeEqual(hash(req.headers.authorization),expected)) return send(401,{error:'unauthorized'});
    const path=req.url??'/';
    if (req.method==='POST' && ['/v1/catalog/compare','/v1/catalog/search'].includes(path)) {
      if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']??'')) return send(415,{error:'json_required'});
      let request: any;
      try {
        const chunks: Buffer[]=[];let size=0;
        for await(const chunk of req) {
          size+=chunk.length;
          if(size>65536) {res.setHeader('connection','close');return send(413,{error:'body_too_large'});}
          chunks.push(chunk);
        }
        request=JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {return send(400,{error:'invalid_request'});}
      const operation=path.endsWith('/compare')?compareCatalog:searchCatalog;
      const now=Date.now();
      try {operation([],request,now);} catch {return send(400,{error:'invalid_request'});}
      try {
        const scope={accountRef:null,sessionRef:null,...request.scope};
        const within=(candidate: Record<string,any>)=>Object.entries(scope).every(([k,v])=>candidate[k]===v);
        const selected=(id:string)=>request.profileIds===undefined||request.profileIds.includes(id);
        const entries: CatalogEntry[]=trusted.filter(e=>within(e.profile.scope)&&selected(e.profile.id));
        for(const source of sources.values()) {
          if(!within(source.scope)||!selected(source.id)) continue;
          const view=resolveSnapshots(store.latest(source.scopeKey,now),source.id,now);
          entries.push(discoveryEntry(view??{profile:discoveryProfile(source.adapter.id,source.scope,source.id,{},new Date(now).toISOString()),
            resources:[],conflicts:[],snapshotIds:[],staleOrSuperseded:[]}));
        }
        if(entries.length>128) return send(400,{error:'too_many_profiles'});
        return send(200,operation(entries,request,now));
      } catch {return send(500,{error:'catalog_read_failed'});}
    }
    if (req.headers['transfer-encoding'] || (req.headers['content-length'] && req.headers['content-length']!=='0')) {
      res.setHeader('connection','close'); return send(400,{error:'body_not_allowed'});
    }
    if (req.method==='GET' && path==='/v1/discovery/sources')
      return send(200,[...sources.values()].map(s=>({id:s.id,adapterId:s.adapter.id,scope:s.scope,refreshing:store.refreshClaimed(s.scopeKey)})));
    const route=/^\/v1\/discovery\/sources\/([A-Za-z0-9._~-]+)(\/refresh)?$/.exec(path);
    if (!route) return send(404,{error:'not_found'});
    const source=sources.get(route[1]); if (!source) return send(404,{error:'not_found'});
    try {
      if (req.method==='GET' && !route[2])
        return send(200,resolveSnapshots(store.latest(source.scopeKey),source.id));
      if (req.method!=='POST' || !route[2]) return send(405,{error:'method_not_allowed'});
      let claimed=false;
      const controller=new AbortController();
      const abort=()=>controller.abort();
      res.once('close',abort);
      try {
        if (!store.claimRefresh(source.scopeKey,claimOwner,15000)) return send(409,{error:'refresh_busy'});
        claimed=true;
        const result=await runDiscovery(source.adapter,source.scope,source.id,{signal:controller.signal});
        if (controller.signal.aborted || result.status==='aborted') return;
        // A failed refresh supersedes this adapter's older claims, without granting anything.
        const at=new Date().toISOString();
        const profile=result.status==='ok'?result.profile:
          discoveryProfile(source.adapter.id,source.scope,source.id,{},at);
        const snapshot=store.append({schemaVersion:'discovery-snapshot/v1',adapterId:source.adapter.id,profile,
          expiresAt:new Date(Date.parse(profile.observedAt)+source.ttlMs).toISOString(),resources:result.status==='ok'?result.resources:[]}).snapshot;
        return send(result.status==='ok'?200:503,{status:result.status,snapshotId:snapshot.snapshotId});
      } finally { res.removeListener('close',abort); if (claimed) store.releaseRefresh(source.scopeKey,claimOwner); }
    } catch { return send(500,{error:'discovery_store_error'}); }
  });
  server.requestTimeout=10000;
  server.headersTimeout=5000;
  server.setTimeout(15000,socket=>socket.destroy());
  return server;
}
