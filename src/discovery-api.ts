import { createServer } from 'node:http';
import { timingSafeEqual, createHash } from 'node:crypto';
import { runDiscovery, discoveryProfile, type DiscoveryAdapter, type DiscoveryScope } from './discovery.ts';
import { makeSnapshot, opaqueRef } from './snapshot.ts';
import { resolveSnapshots } from './resolve-snapshots.ts';
import type { SnapshotStore } from './snapshot-store.ts';

export interface DiscoverySource {
  id: string;
  adapter: DiscoveryAdapter;
  scope: DiscoveryScope;
  ttlMs: number;
}
export function createDiscoveryApi(store: SnapshotStore, configured: DiscoverySource[], token: string) {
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
  const busy = new Set<string>();
  const server = createServer(async (req,res) => {
    const send=(status:number,body:unknown)=>{
      if (res.destroyed || res.writableEnded) return;
      res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});
      res.end(JSON.stringify(body));
    };
    if (req.socket.remoteAddress !== '127.0.0.1' || req.headers.origin ||
      !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host??'')) return send(403,{error:'local_only'});
    if (typeof req.headers.authorization !== 'string' ||
      !timingSafeEqual(hash(req.headers.authorization),expected)) return send(401,{error:'unauthorized'});
    if (req.headers['transfer-encoding'] || (req.headers['content-length'] && req.headers['content-length']!=='0')) {
      res.setHeader('connection','close'); return send(400,{error:'body_not_allowed'});
    }
    const path=req.url??'/';
    if (req.method==='GET' && path==='/v1/discovery/sources')
      return send(200,[...sources.values()].map(s=>({id:s.id,adapterId:s.adapter.id,scope:s.scope,refreshing:busy.has(s.scopeKey)})));
    const route=/^\/v1\/discovery\/sources\/([A-Za-z0-9._~-]+)(\/refresh)?$/.exec(path);
    if (!route) return send(404,{error:'not_found'});
    const source=sources.get(route[1]); if (!source) return send(404,{error:'not_found'});
    try {
      if (req.method==='GET' && !route[2])
        return send(200,resolveSnapshots(store.latest(source.scopeKey),source.id));
      if (req.method!=='POST' || !route[2]) return send(405,{error:'method_not_allowed'});
      if (busy.has(source.scopeKey) || busy.size>=4) return send(409,{error:'refresh_busy'});
      busy.add(source.scopeKey);
      const controller=new AbortController();
      const abort=()=>controller.abort();
      res.once('close',abort);
      try {
        const result=await runDiscovery(source.adapter,source.scope,source.id,{signal:controller.signal});
        if (controller.signal.aborted || result.status==='aborted') return;
        // A failed refresh supersedes this adapter's older claims, without granting anything.
        const at=new Date().toISOString();
        const profile=result.status==='ok'?result.profile:
          discoveryProfile(source.adapter.id,source.scope,source.id,{},at);
        const snapshot=store.append({schemaVersion:'discovery-snapshot/v1',adapterId:source.adapter.id,profile,
          expiresAt:new Date(Date.parse(profile.observedAt)+source.ttlMs).toISOString(),resources:[]}).snapshot;
        return send(result.status==='ok'?200:503,{status:result.status,snapshotId:snapshot.snapshotId});
      } finally { res.removeListener('close',abort); busy.delete(source.scopeKey); }
    } catch { return send(500,{error:'discovery_store_error'}); }
  });
  server.requestTimeout=10000;
  server.headersTimeout=5000;
  server.setTimeout(15000,socket=>socket.destroy());
  return server;
}
