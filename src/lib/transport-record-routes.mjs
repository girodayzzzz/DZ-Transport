export const recordSlugs={
 manager:['upravljanje','transport-manager','transport-manager'],
 load:['tovor','load','fracht']
};

export function transportRecordPath(language,page) {
 const position=['sl','en','de'].indexOf(language);
 return '/'+(position>0?language+'/':'')+recordSlugs[page][Math.max(0,position)]+'/';
}
