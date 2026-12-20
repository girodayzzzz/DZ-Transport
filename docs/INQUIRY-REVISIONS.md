# Dopolnitve povpraševanj in profil prevoznika

Manager z MFA v podrobnostih povpraševanja izbere sklope in napiše, kaj manjka. Lastnik prejme obvestilo s povezavo do istega povpraševanja. Gost lahko uporabi obstoječi postopek povezave povpraševanja s potrjenim računom. Ob povezavi dobi čakajočo zahtevo v portalu. Manager lahko gostu posreduje navodila za obstoječo povezavo računa. Obvestila o dopolnitvah so v portalu.

Naročnik lahko odpre isti predizpolnjeni obrazec, spremeni podatke o tovoru, relaciji ali terminu in jih pošlje Managerju. Kontakt, dovoljenja in referenca ostanejo povezani z izvirno oddajo. Med pregledom se ponudbe in izbira prevoznika začasno ustavijo. Zavrnitev vrne povpraševanje v prejšnje stanje. Odobritev shrani dopolnjene podatke, arhivira vsebino prejšnjih aktivnih ponudb ter zahteva ponoven javni pregled. Po objavi prevozniki s spremenjenimi ponudbami dobijo obvestilo in lahko prek istega oglasa oddajo novo ceno. Izbiranje prevoznika, Stripe in Quick Deal uporabljajo obstoječe prehode. Povpraševanja brez strukturirane oddaje ter povpraševanja s trenutno ali preteklo rezervacijo plačila, naročilom ali Quick Dealom obravnava Manager prek obstoječega postopka.

Supabase ob oddaji ponudbe preveri odobritev prevoznika, potrjeno e-pošto, ime ali podjetje ter telefon. Prijavljen prevoznik lahko telefon uredi v zasebnih nastavitvah računa. Javna objava njegovega profila je izbirna.

## Uvedba

Nova migracija je `supabase/migrations/202612200031_inquiry_revisions_and_carrier_profile.sql`. Obstoječa produkcijska baza naj ima uporabljene predhodne migracije do 030. Najprej jo preveri v izolirani bazi. Po odobritvi preveri oddaljeni cilj in seznam še neuporabljenih migracij, nato uporabi migracijo na Supabase pred združitvijo v `main`. Cloudflare nato objavi združeno vejo po običajnem postopku. Dodatne nastavitve niso potrebne.

```bash
git fetch origin
git switch --detach origin/codex/inquiry-revisions-and-carrier-profile
npx --yes supabase login
npx --yes supabase link --project-ref hgnwrtqpjxhidzeemaqb
npx --yes supabase db push --remote --dry-run
```

Ko je cilj pravilen in seznam ustreza odobreni uvedbi, zaženi `npx --yes supabase db push --remote` in nato ponovi suhi preizkus. Po objavi preveri Managerja z MFA, oddajo dopolnitve z namenskim računom, ponovno objavo ter oddajo ponudbe z odobrenim profilom.
