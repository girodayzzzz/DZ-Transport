# Prenovljeni portali DZ Transport

Prenova nadgradi tokove iz PR-jev #38–#41. Stranka odpre ponudbo, plačilo, potrditev dostave ali pogovor iz pregleda. Časovnica ob obstoječih statusih pokaže datume, ki jih hrani zgodovina prevoza. Prevoznik vidi današnje in prihajajoče termine, kadar jih naročilo vsebuje v strukturirani obliki. Skrbnik iz čakalne vrste odpre odobrene podrobnosti v stranskem panelu oziroma celozaslonskem oknu na telefonu. Filtri čakalne vrste ostanejo ob zapiranju odprtega zapisa.

Pogovor na namizju ostane ob seznamu niti. Na telefonu se odpre celozaslonsko okno, ki se prilagodi vidnemu delu brskalnika. Nova sporočila se pridobijo med rednim preverjanjem na 12 sekund ter ob vrnitvi v zavihek ali na omrežje. Sočasna zavihka si po branju pošljeta signal za ponovno preverjanje dejanskega stanja. Razpoložljivost starejših zapisov, plačila, provizije in izplačila še naprej izhajajo iz obstoječih poslovnih pravil in pravic.

## Uvedba po odobritvi

1. V Codespaces osveži vejo PR-ja in preveri povezani projekt z ukazom `npx --yes supabase db push --remote --dry-run`. Na projektu DZ Transport pričakuj `202612080020_workspace_conversation_context.sql` ter morebitne še čakajoče predhodne migracije. Posebej preveri, da je migracija 019 že uporabljena ali vključena v istem zaporedju.
2. Po odobritvi uporabi pregledane migracije na pravem projektu. Nato združi PR in spremljaj Cloudflare objavo iz `main`. Nova okoljska spremenljivka ni potrebna.
3. Na uvajalni domeni uporabi ločene račune stranke, prevoznika in skrbnika z MFA. Preveri referenco gostujoče prijave, ponudbo, obvestilo in povratno povezavo iz e-pošte, potrjeno dodelitev, dvosmerni pogovor in odpiranje obvestila v dveh zavihkih. Preveri, da drug uporabnik ne more odpreti iste niti in da skrbnik nima dostopa do vsebine. S fizičnim telefonom preveri tipkovnico, starejša sporočila in ponovno povezavo. Plačilni preizkus izpelji z namenskim testnim Stripe okoljem in podpisanim testnim webhookom.
4. Pri regresiji povrni zadnjo odobreno Cloudflare gradnjo. Migracija 020 ohranja obstoječi podpis postopka za branje sporočil in čakalno vrsto, zato je predhodna gradnja združljiva s posodobljeno bazo. Ohrani podatke, obvestila in zgodovino branja.

Sintetični posnetki prikazujejo tri vloge ter klepet in obvestila na namizju in telefonu. Primerjava je v GitHub Actions. [Pred prenovo](https://github.com/girodayzzzz/DZ-Transport/actions/runs/48116927338/artifacts/16193213769).
