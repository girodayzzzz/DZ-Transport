# Operaterski portal DZ Transport

## Predlog pravil za pregled

Administrator dodeli operatersko vlogo obstoječemu potrjenemu računu. Operater uporablja namenska povabila in splošni povezavi za stranke in prevoznike. Namensko povabilo velja sedem dni, je vezano na naslov prejemnika in ima prednost pred splošno povezavo. Uporabnik se pri tem vpisu registrira s potrditvijo e-pošte. Povabilo ostane uporabno do potrditve ali izteka. Obstoječemu računu lahko administrator kadarkoli nastavi skrbnika podpore. Za obstoječ račun se s tem ne ustvari affiliate pripis.

Evidenca ohrani prvotnega pridobitelja ob prenosu podpore. Samo administrator z MFA lahko popravi že obstoječ pripis. Sprememba zahteva razlog v revizijski sledi in velja za prihodnje obračune. Prihodnji obračuni uporabljajo takrat veljavno pravilo. Obstoječe postavke ohranijo posnetek uporabljenega pravila in začetni affiliate pripis.

Administrator posebej določi delež in obdobje upravičenosti za stranko in prevoznika ter skupno omejitev. Pravila začnejo veljati za nove rezervacije plačil. Osnova je dejansko obračunana provizija DZ Transport brez DDV po evidentiranih vračilih. Postavka se potrdi po zaključku prevoza in potrjeni poravnavi prek obstoječega V8. Pri dveh upravičenih pripisih se ob preseganju omejitve deleža sorazmerno zmanjšata z zaokrožitvijo navzdol. Za posamezno plačilo in vrsto pripisa obstaja največ ena postavka. Ročni prevozi brez potrjene evidence V8 so zunaj tega obračuna.

Administrator izvozi obračun po mesecu nastanka postavk v UTC in evidentira že izvedeno bančno izplačilo po posamezni postavki. Poznejše vračilo zmanjša osnovo in prikaže popravek ob že evidentiranem izplačilu. Morebitni pobot ali vračilo razlike se obravnava v ročnem obračunu. Aplikacija ne sproži prenosa denarja. V produkciji je treba potrditi deleže, upravičenost, omejitev, pravila popravkov, postopek izplačil in besedila programa, preden se sklenejo dogovori z operaterji.

## Podatki in podpora

Operater vidi lastne kontakte in njihove interne opombe, svoje pridobitve ter obračune. Pri računih, ki jih vodi, lahko vidi registracijo, stanje prevozniške prijave, referenco in stanje povpraševanja oziroma prevoza. Vidi ločen podporni pogovor, opombe in naslednje opravilo. Uporabnik ima do podpore povezavo v nastavitvah računa. Internih opomb ne vidi. Po predaji lahko pogovor odpre administrator z MFA. Po prenosu je zgodovina pogovora dostopna novemu skrbniku, prejšnji skrbnik izgubi dostop. Odprti pogovori operaterja, ki mu je bila odvzeta vloga, se predajo administratorju. Zasebni pogovor o prevozu še vedno uporablja obstoječa dovoljenja.

## Uvedba in povrnitev

1. Na izoliranem projektu ali lokalni bazi preizkusi migraciji `202612080021_operator_portal.sql` in nato `202612080022_operator_commissions.sql`. Pred produkcijsko objavo preveri `npx --yes supabase db push --remote --dry-run` na namenskem projektu. Pričakovani predhodnik je migracija 020.
2. Po odobritvi uporabi migraciji in objavi gradnjo. Za prikaz portala nastavi `PUBLIC_DZ_OPERATOR=true` ob že delujočem `PUBLIC_DZ_PORTAL=true`. Skrbniški dostop uporablja obstoječi `PUBLIC_DZ_MANAGER` in MFA. Za namensko pošiljanje omogoči `DZ_OPERATOR_EMAIL_ENABLED=true`. Potrebne so že znane nastavitve `DZ_SITE_ORIGIN`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `DZ_TRANSPORT_EMAIL_ENABLED`, `DZ_TRANSPORT_EMAIL_FROM` in Resend. Za sporočila s povabili ohrani izključeno sledenje klikom, da se ohrani fragment povezave. Funkcija za pošiljanje uporablja uporabnikov JWT in objavljivi ključ Supabase.
3. Na uvajalni domeni z ločenimi testnimi računi potrdi osebno povabilo, prejem e-pošte in vpis z obeh splošnih povezav. Preveri odobritev prevoznika, dodelitev obstoječega računa, predajo podpore in izključitev prejšnjega operaterja. Z obstoječim Stripe testnim tokom preveri zaključek, ponovljen dogodek, mesečni CSV in popravek po vračilu.
4. Pri regresiji izklopi obe stikali in objavi prejšnjo odobreno gradnjo. Pri nujni ukinitvi dostopa odvzemi operaterske vloge prek skrbniškega vmesnika ali odobrenega vzdrževalnega postopka. Migrirane evidence in revizijsko sled ohrani.

Za odobritev pred uvedbo preglej tudi opis podpore in affiliate pripisa za obvestilo o zasebnosti, roke hrambe kontaktov in podpornih pogovorov ter podlago za pošiljanje povabil.
