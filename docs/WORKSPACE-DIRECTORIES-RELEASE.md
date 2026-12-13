# Moj račun, imenik uporabnikov in zgodovina transakcij

## Uvedba

Uporabi migracijo `202612130030_workspace_directories.sql` pred objavo aplikacije. Najprej preveri, da sta v zgodovini produkcijskega projekta že migraciji `202612120027_inquiry_journey.sql` in `202612120029_customer_directory.sql`. Če samodejna objava Cloudflare sledi združitvi v main, preveri migracijo z vejo PR-ja in jo po odobritvi uporabi pred združitvijo. Migracija je dodajalna. Pri povrnitvi aplikacije lahko ostane uporabljena.

V Codespaces zaženi ukaze iz repozitorija DZ Transport. Prijavi se v CLI, poveži namenski projekt in preglej seznam pred potrditvijo oddaljenega push-a.

```bash
git fetch origin codex/account-workspace-history
git switch --detach origin/codex/account-workspace-history
npx --yes supabase login
npx --yes supabase link --project-ref hgnwrtqpjxhidzeemaqb
npx --yes supabase db push --remote --dry-run
```

Če ciljni projekt in čakajoči seznam ustrezata odobrenemu obsegu, uporabi `npx --yes supabase db push --remote` in ponovno zaženi dry run. Za to izdajo ni novih Cloudflare nastavitev, sprememb DNS-a ali Stripe konfiguracije. Med uvajanjem aplikacija lahko pokaže osnovno stran finančnih zapisov. Imenik uporabnikov in zgodovina po straneh zahtevata migracijo 030.

## Oddaja in omejitve preverjanja

Produkcijski naslov obrazca je vrnil 200. Prazen zahtevek na `/api/inquiry` je vrnil 400 s kodo `invalid_input` in korelacijskim ID-jem, kar potrdi dosegljivost strežniške diagnostike iz PR #51. Zahtevek ni ustvaril zapisa. Veljavna produkcijska oddaja, strežniška konfiguracija Auth in dejanska zgodovina migracij niso preverjeni brez odobrene seje oziroma dostopa do nadzornih plošč. Za uspešen test uporabi odobren testni račun in neobjavljen sintetični zapis.

Preveri, da referenca po uspešni oddaji vodi na isti zapis pri stranki in v Managerju. Če produkcijska oddaja odpove, uporabi kodo za podporo in obstoječo diagnostiko. Imena nastavitev so v [navodilih izdaje računa](CUSTOMER-ACCOUNT-RELEASE.md).
