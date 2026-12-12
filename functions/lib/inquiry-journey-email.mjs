import {recordUuid,requestPageHref} from '../../src/lib/request-reference.mjs';
import {transportRecordPath as url} from '../../src/lib/transport-record-routes.mjs';

const copy={
 inquiry_received:[
  ['Novo povpraševanje','Prejeli smo novo povpraševanje. Odprite zapis v Managerju.'],
  ['New transport request','A new request has arrived. Open the record in Manager.'],
  ['Neue Transportanfrage','Eine neue Anfrage ist eingegangen. Öffnen Sie den Eintrag in der Verwaltung.']
 ],
 registration_confirmed:[
  ['Potrjena registracija','Nov uporabnik je potrdil registracijo.'],
  ['Confirmed registration','A new user has confirmed their registration.'],
  ['Bestätigte Registrierung','Ein neuer Benutzer hat seine Registrierung bestätigt.']
 ],
 first_marketplace_offer:[
  ['Prva ponudba','Za vaše povpraševanje je prispela prva ponudba. Ponudbe lahko pregledate na strani povpraševanja.'],
  ['First offer','Your request has received its first offer. You can review offers on your request page.'],
  ['Erstes Angebot','Für Ihre Anfrage ist das erste Angebot eingegangen. Die Angebote finden Sie auf Ihrer Anfrageseite.']
 ],
 route_nudge:[
  ['Tovor na shranjeni relaciji','Na vaši shranjeni relaciji je objavljen tovor, za katerega lahko oddate ponudbo.'],
  ['Load on your saved route','A load is available on your saved route and is open for offers.'],
  ['Fracht auf Ihrer gespeicherten Route','Auf Ihrer gespeicherten Route ist eine Fracht für Angebote geöffnet.']
 ]
};

export function inquiryJourneyEmail(origin,job) {
 if(!Object.hasOwn(copy,job.event)) return null;
 const language=['sl','en','de'].includes(job.language)?job.language:'sl';
 const [title,body]=copy[job.event][['sl','en','de'].indexOf(language)];
 let path;
 switch(job.event) {
  case 'inquiry_received':
   if(recordUuid(job.inquiry_id)) path=url(language,'manager')+'#manager-inquiry-'+job.inquiry_id;
   break;
  case 'registration_confirmed':
   if(recordUuid(job.registration_id)) path=url(language,'manager')+'#registration-'+job.registration_id;
   break;
  case 'first_marketplace_offer':
   if(recordUuid(job.reference)) path=requestPageHref(url(language,'load'),job.reference)+'#request-offers';
   break;
  case 'route_nudge':
   if(recordUuid(job.load_id)) path=url(language,'load')+'?id='+job.load_id;
   break;
 }
 if(!path) return null;
 return {to:job.email,subject:'DZ Transport · '+title,text:body+'\n\n'+origin+path,key:'dz-alert/'+job.id};
}
