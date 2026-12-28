import test from 'node:test';
import assert from 'node:assert/strict';
import {onRequestPost} from '../functions/api/route-distance.js';
import {formatRouteDistance,routeDistancePoint} from '../src/lib/route-distance.mjs';

const origin='https://dz-transport.test';
const build=(body,from=origin,env={DZ_GEOAPIFY_ROUTING_KEY:'fixture'})=>({
 request:new Request(origin+'/api/route-distance',{method:'POST',
  headers:{Origin:from,'Content-Type':'application/json'},body:JSON.stringify(body)}),
 env,waitUntil(){}
});
const valid={pickup:[14.50513,46.0512],delivery:[13.40503,52.5197]};

test('routing sends only approximate coordinates and returns distance in meters',async t=>{
 const fetch=t.mock.method(globalThis,'fetch',async url=>{
  assert.equal(url.origin,'https://api.geoapify.com');
  assert.equal(url.searchParams.get('waypoints'),'lonlat:14.505,46.051|lonlat:13.405,52.52');
  assert.equal(url.searchParams.get('mode'),'drive');
  assert.equal(url.searchParams.get('units'),'metric');
  return Response.json({features:[{properties:{distance:997850.7}}]});
 });
 const result=await onRequestPost(build(valid));
 assert.equal(result.status,200);
 assert.deepEqual(await result.json(),{meters:997851});
 assert.equal(fetch.mock.callCount(),1);
});

test('missing configuration, invalid points, foreign origins and failed routes never fake a distance',async t=>{
 const fetch=t.mock.method(globalThis,'fetch',async()=>Response.json({features:[]}));
 assert.equal((await onRequestPost(build(valid,origin,{}))).status,503);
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
});
