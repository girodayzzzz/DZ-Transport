import type {RoadPath} from './route-distance.mjs';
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

type Coordinate=[number,number];

function mapBackground(ctx:CanvasRenderingContext2D,project:(location:Coordinate)=>Coordinate) {
 const {width,height}=ctx.canvas;
 ctx.fillStyle='#e5eff7';
 ctx.fillRect(0,0,width,height);
 ctx.fillStyle='#f8fafc';
 ctx.strokeStyle='#a6bacb';
 ctx.lineWidth=1;
 for(const polygon of outlines) {
  ctx.beginPath();
  for(const [index,coordinate] of polygon.entries()) {
   const [x,y]=project(coordinate as Coordinate);
   if(index===0) ctx.moveTo(x,y);
   else ctx.lineTo(x,y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
 }
}

// GeoNames populated-place centroids, rounded for the inquiry map.
const inquiryTownCentres:Record<string,Coordinate>={
 'SI-maribor':[15.646,46.556], // https://www.geonames.org/3195506/
 'SI-murska sobota':[16.166,46.663] // https://www.geonames.org/3194648/
};

export function approximateTown(country:string,town:string):Coordinate | undefined {
 const name=placeSearchKey(town);
 if(!country || !name) return;
 const matches=Object.entries(places).filter(([id,data])=>id.startsWith(country+'-') && placeSearchKey(data.name)===name);
 if(!matches.length) return inquiryTownCentres[country+'-'+name];
 if(matches.length!==1) return;
 const [,place]=matches[0];
 return [place.lon,place.lat];
}

export function drawInquiryMap(canvas:HTMLCanvasElement,pickup?:Coordinate,delivery?:Coordinate,path?:RoadPath | null) {
 const stops=[pickup,delivery].filter((point):point is Coordinate=>Boolean(point));
 const ctx=stops.length ? canvas.getContext('2d') : null;
 if(!ctx) return false;
 const bounds=path ? [...stops,...path.flat()] : stops;
 const longitudes=bounds.map(([longitude])=>longitude);
 const latitudes=bounds.map(([,latitude])=>latitude);
 const centre=[(Math.min(...longitudes)+Math.max(...longitudes))/2,(Math.min(...latitudes)+Math.max(...latitudes))/2];
 const span=Math.max(path ? .08 : 2.4,(Math.max(...longitudes)-Math.min(...longitudes))*1.45,
  (Math.max(...latitudes)-Math.min(...latitudes))*1.45*canvas.width/canvas.height);
 const scale=canvas.width/span;
 const project=([lon,lat]:Coordinate):Coordinate=>[canvas.width/2+(lon-centre[0])*scale,canvas.height/2-(lat-centre[1])*scale];
 mapBackground(ctx,project);
 const shared=pickup && delivery && pickup.every((coordinate,index)=>coordinate===delivery[index]);
 if(path) {
  ctx.strokeStyle='#205d83';
  ctx.lineWidth=4;
  ctx.lineJoin='round';
  ctx.lineCap='round';
  ctx.beginPath();
  for(const [first,...rest] of path) {
   ctx.moveTo(...project(first));
   for(const point of rest) ctx.lineTo(...project(point));
  }
  ctx.stroke();
 } else if(path===undefined && pickup && delivery && !shared) {
  ctx.beginPath();
  ctx.setLineDash([9,8]);
  ctx.strokeStyle='#a24a00';
  ctx.lineWidth=3;
  ctx.moveTo(...project(pickup));
  ctx.lineTo(...project(delivery));
  ctx.stroke();
  ctx.setLineDash([]);
 }
 for(const [index,stop] of [pickup,delivery].entries()) {
  if(!stop || shared && index===1) continue;
  const [x,y]=project(stop);
  ctx.fillStyle=index===0?'#14263d':'#a24a00';
  ctx.beginPath();
  ctx.arc(x,y,shared?22:17,0,Math.PI*2);
  ctx.fill();
  ctx.fillStyle='white';
  ctx.font='bold 16px system-ui';
  ctx.textAlign='center';
  ctx.textBaseline='middle';
  ctx.fillText(shared?'A/B':index===0?'A':'B',x,y);
 }
 return true;
}

export function drawTransportMap(canvas:HTMLCanvasElement,routes:MapRoute[],selected?:MapRoute) {
 const ctx=canvas.getContext('2d');
 if(!ctx) return;
 const point=([lon,lat]:number[]):Coordinate=>[(lon+12)/44*canvas.width,(61-lat)/26*canvas.height];
 mapBackground(ctx,point);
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
