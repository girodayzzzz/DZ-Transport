import postalNames from './slovenian-postcodes.mjs';
import places from './marketplace-places.json';
import {placeSearchKey} from './marketplace-map';

export type Stop={town:string;postal:string;country:string};
const stops:Stop[]=[
 ...Object.entries(postalNames).flatMap(([postal,towns])=>towns.map(town=>({town,postal,country:'SI'}))),
 ...Object.entries(places).filter(([id])=>!id.startsWith('SI-'))
  .map(([id,{name}])=>({town:name,postal:'',country:id.slice(0,2)}))
];
const directory=stops.map(stop=>({...stop,search:placeSearchKey(stop.town)}));

export function quickRouteSuggestions(value:string) {
 const query=placeSearchKey(value);
 if(query.length<2) return [];
 const matches=directory.filter(stop=>stop.search.startsWith(query) || stop.postal.startsWith(query));
 matches.sort((a,b)=>Number(b.search===query || b.postal===query)-Number(a.search===query || a.postal===query));
 return matches.slice(0,8);
}
