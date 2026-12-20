import {recordUuid} from './request-reference.mjs';

export function shortWorkspaceReference(value:string) {
 return recordUuid(value) ? value.slice(0,8).toUpperCase()+'…'+value.slice(-4).toUpperCase() : value;
}

export function workspaceReference(label:string,value:string) {
 if(!recordUuid(value)) {
  const reference=document.createElement('span');
  reference.className='workspace-reference';
  reference.textContent=label+' · '+value;
  return reference;
 }
 const details=document.createElement('details');
 details.className='workspace-reference';
 const summary=document.createElement('summary');
 summary.textContent=label+' · '+shortWorkspaceReference(value);
 const code=document.createElement('code');
 code.textContent=value;
 details.append(summary,code);
 return details;
}
