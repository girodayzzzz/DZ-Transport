export const carrierPlans = [
 ['free',0,10], ['basic',19,7], ['pro',49.9,5]
] as const;
export type CarrierPlan = typeof carrierPlans[number][0];

export function preferredCarrierPlan(value:unknown):CarrierPlan | undefined {
 return carrierPlans.find(([plan])=>plan===value)?.[0];
}
const copy: Record<string,[string,string,string]> = {
 billingPlans:['Naročnina prevoznika','Carrier subscription','Abonnement für Transportunternehmen'],
 buy:['Naroči paket','Subscribe to','Tarif buchen'],
 billingMonth:['na mesec','per month','pro Monat'],
 billingCommission:['provizija na prevoz','commission per transport','Provision je Transport'],
 billingDisabled:['Nakup naročnine trenutno ni na voljo.','Subscription purchase is currently unavailable.','Der Kauf eines Abonnements ist derzeit nicht verfügbar.'],
 billingUnavailable:['Podatki o naročnini trenutno niso na voljo. Poskusite znova.','Subscription information is temporarily unavailable. Try again.','Abonnementdaten sind vorübergehend nicht verfügbar. Versuchen Sie es erneut.'],
 billingProcessing:['Stripe še potrjuje plačilo. Ugodnosti se vključijo po potrditvi. Osvežite stran, če se stanje še ni posodobilo.','Stripe is confirming payment. Benefits apply after confirmation. Refresh this page if the status has not updated.','Stripe bestätigt die Zahlung. Die Vorteile gelten nach der Bestätigung. Laden Sie die Seite neu, falls sich der Status noch nicht geändert hat.'],
 billingPaidUntil:['Ugodnosti do','Benefits until','Vorteile bis'],
 billingPaidEnded:['Plačano obdobje je poteklo','Paid period ended','Bezahlter Zeitraum beendet'],
 billingRenews:['Predvidena obnova','Next renewal','Nächste Verlängerung'],
 billingEnds:['Preklic ob koncu obdobja','Cancels at the end of the period','Kündigung zum Ende des Abrechnungszeitraums'],
 billingInclusive:['DDV je vključen, kjer se obračuna.','VAT is included where applicable.','Die Mehrwertsteuer ist enthalten, soweit sie anfällt.'],
 billingExclusive:['Prikazane cene so brez DDV. Stripe pri plačilu izračuna veljavni DDV.','Displayed prices exclude VAT. Stripe calculates applicable VAT at Checkout.','Die angezeigten Preise verstehen sich ohne MwSt. Stripe berechnet die anfallende MwSt. beim Bezahlen.'],
 billingManage:['Upravljaj naročnino','Manage subscription','Abonnement verwalten'],
 billingManageHelp:['V Stripe lahko pregledate račune, zamenjate plačilno sredstvo ali prekličete naročnino ob koncu obdobja. Drug paket lahko kupite po izteku trenutnega.','In Stripe you can view invoices, update your payment method or cancel at the end of the billing period. You can buy another plan after the current one ends.','In Stripe können Sie Rechnungen einsehen, das Zahlungsmittel ändern und zum Periodenende kündigen. Nach Ende des aktuellen Abonnements können Sie einen anderen Tarif buchen.'],
 billingOfferRate:['Prikazana provizija je izračun po trenutnem paketu. Veljavna stopnja se zabeleži ob dokončni potrditvi naročila.','The displayed commission uses your current plan. The rate in effect when the order is confirmed is recorded.','Die angezeigte Provision basiert auf Ihrem aktuellen Tarif. Bei verbindlicher Auftragsbestätigung wird der dann gültige Satz gespeichert.'],
 billingVerify:['Preveri Stripe Billing Live','Verify Stripe Billing Live','Stripe Billing Live prüfen'],
 billingVerified:['Račun, ceni, davčne nastavitve in Stripe Portal so preverjeni.','Account, prices, tax settings and Stripe Portal were verified.','Konto, Preise, Steuereinstellungen und Stripe-Portal wurden geprüft.'],
 billingSwitchOn:['Stikalo za nakup je vklopljeno.','The purchase switch is on.','Der Kaufschalter ist eingeschaltet.'],
 billingSwitchOff:['Stikalo za nakup je izklopljeno.','The purchase switch is off.','Der Kaufschalter ist ausgeschaltet.'],
 billing_free:['Brez naročnine','No subscription','Kein Abonnement'],
 billing_checkout:['Stripe Checkout v teku','Stripe Checkout in progress','Stripe Checkout läuft'],
 billing_incomplete:['Plačilo v obdelavi','Payment pending','Zahlung ausstehend'],
 billing_incomplete_expired:['Plačilo je poteklo','Payment expired','Zahlung abgelaufen'],
 billing_trialing:['Poskusno obdobje','Trial period','Testzeitraum'],
 billing_active:['Aktivna naročnina','Active subscription','Aktives Abonnement'],
 billing_past_due:['Plačilo obnove ni uspelo','Renewal payment failed','Verlängerungszahlung fehlgeschlagen'],
 billing_canceled:['Naročnina preklicana','Subscription canceled','Abonnement gekündigt'],
 billing_unpaid:['Neplačana naročnina','Unpaid subscription','Unbezahltes Abonnement'],
 billing_paused:['Naročnina začasno ustavljena','Subscription paused','Abonnement pausiert'],
};
export function billingCopy(language:number) {
 return Object.fromEntries(Object.entries(copy).map(([key,values])=>[key,values[language] ?? values[0]]));
}
