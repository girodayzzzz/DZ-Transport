export const routeDistanceCopy={
 routeDistance:['Okvirna cestna razdalja · {distance}','Estimated road distance · {distance}','Geschätzte Straßenentfernung · {distance}'],
 routeDistanceLoading:['Izračun cestne razdalje …','Calculating road distance…','Straßenentfernung wird berechnet…'],
 routeDistanceUnavailable:['Cestne razdalje za to relacijo ni mogoče oceniti.','A road distance estimate is unavailable for this route.','Für diese Strecke ist keine geschätzte Straßenentfernung verfügbar.'],
 routeDistanceLocal:['Prevzem in dostava sta na isti približni točki.','Pickup and delivery share the same approximate point.','Abholung und Zustellung liegen am selben ungefähren Punkt.'],
 routeDriveTime:['Okvirni čas vožnje · {time}','Estimated driving time · {time}','Geschätzte Fahrzeit · {time}'],
 roadRouteShown:['Pot po cestah med približnima točkama krajev.','Road route between approximate locality points.','Straßenroute zwischen ungefähren Ortspunkten.'],
 roadRoutePending:['Prikazani sta približni točki prevzema in dostave.','The approximate pickup and delivery points are shown.','Die ungefähren Abhol- und Zustellpunkte werden angezeigt.'],
 roadRouteMissing:['Cestne trase ni mogoče prikazati.','The road route cannot be displayed.','Die Straßenroute kann nicht angezeigt werden.'],
 routeDistanceNote:['Ocena med približnima točkama krajev po cestah za osebni avto.','Estimate between approximate locality points using a car route.','Schätzung zwischen ungefähren Ortspunkten auf einer Pkw-Route.']
};

export function routeDistancePoint(point) {
 if(!Array.isArray(point) || point.length!==2) return;
 const [lon,lat]=point;
 if(!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon)>180 || Math.abs(lat)>90) return;
 return [Math.round(lon*1000)/1000,Math.round(lat*1000)/1000];
}

export function formatRouteDistance(meters,locale) {
 return new Intl.NumberFormat(locale,{style:'unit',unit:'kilometer',unitDisplay:'short',
  maximumFractionDigits:meters<10000 ? 1 : 0}).format(meters/1000);
}


/** @typedef {[number, number]} RoutePoint */
/** @typedef {RoutePoint[][]} RoadPath */

/** @returns {RoadPath | undefined} */
export function roadPath(lines) {
 if(!Array.isArray(lines) || !lines.length || lines.length>128 ||
    !lines.every(line=>Array.isArray(line) && line.length>=2)) return;
 const stride=Math.max(1,Math.ceil(lines.reduce((count,line)=>count+line.length,0)/1500));
 /** @type {RoadPath} */
 const result=[];
 for(const line of lines) {
  /** @type {RoutePoint[]} */
  const points=[];
  for(const [index,point] of line.entries()) {
   if(!Array.isArray(point) || point.length!==2) return;
   const [lon,lat]=point;
   if(!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon)>180 || Math.abs(lat)>90) return;
   if(index%stride===0 || index===line.length-1)
    points.push([Math.round(lon*1e5)/1e5,Math.round(lat*1e5)/1e5]);
  }
  result.push(points);
 }
 return result;
}

export function formatDriveTime(seconds,locale) {
 const minutes=Math.max(1,Math.round(seconds/60));
 const unit=(amount,unit)=>new Intl.NumberFormat(locale,{style:'unit',unit,unitDisplay:'short'}).format(amount);
 return [minutes>=60 ? unit(Math.floor(minutes/60),'hour') : '',minutes%60 ? unit(minutes%60,'minute') : ''].filter(Boolean).join(' ');
}
