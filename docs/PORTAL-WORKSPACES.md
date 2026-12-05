# Portali in zaključek prevoza

## Uvedba

Nova migracija `202612050016_marketplace_delivery.sql` zahteva migracijo `202612010015_transport_request_details.sql`. Združljiva je s trenutno objavo. Doda pogled tržnice z datumom prevzema ter ločene strežniške postopke za dokazila in ocene. Objavo Cloudflare prevzame obstoječa povezava z vejo `main`.

V GitHub Codespaces najprej uporabi vejo s to migracijo in potrdi, da je oddaljeni cilj **DZ Transport**, projekt `hgnwrtqpjxhidzeemaqb`. V različici CLI, ki razlikuje med lokalnim in oddaljenim ciljem, uporabi:

```bash
git fetch origin
git switch --detach origin/codex/portal-workspaces
npx --yes supabase link --project-ref hgnwrtqpjxhidzeemaqb
npx --yes supabase db push --dry-run --remote
```

Preglej seznam čakajočih migracij. Pričakovana je `016` in morebitna predhodna `015`. Ne zaženi dejanske uvedbe, če ukaz kaže drug projekt ali nepričakovane migracije. Ko je seznam potrjen, zaženi `npx --yes supabase db push --remote`. Nato združi PR in preveri objavo Cloudflare. Nova spremenljivka ali ključ ni potreben.

## Preverjanje po objavi

1. S testnim naslovom preveri registracijo, dostavo potrditvenega sporočila, prijavo ter oddajo in pregled testnega povpraševanja.
2. S skrbniškim računom potrdi testno objavo. Z dvema odobrenima prevoznikoma preveri iskanje, datum prevzema, obe ponudbi in primerjavo pri stranki.
3. Po potrditvi preveri, da izbrani prevoznik vidi naslova in klepet. Drugi prevoznik ima dostop samo do javno dovoljenih podrobnosti. Preveri neprebrana sporočila, osveževanje in odjavo.
4. Odprema testnega prevoza do stanja dostavljeno omogoči preverjanje zasebnega PDF-dokazila. Po zaključku lahko stranka pusti eno oceno. Agregat je viden na javnem profilu prevoznika, če je ta objavljen.
5. Preverjaj plačilne poti v Stripe testnem načinu. Produkcijske naročnine in plačila za izvedbo prevoza uporabljajo ločena postopka. Ta posodobitev ne preklopi okolja za plačila transporta.

Radij se izračuna iz znanih krajev na zemljevidu in uporablja zračno razdaljo. Shranjeno iskanje je vezano na račun v trenutnem brskalniku. Portal ob odprtem zavihku redno preverja sporočila in neprebrana obvestila. Samodejna e-poštna obvestila za ujemanja ter GPS sledenje niso del te uvedbe.
