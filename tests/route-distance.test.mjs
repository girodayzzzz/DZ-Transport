import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {onRequestPost} from '../functions/api/route-distance.js';
import {formatDriveTime,formatRouteDistance,roadPath,routeDistancePoint} from '../src/lib/route-distance.mjs';

const origin='https://dz-transport.test';
const build=(body,from=origin,env={DZ_GEOAPIFY_ROUTING_KEY:'fixture'})=>({
 request:new Request(origin+'/api/route-distance',{method:'POST',
  headers:{Origin:from,'Content-Type':'application/json'},body:JSON.stringify(body)}),
 env,waitUntil(){}
});
const valid={pickup:[14.50513,46.0512],delivery:[13.40503,52.5197]};

test('routing sends only approximate coordinates and returns a road path, distance and time',async t=>{
 const fetch=t.mock.method(globalThis,'fetch',async url=>{
  assert.equal(url.origin,'https://api.geoapify.com');
  assert.equal(url.searchParams.get('waypoints'),'lonlat:14.505,46.051|lonlat:13.405,52.52');
  assert.equal(url.searchParams.get('mode'),'drive');
  assert.equal(url.searchParams.get('units'),'metric');
  return Response.json({features:[{properties:{distance:997850.7,time:36001.4},
   geometry:{type:'MultiLineString',coordinates:[[[14.50513,46.0512],[13.88,47.02],[13.40503,52.5197]]]}}]});
 });
 const result=await onRequestPost(build(valid));
 assert.equal(result.status,200);
 assert.deepEqual(await result.json(),{meters:997851,seconds:36002,
  path:[[[14.50513,46.0512],[13.88,47.02],[13.40503,52.5197]]]});
 assert.equal(fetch.mock.callCount(),1);
});

test('missing configuration, invalid points, foreign origins and failed routes never fake a distance',async t=>{
 const fetch=t.mock.method(globalThis,'fetch',async()=>Response.json({features:[]}));
 const unconfigured=await onRequestPost(build(valid,origin,{}));
 assert.equal(unconfigured.status,503);
 assert.deepEqual(await unconfigured.json(),{error:'unavailable',code:'routing_not_configured'});
 assert.equal((await onRequestPost(build(valid,'https://elsewhere.test'))).status,403);
 assert.equal((await onRequestPost(build({...valid,address:'Private 12'}))).status,400);
 assert.equal((await onRequestPost(build({...valid,pickup:[14.5,91]}))).status,400);
 assert.equal(fetch.mock.callCount(),0);
 assert.equal((await onRequestPost(build(valid))).status,503);
 assert.equal(fetch.mock.callCount(),1);
});

test('both views use the same point precision and localized kilometer unit',()=>{
 assert.deepEqual(routeDistancePoint(valid.pickup),[14.505,46.051]);
 assert.match(formatRouteDistance(1550,'sl'),/^1,6\s+km$/);
 assert.match(formatRouteDistance(1550,'de'),/^1,6\s+km$/);
 assert.match(formatRouteDistance(1550,'en'),/^1\.6\s+km$/);
 assert.equal(formatDriveTime(5400,'en'),'1 hr 30 min');
});

test('Cloudflare dispatches route-distance POST requests to the Function',async()=>{
 const manifest=JSON.parse(await readFile(new URL('../public/_routes.json',import.meta.url),'utf8'));
 assert.ok(manifest.include.includes('/api/route-distance'));
 assert.ok(!manifest.exclude.includes('/api/route-distance'));
});

test('routing reports limits and key rejection without returning provider details',async t=>{
 let upstream=403;
 t.mock.method(globalThis,'fetch',async()=>new Response('private provider response',{status:upstream}));
 for(const [status,code] of [[403,'routing_key_rejected'],[429,'routing_rate_limited']]) {
  upstream=status;
  const response=await onRequestPost(build(valid));
  assert.equal(response.status,503);
  assert.deepEqual(await response.json(),{error:'unavailable',code});
 }
});

test('road paths cap point counts, retain segment endpoints and reject invalid coordinates',()=>{
 const dense=Array.from({length:4000},(_,index)=>[13+index/10000,45+index/10000]);
 const short=[[12,45],[11,44]];
 const shape=roadPath([dense,short]);
 assert.ok(shape.flat().length<=1505);
 assert.deepEqual(shape[0][0],dense[0]);
 assert.deepEqual(shape[0].at(-1),dense.at(-1));
 assert.deepEqual(shape[1],short);
 assert.equal(roadPath([[[13,46],[180.1,46]]]),undefined);
});
