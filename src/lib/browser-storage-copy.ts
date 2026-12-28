type Localized = readonly [string,string,string];

export const storageHeadings:Localized[]=[
 ['Tehnologija','Technology','Technologie'],
 ['Namen','Purpose','Zweck'],
 ['Trajanje','Duration','Dauer'],
 ['Kako jo upravljate','How to manage it','Verwaltung']
];

export const storageRows:Localized[][]=[
 [
  ['Sejni piškotek in lokalni pomnilnik','Session cookie and local storage','Sitzungscookie und lokaler Speicher'],
  ['Ohranita prijavo med stranmi in zavihki. Piškotek vsebuje oznako seje v brskalniku.','Keep the account signed in across pages and tabs. The cookie holds a browser session marker.','Halten die Anmeldung beim Wechsel zwischen Seiten und Tabs aufrecht. Das Cookie enthält eine Sitzungskennung für den Browser.'],
  ['Brskalniška seja. Z možnostjo »Zapomni si me 7 dni« se prijava v lokalnem pomnilniku uporablja do sedem dni od prijave.','Browser session. With “Remember me for 7 days”, sign-in uses local storage for up to seven days from sign-in.','Browsersitzung. Bei „7 Tage angemeldet bleiben“ wird die Anmeldung bis zu sieben Tage ab Anmeldung aus dem lokalen Speicher wiederhergestellt.'],
  ['Odjavite se ali izbrišite podatke spletnega mesta.','Sign out or clear this site’s data.','Melden Sie sich ab oder löschen Sie die Daten dieser Website.']
 ],
 [
  ['Začasni pomnilnik zavihka','Temporary tab storage','Temporärer Tab-Speicher'],
  ['Prenos relacije z naslovnice, osnutek oddaje, potrditev z referenco in vrnitev na želeno stran po prijavi.','Transfers the route from the homepage, saves the form draft and receipt reference, and remembers where to return after sign-in.','Überträgt die Strecke von der Startseite, speichert Entwurf und Bestätigungsreferenz und merkt sich die Zielseite nach der Anmeldung.'],
  ['Prenos relacije se porabi ob odprtju obrazca. Osnutek je veljaven 15 minut, potrditev 30 minut. Neveljavni zapisi se odstranijo ob naslednjem preverjanju.','The route transfer is consumed when the form opens. A draft can be restored for 15 minutes and a receipt for 30 minutes. Expired entries are cleared when next checked.','Die Streckenübertragung wird beim Öffnen des Formulars verbraucht. Entwürfe sind 15 Minuten und Bestätigungen 30 Minuten abrufbar. Abgelaufene Einträge werden bei der nächsten Prüfung entfernt.'],
  ['Zaprite zavihek ali izbrišite podatke spletnega mesta.','Close the tab or clear this site’s data.','Schließen Sie den Tab oder löschen Sie die Daten dieser Website.']
 ],
 [
  ['Nastavitve jezika, filtrov in razvrščanja','Language, filter and sort preferences','Sprach-, Filter- und Sortiereinstellungen'],
  ['Ohranijo izbrani jezik, uporabljene filtre ali razvrstitev pri vrnitvi na seznam.','Restore the chosen language, filters or offer order when you return to a list.','Stellen die gewählte Sprache, Filter oder Angebotsreihenfolge beim Zurückkehren zur Liste wieder her.'],
  ['Razvrstitev ponudb velja v zavihku. Izbrani jezik in filtri iskalnika tovora lahko ostanejo shranjeni med obiski.','Offer sorting is kept in the tab. The chosen language and load finder filters can persist between visits.','Die Angebotssortierung gilt im Tab. Sprache und Filter der Frachtsuche können zwischen Besuchen gespeichert bleiben.'],
  ['Spremenite nastavitev, ponastavite filtre ali izbrišite podatke spletnega mesta.','Change your preference, reset filters or clear this site’s data.','Ändern Sie die Einstellung, setzen Sie Filter zurück oder löschen Sie die Daten dieser Website.']
 ],
 [
  ['Cloudflare Turnstile','Cloudflare Turnstile','Cloudflare Turnstile'],
  ['Pri omogočenem obrazcu preveri, ali zahtevek prihaja od človeka. Pri povpraševanju se preverjanje naloži ob pregledu pred oddajo.','Checks enabled forms for automated abuse. For transport inquiries the challenge loads at review, before submission.','Schützt aktivierte Formulare vor automatisiertem Missbrauch. Bei Transportanfragen lädt die Prüfung auf der Übersichtsseite vor dem Absenden.'],
  ['Med preverjanjem obrazca.','While the form is being verified.','Während der Formularprüfung.'],
  ['Preverjanje je potrebno za oddajo zaščitenega obrazca.','Verification is required to submit a protected form.','Für den Versand eines geschützten Formulars ist die Prüfung erforderlich.']
 ]
];

export const storageIntro:Localized=[
 'Piškotek je lahko poslan strežniku skupaj z zahtevo brskalnika. Lokalni in začasni pomnilnik spletna stran uporablja znotraj brskalnika. Spodaj je opis uporabe pri prijavi, navigaciji in oddaji obrazcev.',
 'A cookie can be sent to a server with a browser request. Local and temporary storage are used by the site inside your browser. The table explains how these are used for sign-in, navigation and forms.',
 'Ein Cookie kann mit einer Browseranfrage an den Server gesendet werden. Lokalen und temporären Speicher verwendet die Website im Browser. Die Tabelle erklärt die Nutzung bei Anmeldung, Navigation und Formularen.'
];
