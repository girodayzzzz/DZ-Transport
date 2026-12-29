import type {SupabaseClient} from '@supabase/supabase-js';
import type {Field} from './portal';
import {countries,location as locationFields} from './form-schema.mjs';

type Labels = Record<string,string>;
type Form = (parent:HTMLElement,fields:Field[],caption:string,submit:(values:FormData)=>Promise<void>)=>HTMLFormElement;
type SavedLocation = {id:string; label:string; country:string; city:string; postal:string; address:string; site_type:string};
export type Showcase = {services?:string; coverage?:string; fleet?:string; photos?:string[]};
const language=()=>document.documentElement.lang;
const node=<K extends keyof HTMLElementTagNameMap>(tag:K,text?:string)=>{
 const element=document.createElement(tag);
 if(text) element.textContent=text;
 return element;
};
const message=(target:HTMLElement,text:string)=>{
 const status=node('p',text);
 status.setAttribute('role','status');
 target.append(status);
 return status;
};

export async function savedLocations(client:SupabaseClient) {
 return client.from('saved_transport_locations').select('id,label,country,city,postal,address,site_type')
  .order('label').order('id').overrideTypes<SavedLocation[],{merge:false}>();
}

export async function mountSavedLocations(section:HTMLElement,client:SupabaseClient,labels:Labels,form:Form) {
 const response=await savedLocations(client);
 if(response.error) {message(section,labels.error);return;}
 const regions=new Intl.DisplayNames(language(),{type:'region'});
 const lang=Math.max(0,['sl','en','de'].indexOf(language()));
 const fields:Field[]=[
  {name:'label',label:labels.savedLocationLabel,max:80},
  ...locationFields('').map((field,index)=>({
   name:['country','city','postal','address','site_type'][index],
   label:field.labels[lang],
   max:[2,120,24,180,12][index],
   optional:!field.required,
   options:index===0?countries.map(code=>[code,regions.of(code) ?? code] as [string,string])
    :field.options.length?field.options.map(option=>[option[0],option[lang+1]] as [string,string]):undefined
  }))
 ];
 section.append(node('p',labels.savedLocationHelp));
 const entries=node('ul');
 entries.className='saved-location-list';
 const empty=node('p',labels.accountSavedLocationsEmpty);
 const updateEmpty=()=>{empty.hidden=entries.childElementCount>0;};
 section.append(empty,entries);
 const feedback=message(section,'');
 function edit(parent:HTMLElement,record?:SavedLocation) {
  form(parent,fields.map(field=>({...field,value:record?.[field.name as keyof SavedLocation]})),
   record?labels.save:labels.savedLocationAdd,async data=>{
    const location=Object.fromEntries(fields.map(({name})=>[name,String(data.get(name) ?? '').trim()]));
    const response=await (record?client.from('saved_transport_locations').update(location).eq('id',record.id).select().single()
     :client.from('saved_transport_locations').insert(location).select().single());
    if(response.error) throw response.error;
    if(record) parent.closest('li')?.replaceWith(card(response.data));
    else {entries.append(card(response.data));add.reset();}
    updateEmpty();
    feedback.textContent=labels.saved;
   });
 }
 function card(record:SavedLocation) {
  const item=node('li');
  item.append(node('strong',record.label),node('p',[record.address,record.postal,record.city,regions.of(record.country)].filter(Boolean).join(' · ')));
  const controls=node('details');
  controls.append(node('summary',labels.savedLocationEdit));
  edit(controls,record);
  form(controls,[{name:'confirm',type:'checkbox',label:labels.savedLocationDelete}],labels.savedLocationDelete,async values=>{
   if(!values.has('confirm')) throw new Error(labels.error);
   const {error}=await client.from('saved_transport_locations').delete().eq('id',record.id).select('id').single();
   if(error) throw error;
   item.remove();
   feedback.textContent=labels.saved;
  });
  item.append(controls);
  return item;
 }
 for(const record of response.data ?? []) entries.append(card(record));
 updateEmpty();
 const addPanel=node('details');
 addPanel.append(node('summary',labels.savedLocationAdd));
 section.append(addPanel);
 edit(addPanel);
 const add=addPanel.querySelector('form')!;
}

