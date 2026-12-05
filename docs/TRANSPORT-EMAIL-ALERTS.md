# Nabiralnik in obvestila o prevozih

## Supabase in objava portala

Migracija `202612050017_inbox_email_alerts.sql` doda paketno poizvedbo za zadnje sporočilo obstoječih zasebnih pogovorov. Dostop upošteva obstoječe politike Supabase. E-poštna čakalna vrsta je zasebna in dostopna prek dveh postopkov, namenjenih izključno strežniški vlogi. Migracija ne pošilja sporočil.

Pred združitvijo v `main` preveri in uporabi migracijo z oddaljenim ciljem **DZ Transport (`hgnwrtqpjxhidzeemaqb`)**.

```bash
git fetch origin
git switch --detach origin/codex/inbox-email-alerts
npx --yes supabase link --project-ref hgnwrtqpjxhidzeemaqb
npx --yes supabase db push --dry-run --remote
```

Če je na seznamu pričakovana migracija 017 oziroma predhodna čakajoča migracija, za dejansko uvedbo uporabi `npx --yes supabase db push --remote`. Ponovi suhi preizkus, nato združi PR. Cloudflare Pages prevzame objavo iz `main`.

## Ločena aktivacija e-pošte

Pred aktivacijo je treba potrditi pošiljatelja in ponudnika ter nastavitve za obdelavo naslovov prejemnikov. Podprti ponudnik je Resend. Pošiljateljeva domena mora biti potrjena pri ponudniku. Ta pot je za obvestila o prevozih. Prijava in potrjevanje e-pošte prek Supabase Auth uporabljata svojo konfiguracijo.

| Kje | Ime | Nastavitev |
|---|---|---|
| Cloudflare Pages Production, skrivnost | `RESEND_API_KEY` | Ključ za pošiljanje pri Resend |
| Cloudflare Pages Production, besedilo | `DZ_TRANSPORT_EMAIL_FROM` | Potrjeni pošiljatelj v obliki `DZ Transport <obvestila@potrjena-domena>` |
| Cloudflare Pages Production, skrivnost | `DZ_TRANSPORT_EMAIL_JOB_TOKEN` | Naključni žeton z vsaj 32 znaki |
| Cloudflare Pages Production, besedilo | `DZ_TRANSPORT_EMAIL_ENABLED` | `true` ob aktivaciji |
| GitHub Actions, skrivnost repozitorija | `DZ_TRANSPORT_EMAIL_JOB_TOKEN` | Isti naključni žeton kot v Cloudflare |
| GitHub Actions, spremenljivka repozitorija | `DZ_TRANSPORT_EMAIL_ENABLED` | `true` ob aktivaciji razporeda |

Po objavi in nastavitvi najprej uporabi lastna namenska testna računa. Ustvari novo ponudbo in novo zasebno sporočilo. Po petih minutah lahko sprožiš **DZ Transport email alerts → Run workflow** na veji `main`. Preveri prejemnika, sporočilo in povezavo. Razpored v konfiguraciji je vsakih 15 minut. Za zaustavitev nastavi obe stikali na `false`.

E-pošta vsebuje le splošno obvestilo in povezavo do portala. Pri klepetu lahko pride največ eno obvestilo na pogovor in prejemnika v 30 minutah. Ko uporabnik obvestilo pred pošiljanjem označi kot prebrano, ga čakalna vrsta preskoči. Neveljavne in stare ponudbe se prav tako preskočijo. Poštni servis uporablja enak ključ za ponovitev istega pošiljanja, poskusi pa se zaključijo pred iztekom 23 ur. Uspešen zahtevek do ponudnika potrdi sprejem za pošiljanje. Dejanski prihod v nabiralnik se preveri na testnem računu.
