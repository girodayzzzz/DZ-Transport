import outlines from './marketplace-europe.json';
import gazetteer from './marketplace-places.json';

// Natural Earth 1:110m boundaries. Markers represent approximate country centres.
const centres:Record<string,[number,number]>={
 SI:[14.8,46.1],AT:[14.2,47.6],DE:[10.4,51.1],IT:[12.5,42.5],HR:[16.4,45.2],
 HU:[19.4,47.1],FR:[2.3,46.6],NL:[5.4,52.2],BE:[4.6,50.6],CH:[8.2,46.8],
 GB:[-2.7,54.5],PL:[19.4,52.1],CZ:[15.5,49.8],SK:[19.3,48.7]
};
const places:Record<string,{name:string;lon:number;lat:number}>=gazetteer;
export const placeName=(id?:string|null)=>id ? places[id]?.name : undefined;
export const countryPlaces=(country:string):[string,string][]=>Object.entries(places)
 .filter(([id])=>id.startsWith(country+'-')).map(([id,{name}])=>[id,name] as [string,string])
 .sort((a,b)=>a[1].localeCompare(b[1]));
export type MapRoute={origin:string;destination:string;pickup?:string;delivery?:string};

function location(country:string,id?:string) {
 const place=id && places[id];
 return place ? [place.lon,place.lat] : centres[country];
}

export function nearbyPlace(country: string, place: string | undefined, search: string, radiusKm: number) {
 const destination=place && places[place];
 if(!destination) return false;
 const radians=(degrees:number)=>degrees*Math.PI/180;
 const matches=Object.entries(places).filter(([id,data])=>id.startsWith(country+'-') && placeSearchKey(data.name)===search);
 return matches.some(([,candidate])=>{
  const latitude=radians(destination.lat-candidate.lat);
  const longitude=radians(destination.lon-candidate.lon);
  const distance=Math.sin(latitude/2)**2 + Math.cos(radians(destination.lat))*Math.cos(radians(candidate.lat))*Math.sin(longitude/2)**2;
  return 12742*Math.asin(Math.min(1,Math.sqrt(distance)))<=radiusKm;
 });
}

export const placeSearchKey=(value:string)=>value.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu,'');

export function drawTransportMap(canvas:HTMLCanvasElement,routes:MapRoute[],selected?:MapRoute) {
 const ctx=canvas.getContext('2d');
 if(!ctx) return;
 const point=([lon,lat]:number[])=>[(lon+12)/44*canvas.width,(61-lat)/26*canvas.height] as const;
 ctx.fillStyle='#e5eff7';
 ctx.fillRect(0,0,canvas.width,canvas.height);
 ctx.fillStyle='#f8fafc';
 ctx.strokeStyle='#a6bacb';
 ctx.lineWidth=1;
 for(const polygon of outlines) {
  ctx.beginPath();
  for(const [index,coordinate] of polygon.entries()) {
   const [x,y]=point(coordinate);
   if(index===0) ctx.moveTo(x,y);
   else ctx.lineTo(x,y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
 }
 const route=(item:MapRoute,active:boolean)=>{
  const pickup=location(item.origin,item.pickup);
  const delivery=location(item.destination,item.delivery);
  if(!pickup || !delivery) return;
  const from=point(pickup);
  const to=point(delivery);
  const same=pickup[0]===delivery[0] && pickup[1]===delivery[1];
  ctx.strokeStyle=active?'#a24a00':'#205d83';
  ctx.globalAlpha=active?1:.35;
  ctx.lineWidth=active?4:2;
  ctx.beginPath();
  ctx.moveTo(...from);
  if(same) ctx.bezierCurveTo(from[0]+35,from[1]-36,from[0]-35,from[1]-36,...from);
  else ctx.quadraticCurveTo((from[0]+to[0])/2,(from[1]+to[1])/2-16,...to);
  ctx.stroke();
  for(const [index,[x,y]] of [from,to].entries()) {
   if(same && index===1) continue;
   ctx.fillStyle=active?(index===0?'#14263d':'#a24a00'):'#205d83';
   ctx.beginPath();
   ctx.arc(x,y,active?12:4,0,Math.PI*2);
   ctx.fill();
   if(active) {
    ctx.fillStyle='#fff';
    ctx.font='bold 12px system-ui';
    ctx.textAlign='center';
    ctx.textBaseline='middle';
    ctx.fillText(same?'A/B':index===0?'A':'B',x,y);
   }
  }
  ctx.globalAlpha=1;
 };
 for(const item of routes) route(item,false);
 if(selected) route(selected,true);
}
