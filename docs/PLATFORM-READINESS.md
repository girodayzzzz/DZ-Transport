# Pregled pripravljenosti DZ Transport

## Produkcijsko stanje

PR-ji #40–#43 so vključeni v `main` na osnovi `8d5654b`. Produkcijski poti `/operaterji/` in `/povezi-povprasevanje/` sta prikazali »Portal še ni na voljo.« Javni pregled ne potrjuje zadnje uspešne Cloudflare objave, vrednosti konfiguracije ali trenutnega stanja migracij. Prejšnji izpis suhega preizkusa je navajal čakajoče migracije 018–022, zato ob uvedbi uporabi svež izpis na povezanem projektu `hgnwrtqpjxhidzeemaqb`.

## Uvedba po odobritvi

1. V pregledani veji zaženi `npx --yes supabase db push --remote --dry-run` in preveri cilj. Če produkcija še ni posodobljena, so pričakovane čakajoče migracije 018 (povezovanje gostujočih zahtev), 019–020 (portali, zasebni pogovori in čakalna vrsta), 021–022 (operaterji in partnerska provizija) ter 023 (stabilne strani in javni profili). Po odobritvi uporabi prikazane migracije po vrstnem redu z `npx --yes supabase db push --remote`.
2. Odobri besedila registracije, Pogojev poslovanja in Politike zasebnosti v SL, EN in DE. Migracija 023 ohrani ID in vidnost obstoječih profilov. Stari računi brez profila dobijo skrit profil. Novi imajo po potrditvi e-pošte javni vzdevek. Uporabnik lahko ime in vidnost spremeni v nastavitvah. Če želiš objavo že obstoječih skritih profilov kot naslednjo fazo, jo odobri ločeno.
3. Na Cloudflare Pages preveri produkcijsko okolje, domeno in nastavitve v spodnji tabeli. Pri gostujočih zahtevah preveri tudi oba stikala `PUBLIC_DZ_GUEST_INTAKE=true` in `DZ_GUEST_INTAKE=true`, Turnstile ter `DZ_IP_HASH_KEY`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY` in `SUPABASE_PUBLISHABLE_KEY`. Pri uporabi zunanjega nadomestnega obrazca ni povezanega zapisa v Supabase.
4. Združi PR in spremljaj gradnjo ter objavo iz `main`. S štirimi ločenimi testnimi računi potrdi vidnost ustreznih portalov, MFA v administraciji, pošiljanje povabil in povezovanje gostujoče zahteve. Preveri kopirano povezavo do neobjavljene zahteve kot njen lastnik in kot ločen račun. Za preskus prevoza od ponudbe do partnerskega obračuna uporabi izolirano bazo, Stripe testne ključe in testni nabiralnik.

| Nastavitev | Kam | Učinek |
| --- | --- | --- |
| `PUBLIC_DZ_PORTAL=true` | Gradnja Astro | Prijava in portali. |
| `PUBLIC_DZ_PARTNER=true`, `PUBLIC_DZ_MANAGER=true` | Gradnja Astro | Prevozniški in skrbniški portal. |
| `PUBLIC_DZ_OPERATOR=true` | Gradnja Astro | Operaterski portal in vstop v podporo. |
| `DZ_OPERATOR_EMAIL_ENABLED=true` | Pages Functions | Pošiljanje osebnih povabil. Funkcija potrebuje pravilni `DZ_SITE_ORIGIN`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` in delujoči Resend z `DZ_TRANSPORT_EMAIL_ENABLED=true`, `DZ_TRANSPORT_EMAIL_FROM` ter `RESEND_API_KEY`. |
| `PUBLIC_DZ_GUEST_CLAIM=true` | Gradnja Astro in Pages Functions | Prikaz povezovanja ter dovolitev izdaje povezav v API-ju. |
| `DZ_GUEST_CLAIM_ENABLED=true` | Pages Functions | Strežniški tok za povezavo in ponovno pošiljanje. Samodejna dostava gostujočih povezav uporablja obstoječi produkcijski Resend. |

Pri transakcijski e-pošti ohrani izključeno sledenje klikom, da se ohrani fragment povezave. Affiliate deleže, roke upravičenosti in skupno omejitev nastavi šele po odobritvi pravil.

## Prikaz in preverjanje

Stabilna povezava temelji na referenci iz Supabase in deluje že ob oddaji brez objave. Starejša lastniška povezava lahko uporablja referenco gostujoče oddaje, dokler je njen zapis hranjen. Na javni poti je aktiven le odobren povzetek, iztekla vidnost pa ohrani lastniško in pooblaščeno zgodovino. Obstoječe povezave oglasov in profilov ostanejo veljavne. Obrazec ohrani šest korakov ter v zadnjem koraku pojasni, kako odpreti zahtevo in pregledati ponudbe.

Lokalne brskalniške preizkuse in posnetke izvedemo s sintetičnimi odzivi. SQL-preizkusi uporabljajo izolirani PostgreSQL in obstoječe strežniške postopke. Gostovani prejem e-pošte, podpisani dogodek testnega Stripe računa in en sam end-to-end scenarij na uvajalni domeni zahtevajo dostop do ustreznega testnega okolja.

## Povrnitev

V Cloudflare izključi `DZ_OPERATOR_EMAIL_ENABLED` in `DZ_GUEST_CLAIM_ENABLED`. Za umik javnih vstopov izključi `PUBLIC_DZ_OPERATOR` in `PUBLIC_DZ_GUEST_CLAIM` ter objavi zadnjo odobreno gradnjo. Za zaustavitev prihodnjega samodejnega ustvarjanja profilov pripravi pregledano povratno migracijo, ki odstrani sprožilec `signup_marketplace_profile` z `auth.users`. Trenutno vidnost že ustvarjenih profilov obravnavaj kot ločeno odobreno spremembo podatkov. Ohrani evidence povpraševanj, affiliate pripise in zgodovino podpore.
