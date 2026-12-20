import {cargoItem,regulated,yn} from './form-schema.mjs';

const genericCargo=/^(?:(?:\d+\s*)?(?:palet[aei]?|pallets?|paletten?|tovor|cargo|goods|blago|ware|ladung|miscellaneous|other|drugo|sonstiges|n\/a|test|unknown|ne vem))$/i;

export function concreteCargo(value) {
 const description=typeof value==='string' ? value.trim().replace(/[.!?]+$/,'') : '';
 return /\p{L}/u.test(description) && !genericCargo.test(description);
}

const text=value=>typeof value==='string'?value.trim():'';

export function cargoContents(cargo) {
 const description=text(cargo?.description) || [cargo?.make,cargo?.model,cargo?.machineryType].map(text).filter(Boolean).join(' ');
 return concreteCargo(description)?description:'';
}

export function cargoPublicDraft(cargo,language,labels) {
 const description=cargoContents(cargo);
 if(!description) return '';
 const lines=[description];
 const format=new Intl.NumberFormat(['sl','en','de'][language],{useGrouping:false});

 const items=Array.isArray(cargo.items) ? cargo.items : [];
 if(items.length) lines.push(labels.cargoItem+' · '+format.format(items.length));
 const packages=cargoItem.find(field=>field.key==='packaging').options;
 for(const item of items) {
  const values=[item?.quantity,item?.length,item?.width,item?.height,item?.unitWeightKg];
  if(!values.every(value=>typeof value==='number' && value>0) || !['cm','m'].includes(item.dimensionUnit)) continue;
  const [quantity,length,width,height,weight]=values.map(value=>format.format(value));
  const packaging=packages.find(option=>option[0]===item.packaging)?.[language+1];
  lines.push([quantity+' ×',packaging,[length,width,height].join(' × ')+' '+item.dimensionUnit,
   weight+' kg '+labels.cargoPerItem,item.estimated===true?labels.cargoEstimated:''].filter(Boolean).join(' '));
 }
 for(const field of [
  regulated,
  ...['fragile','loadingEquipmentAvailable','tailLift','loadingAssistance','oversized'].map(key=>({key,labels:null,options:yn}))
 ]) {
  const answer=field.options.find(option=>option[0]===cargo[field.key])?.[language+1];
  const label=field.labels?.[language] ?? labels['cargoFlag_'+field.key];
  if(answer && label) lines.push(label+' · '+answer);
 }
 const temperature=text(cargo.temperatureRequirements);
 if(temperature) lines.push(labels.cargoTemperature+' · '+temperature);
 return lines.join('\n');
}
