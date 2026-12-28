import {formatRouteDistance,routeDistancePoint} from './route-distance.mjs';

export const routeDistanceEnabled=import.meta.env.PUBLIC_DZ_ROUTE_DISTANCE==='true';

type Point=number[] | undefined;
type Copy=Record<string,string>;
const requests=new Map<string,Promise<number | null>>();

function distanceBetween(pickup:number[],delivery:number[]) {
 const body=JSON.stringify({pickup,delivery});
 const pending=requests.get(body);
 if(pending) return pending;
 const result=fetch('/api/route-distance',{method:'POST',headers:{'Content-Type':'application/json'},body})
  .then(async response=>{
   if(!response.ok) return null;
   const data=await response.json();
   return typeof data.meters==='number' && Number.isFinite(data.meters) && data.meters>0 ? data.meters : null;
  }).catch(()=>null);
 requests.set(body,result);
 void result.then(meters=>{if(meters===null) requests.delete(body);});
 return result;
}

export function showRouteDistance(nodes:HTMLElement[],copy:Copy) {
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
  const key=JSON.stringify([pickup,delivery,complete]);
  if(active===key) return;
  active=key;
  clearTimeout(timer);
  if(!pickup || !delivery) return render(complete ? copy.routeDistanceUnavailable : '');
  if(pickup[0]===delivery[0] && pickup[1]===delivery[1]) return render(copy.routeDistanceLocal);
  render(copy.routeDistanceLoading);
  timer=setTimeout(async()=>{
   const meters=await distanceBetween(pickup,delivery);
   if(active!==key) return;
   if(meters===null) return render(copy.routeDistanceUnavailable);
   const distance=formatRouteDistance(meters,document.documentElement.lang);
   render(copy.routeDistance.replace('{distance}',distance),true);
  },350);
 };
}
