import {routeDistancePoint} from '../../src/lib/route-distance.mjs';

const reply=(status,body)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});

export async function onRequestPost({request,env,waitUntil}) {
 if(request.headers.get('Origin')!==new URL(request.url).origin) return reply(403,{error:'origin'});
 const key=env.DZ_GEOAPIFY_ROUTING_KEY?.trim();
 if(!key) return reply(503,{error:'unavailable',code:'routing_not_configured'});
 const size=Number(request.headers.get('Content-Length'));
 if(size>256 || !/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type') ?? ''))
  return reply(400,{error:'input'});
 let input;
 try {
  const serialized=await request.text();
  if(serialized.length>256) return reply(400,{error:'input'});
  input=JSON.parse(serialized);
 } catch {
  return reply(400,{error:'input'});
 }
 const pickup=routeDistancePoint(input?.pickup);
 const delivery=routeDistancePoint(input?.delivery);
 if(!pickup || !delivery || Object.keys(input).length!==2) return reply(400,{error:'input'});
 if(pickup[0]===delivery[0] && pickup[1]===delivery[1]) return reply(200,{meters:0});
 const waypoints=[pickup,delivery].map(point=>'lonlat:'+point.join(',')).join('|');
 const cacheUrl=new URL('/api/route-distance',request.url);
 cacheUrl.searchParams.set('points',waypoints);
 cacheUrl.searchParams.set('profile','drive-v1');
 const cache=globalThis.caches?.default;
 try {
  const saved=await cache?.match(cacheUrl.href);
  if(saved) return reply(200,await saved.json());
 } catch {
  // Routing can still work when the edge cache is unavailable.
 }
 const upstream=new URL('https://api.geoapify.com/v1/routing');
 upstream.search=new URLSearchParams({waypoints,mode:'drive',units:'metric',apiKey:key}).toString();
 let distance;
 try {
  const response=await fetch(upstream,{signal:AbortSignal.timeout(6000),redirect:'error'});
  if(!response.ok) return reply(503,{error:'unavailable',code:
   response.status===401 || response.status===403 ? 'routing_key_rejected' :
   response.status===429 ? 'routing_rate_limited' : 'routing_provider_unavailable'});
  const data=await response.json();
  distance=data.features?.[0]?.properties?.distance;
 } catch {
  return reply(503,{error:'unavailable',code:'routing_provider_unavailable'});
 }
 if(!Number.isFinite(distance) || distance<=0) return reply(503,{error:'unavailable',code:'routing_no_route'});
 const result={meters:Math.round(distance)};
 if(cache) waitUntil(cache.put(cacheUrl.href,Response.json(result,{headers:{'Cache-Control':'public, max-age=86400'}})).catch(()=>{}));
 return reply(200,result);
}
