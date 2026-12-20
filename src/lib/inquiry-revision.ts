export const revisionFields=['cargo','route','schedule','requirements'] as const;

export type InquiryRevision={
 reference:string;
 can_edit:boolean;
 can_request:boolean;
 latest?:{
  id:string;state:string;fields:string[];request_note:string|null;decision_note:string|null;
  proposal?:Record<string,Record<string,unknown>>|null;
  previous?:Record<string,Record<string,unknown>>|null;
 }|null;
 history?:{state:string;created_at:string;submitted_at?:string|null;decided_at?:string|null}[];
};

export const revisionCopy={
 inquiryRevision:['Dopolnitev povpraševanja','Inquiry update','Ergänzung der Anfrage'],
 inquiryRevisionRequest:['Zahtevaj dopolnitev','Request an update','Ergänzung anfordern'],
 inquiryRevisionEdit:['Dopolni povpraševanje','Update inquiry','Anfrage ergänzen'],
 inquiryRevisionApprove:['Potrdi dopolnitev','Approve update','Ergänzung bestätigen'],
 inquiryRevisionReject:['Zavrni dopolnitev','Reject update','Ergänzung ablehnen'],
 inquiryRevisionPrevious:['Podatki pred dopolnitvijo','Details before the update','Angaben vor der Ergänzung'],
 inquiryRevisionProposal:['Predlagani podatki','Proposed details','Vorgeschlagene Angaben'],
 inquiryRevisionReason:['Kaj mora naročnik dopolniti?','What needs to be updated?','Welche Angaben fehlen?'],
 inquiryRevisionDecision:['Obrazložitev odločitve','Decision note','Begründung'],
 inquiryRevisionGuest:['Naročnik mora najprej povezati gostujoče povpraševanje s potrjenim računom.','The guest must first link the inquiry to a confirmed account.','Der Gast muss die Anfrage zuerst mit einem bestätigten Konto verknüpfen.'],
 inquiryRevisionRepublish:['Preglej dopolnjene podatke pred ponovno objavo. Prejšnje ponudbe se po spremembi ne uporabljajo.','Review the updated details before republishing. Previous offers cannot be used after the change.','Prüfen Sie die aktualisierten Angaben vor der erneuten Veröffentlichung. Frühere Angebote können nach der Änderung nicht verwendet werden.'],
 inquiryRevisionPaused:['Dopolnitev je v pregledu. Ponudbe in izbira prevoznika so začasno ustavljene.','The update is being reviewed. Offers and carrier selection are paused.','Die Ergänzung wird geprüft. Angebote und die Auswahl des Transportunternehmens pausieren.'],
 inquiryRevisionFieldsMissing:['Označi vsaj en sklop podatkov.','Select at least one group of details.','Wählen Sie mindestens eine Gruppe von Angaben.'],
 inquiryRevisionRenew:['Oddaj novo ponudbo za dopolnjen tovor','Submit a new offer for the updated load','Neues Angebot für die aktualisierte Ladung abgeben'],
 offerProfileState:['Profil za oddajo ponudb','Offer profile','Profil für Angebote'],
 offerProfileComplete:['Izpolnjen','Complete','Vollständig'],
 offerProfileIncomplete:['Nepopoln','Incomplete','Unvollständig'],
 inquiryRevisionProfileHelp:['Za oddajo ponudbe potrebuješ odobritev prevoznika, potrjeno e-pošto, ime ali podjetje in telefon.','To send an offer, you need carrier approval, a confirmed email, a name or company, and a phone number.','Für ein Angebot benötigen Sie die Freigabe als Transportunternehmen, eine bestätigte E-Mail-Adresse, einen Namen oder Firmennamen und eine Telefonnummer.'],
 revisionField_cargo:['Tovor, embalaža ali mere','Cargo, packaging or dimensions','Ladung, Verpackung oder Maße'],
 revisionField_route:['Prevzem ali dostava','Pickup or delivery','Abholung oder Zustellung'],
 revisionField_schedule:['Termin prevoza','Transport dates','Transporttermin'],
 revisionField_requirements:['Posebne zahteve','Special requirements','Besondere Anforderungen'],
 revisionState_requested:['Zahtevana dopolnitev','Update requested','Ergänzung angefordert'],
 revisionState_submitted:['Dopolnitev v pregledu','Update under review','Ergänzung wird geprüft'],
 revisionState_approved:['Dopolnitev potrjena','Update approved','Ergänzung bestätigt'],
 revisionState_cancelled:['Dopolnitev zaprta zaradi preklica povpraševanja','Update closed because the inquiry was cancelled','Ergänzung nach Stornierung der Anfrage geschlossen'],
 revisionState_rejected:['Dopolnitev zavrnjena','Update rejected','Ergänzung abgelehnt'],
 inquiry_revision_requested:['Manager je zahteval dopolnitev','A manager requested an update','Ein Manager hat eine Ergänzung angefordert'],
 inquiry_revision_submitted:['Naročnik je poslal dopolnitev','A customer sent an update','Ein Kunde hat eine Ergänzung gesendet'],
 inquiry_revision_approved:['Dopolnitev je potrjena','The update was approved','Die Ergänzung wurde bestätigt'],
 inquiry_revision_rejected:['Dopolnitev je zavrnjena','The update was rejected','Die Ergänzung wurde abgelehnt'],
 inquiry_revision_reopened:['Dopolnjen tovor je ponovno objavljen','The updated load was republished','Die aktualisierte Ladung wurde erneut veröffentlicht'],
 inquiry_revision_offer:['Nova ponudba po dopolnitvi tovora','New offer for an updated load','Neues Angebot zur aktualisierten Ladung'],
};
