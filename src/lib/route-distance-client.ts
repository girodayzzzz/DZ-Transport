import {formatDriveTime,formatRouteDistance,roadPath,routeDistancePoint,type RoadPath,type RoutePoint} from './route-distance.mjs';

export const routeDistanceEnabled=import.meta.env.PUBLIC_DZ_ROUTE_DISTANCE==='true';

type Point=RoutePoint | undefined;
type Copy=Record<string,string>;
type Estimate={meters:number;seconds?:number;path?:RoadPath};
export type RoutePreview=(start:Point,end:Point,path?:RoadPath,unavailable?:boolean)=>void;
const requests=new Map<string,Promise<Estimate | null>>();

function distanceBetween(pickup:number[],delivery:number[]) {
 const body=JSON.stringify({pickup,delivery});
 const pending=requests.get(body);
 if(pending) return pending;
 const result=fetch('/api/route-distance',{method:'POST',headers:{'Content-Type':'application/json'},body})
  .then(async response=>{
   if(!response.ok) return null;
   const data=await response.json();
   if(typeof data?.meters!=='number' || !Number.isFinite(data.meters) || data.meters<=0) return null;
   return {meters:data.meters,seconds:Number.isFinite(data.seconds) && data.seconds>0 ? data.seconds : undefined,path:roadPath(data.path)};
  }).catch(()=>null);
 if(requests.size>=64) requests.delete(requests.keys().next().value!);
 requests.set(body,result);
 void result.then(estimate=>{if(estimate===null && requests.get(body)===result) requests.delete(body);});
 return result;
}

export function showRouteDistance(nodes:HTMLElement[],copy:Copy,preview?:RoutePreview) {
 let active:string|undefined;
 let timer:ReturnType<typeof setTimeout>;
 function render(text:string,credit=false) {
  for(const node of nodes) {
   node.hidden=!text;
   node.replaceChildren(document.createTextNode(text));
   if(!credit) continue;
   const note=document.createElement('small');
   const attribution=document.createElement('a');
   attribution.href='https://www.geoapify.com/';
   attribution.textContent='Geoapify';
   const dataSource=document.createElement('a');
   dataSource.href='https://www.openstreetmap.org/copyright';
   dataSource.textContent='© OpenStreetMap';
   note.append(copy.routeDistanceNote+' ',attribution,' · ',dataSource);
   node.append(note);
  }
 }
 return (start:Point,end:Point,complete:boolean)=>{
  if(!routeDistanceEnabled || !nodes.length) return;
  const pickup=routeDistancePoint(start),delivery=routeDistancePoint(end);
  const key=JSON.stringify([start,end,complete]);
  if(active===key) return;
  active=key;
  clearTimeout(timer);
  preview?.(start,end,undefined,complete && (!pickup || !delivery));
  if(!pickup || !delivery) return render(complete ? copy.routeDistanceUnavailable : '');
  if(pickup[0]===delivery[0] && pickup[1]===delivery[1]) return render(copy.routeDistanceLocal);
  render(copy.routeDistanceLoading);
  timer=setTimeout(async()=>{
   const estimate=await distanceBetween(pickup,delivery);
   if(active!==key) return;
   preview?.(start,end,estimate?.path,!estimate?.path);
   if(!estimate) return render(copy.routeDistanceUnavailable);
   const locale=document.documentElement.lang;
   const distance=copy.routeDistance.replace('{distance}',formatRouteDistance(estimate.meters,locale));
   const time=estimate.seconds ? copy.routeDriveTime.replace('{time}',formatDriveTime(estimate.seconds,locale)) : '';
   render([distance,time].filter(Boolean).join(' · '),true);
  },350);
 };
}