export function appendShowcase(target:HTMLElement,profile:Showcase,labels:Labels) {
 const facts=node('dl');
 facts.className='public-profile-facts';
 for(const [key,value] of [['services',profile.services],['coverage',profile.coverage],['carrierFleet',profile.fleet]]) {
  if(!value) continue;
  const item=node('div');
  item.append(node('dt',labels[key!]),node('dd',value));
  facts.append(item);
 }
 if(facts.childElementCount) target.append(facts);
 const gallery=node('div');
 gallery.className='carrier-profile-gallery';
 for(const [index,photo] of (profile.photos ?? []).entries()) {
  if(!/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(photo)) continue;
  const image=node('img');
  image.loading='lazy';
  image.alt=labels.carrierPhoto+' '+(index+1);
  image.src='data:image/jpeg;base64,'+photo;
  gallery.append(image);
 }
 if(gallery.childElementCount) target.append(gallery);
}

async function preparePhoto(file:File) {
 if(!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size>10*1024*1024) throw Error();
 const bitmap=await createImageBitmap(file);
 try {
  const canvas=node('canvas');
  const scale=Math.min(1,640/Math.max(bitmap.width,bitmap.height));
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));
  canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const context=canvas.getContext('2d',{alpha:false});
  if(!context) throw Error();
  context.drawImage(bitmap,0,0,canvas.width,canvas.height);
  const photo=canvas.toDataURL('image/jpeg',.72).slice('data:image/jpeg;base64,'.length);
  if(photo.length>166000 || !photo.startsWith('/9j/')) throw Error();
  return photo;
 } finally {
  bitmap.close();
 }
}

export async function mountCarrierShowcase(section:HTMLElement,client:SupabaseClient,labels:Labels,form:Form) {
 const {data,error}=await client.rpc('my_carrier_showcase');
 if(error) {message(section,labels.error);return;}
 const profile:Showcase=data ?? {};
 section.append(node('p',labels.carrierShowcaseHelp));
 const preview=node('div');
 preview.className='carrier-portfolio-preview';
 section.append(preview);
 appendShowcase(preview,profile,labels);
 const feedback=message(section,'');
 const fields:Field[]=[
  {name:'services',label:labels.services,type:'textarea',max:500,optional:true,value:profile.services},
  {name:'coverage',label:labels.coverage,type:'textarea',max:500,optional:true,value:profile.coverage},
  {name:'fleet',label:labels.carrierFleet,type:'textarea',max:1000,optional:true,value:profile.fleet}
 ];
 const editor=form(section,fields,labels.save,async values=>{
  feedback.textContent='';
  const photos:string[]=[];
  try {
   for(let index=0;index<3;index++) {
    const file=values.get('photo'+index);
    if(file instanceof File && file.size) photos.push(await preparePhoto(file));
    else if(!values.has('remove'+index) && profile.photos?.[index]) photos.push(profile.photos[index]);
   }
  } catch {
   feedback.textContent=labels.carrierPhotoError;
   return;
  }
  const updated={
   services:String(values.get('services') ?? '').trim(),coverage:String(values.get('coverage') ?? '').trim(),
   fleet:String(values.get('fleet') ?? '').trim(),photos
  };
  const {error}=await client.rpc('save_carrier_showcase',{
   p_services:updated.services,p_coverage:updated.coverage,p_fleet:updated.fleet,p_photos:photos
  });
  if(error) throw error;
  Object.assign(profile,updated);
  preview.replaceChildren();
  appendShowcase(preview,profile,labels);
  photoFields.replaceChildren(...photoControls());
  feedback.textContent=labels.saved;
 });
 const photoFields=node('fieldset');
 photoFields.append(...photoControls());
 editor.querySelector('button')?.before(photoFields);
 function photoControls() {
  const headings=[node('legend',labels.carrierPhoto),node('p',labels.carrierPhotoHelp)];
  const slots=[0,1,2].map(index=>{
   const slot=node('div');
   const label=node('label',labels.carrierPhoto+' '+(index+1));
   const input=node('input');
   input.type='file';
   input.name='photo'+index;
   input.accept='image/jpeg,image/png,image/webp';
   label.append(input);
   slot.append(label);
   if(profile.photos?.[index]) {
    const removeLabel=node('label',labels.carrierPhotoRemove+' '+(index+1));
    const remove=node('input');
    remove.type='checkbox';
    remove.name='remove'+index;
    removeLabel.prepend(remove);
    slot.append(removeLabel);
   }
   return slot;
  });
  return [...headings,...slots];
 }
}
