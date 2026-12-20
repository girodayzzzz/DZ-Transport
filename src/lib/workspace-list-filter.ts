type ListEntry={search:string;status?:string|null};
type FilterState={term:string;status:string};
type Labels=Record<string,string>;

const revealRecord=new WeakMap<Element,()=>void>();

function searchKey(value:string) {
 return value.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
}

export function mountWorkspaceListFilter(
 panel:HTMLElement,list:HTMLUListElement|undefined,entries:ListEntry[],labels:Labels,state:FilterState,searchLabelText:string
) {
 if(!list || entries.length<2) return;
 const cards=Array.from(list.children) as HTMLElement[];
 const form=document.createElement('form');
 form.className='workspace-list-filter';
 form.addEventListener('submit',event=>event.preventDefault());
 const search=document.createElement('input');
 search.type='search';
 search.maxLength=120;
 const searchLabel=document.createElement('label');
 searchLabel.append(searchLabelText,search);
 const status=document.createElement('select');
 const statusLabel=document.createElement('label');
 statusLabel.append(labels.status,status);
 for(const value of ['',...new Set(entries.flatMap(entry=>entry.status?[entry.status]:[]))]) {
  const option=document.createElement('option');
  option.value=value;
  option.textContent=value ? labels[value] ?? value : labels.all;
  status.append(option);
 }
 statusLabel.hidden=status.options.length<3;
 const reset=document.createElement('button');
 reset.type='button';
 reset.className='button secondary';
 reset.textContent=labels.workspaceListReset;
 form.append(searchLabel,statusLabel,reset);
 const result=document.createElement('p');
 result.className='workspace-list-results';
 result.setAttribute('role','status');
 panel.insertBefore(form,list);
 form.after(result);

 search.value=state.term;
 status.value=Array.from(status.options).some(option=>option.value===state.status) ? state.status : '';
 const keys=entries.map(entry=>searchKey(entry.search));
 const number=new Intl.NumberFormat(document.documentElement.lang);
 function update() {
  state.term=search.value;
  state.status=status.value;
  const terms=searchKey(state.term).split(/\s+/).filter(Boolean);
  let count=0;
  cards.forEach((card,index)=>{
   const matches=(!state.status || entries[index].status===state.status) && terms.every(term=>keys[index].includes(term));
   card.hidden=!matches;
   if(matches) count++;
  });
  result.textContent=count===0 ? labels.workspaceListNoResults : labels.workspaceListCount
   .replace('{shown}',number.format(count)).replace('{total}',number.format(cards.length));
  reset.disabled=!state.term && !state.status;
 }
 function clear() {
  search.value=status.value='';
  update();
 }
 reset.addEventListener('click',()=>{
  clear();
  search.focus();
 });
 search.addEventListener('input',update);
 status.addEventListener('change',update);
 for(const card of cards) revealRecord.set(card,clear);
 update();
}

export function revealWorkspaceRecord(target:Element) {
 const card=target.closest('.transport-card[hidden]');
 if(card) revealRecord.get(card)?.();
}
