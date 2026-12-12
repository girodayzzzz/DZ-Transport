# Uvedba Mojega računa in imenika strank

1. V izoliranem okolju z istim naborom migracij preveri oddajo gosta in prijavljene stranke. Preveri tudi odgovore ob neveljavni seji, napačnem žetonu Turnstile in manjkajočem RPC-ju.
2. Po odobritvi uvedbe preveri zgodovino migracij produkcijskega projekta. Obstoječa migracija `202612120027_inquiry_journey.sql` mora biti uporabljena pred oddajo s prijavljenim računom. Uporabi novo migracijo `202612120029_customer_directory.sql` pred samodejno Cloudflare Pages objavo produkcijske veje. Imenik do migracije prikaže obvestilo o nedosegljivosti.
3. Preveri produkcijski Cloudflare projekt. Gradnja potrebuje `PUBLIC_DZ_GUEST_INTAKE=true` in javni ključ Turnstile. Funkcija potrebuje `DZ_GUEST_INTAKE=true`, pravilen `DZ_SITE_ORIGIN`, strežniški ključ Turnstile ter obstoječe nastavitve Supabase in za zgoščevanje omrežnega identifikatorja. `SUPABASE_PUBLISHABLE_KEY` na strežniku mora pripadati projektu iz `SUPABASE_URL`. Preveri dovoljeno produkcijsko ime gostitelja v Turnstile. Za ta PR ni novih nastavitev ali skrivnosti.
4. Po objavi preveri odgovor na prazen zahtevek brez žetona (400 brez zapisa). Preskus s potrjeno sejo in veljavnim obrazcem opravi v namenskem okolju. Potrdi, da se isti referenčni zapis odpre v Mojem računu in Managerju.

## Diagnostika

Na produkcijskem naslovu je javni obrazec vrnil 200, prazen zahtevek 400 in sintetični zahtevek z namerno neveljavnim žetonom 403. Ti preizkusi ne ustvarijo zapisa in ne potrdijo prijavljene oddaje. V izoliranem testu sta manjkajoči strežniški ključ in manjkajoči RPC reproducirala ločena primera odgovora 503. Pred objavo potrdi dejansko produkcijsko stanje obeh.

- `auth_configuration` (503) označuje manjkajoči strežniški javni ključ Supabase.
- `session` (401) označuje neveljavno ali manjkajočo sejo pri oddaji za račun.
- `turnstile` (403) označuje neuspešno preverjanje žetona ali neskladen origin oziroma akcijo.
- `intake_rpc_missing` (503) pomeni, da PostgREST ne najde funkcije. Preveri zgodovino migracije 027, pravi projekt in predpomnilnik sheme.
- `rate_limit` (429) označuje doseženo omejitev zahtev.
- `storage_unavailable` (503) označuje drugo težavo pri shranjevanju. Uporabi korelacijski ID iz uporabniškega vmesnika in dnevnike ponudnika.

V ozadju se za strežniške napake beležijo samo oznaka opravila, različica napake in korelacijski ID. Osnutek za ponovno prijavo je omejen na isti zavihek in poteče po 15 minutah. Podatki iz osnutka se nikoli ne pošljejo v URL. Shranjevanje profila ne spreminja kontaktov oddanih povpraševanj.

Ob povrnitvi aplikacije uporabi zadnjo uspešno Cloudflare objavo. Migracija 029 je dodajalna in lahko ostane uporabljena.
