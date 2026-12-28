export const routeDistanceCopy={
 routeDistance:['Okvirna cestna razdalja · {distance}','Estimated road distance · {distance}','Geschätzte Straßenentfernung · {distance}'],
 routeDistanceLoading:['Izračun cestne razdalje …','Calculating road distance…','Straßenentfernung wird berechnet…'],
 routeDistanceUnavailable:['Cestne razdalje za to relacijo ni mogoče oceniti.','A road distance estimate is unavailable for this route.','Für diese Strecke ist keine geschätzte Straßenentfernung verfügbar.'],
 routeDistanceLocal:['Prevzem in dostava sta na isti približni točki.','Pickup and delivery share the same approximate point.','Abholung und Zustellung liegen am selben ungefähren Punkt.'],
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
