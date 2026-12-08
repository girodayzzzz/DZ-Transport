# Portali DZ Transport

Stranka na pregledu vidi odprte ponudbe, plačilo in potrditev dostave, kadar obstoječi strežniški postopek dovoli dejanje. Prevoznik vidi aktivne dodelitve, termini so prikazani, kadar obstaja strukturiran datum. Ročno navedeni termin ostane v pogojih ponudbe. Obdelava plačila ali izplačila se prikazuje iz obstoječih podatkov Stripe in Supabase. Seštevki izplačil zajemajo prikazano zgodovino.

Skrbniška čakalna vrsta pokaže do 50 najstarejših čakajočih primerov na filter. Iskanje sprejme celotno referenco ali referenco gostujoče oddaje. Odprtje zapisa uporabi obstoječo skrbniško obravnavo. Skrbnik še vedno nima dostopa do vsebine zasebnega klepeta.

Obvestila se osvežujejo v vidnem zavihku, ob vrnitvi vanj in po ponovni povezavi. Števec je število neprebranih zapisov, ki jih dovoljuje RLS. Branje pogovora označi prikazana sporočila do strežniškega označevalca. Položaj v zgodovini se ohrani pri nalaganju starejših strani pogovora. Enak ponovni poskus pošiljanja uporablja isti identifikator. Zgodovinska obvestila brez povezave do zapisa se še vedno lahko označijo kot prebrana. Zaprti ali odvzeti pogovori ostanejo zaščiteni z obstoječimi pravili.

E-poštna opravila ohranijo obstoječe nastavitve za ponudbe in sporočila. Povezava vodi v portal in prek prijave do zapisa, dostop pa se preveri ob nalaganju. Pri začasni napaki obstoječa čakalna vrsta ponovno poskusi pošiljanje. Portal ne uporablja uspešne dostave e-pošte kot pogoja za prikaz dogodka.

## Uvedba in povrnitev

1. Na izolirani bazi preveri celotno zaporedje migracij, vključno s povezovanjem gostujočih zapisov iz PR #40. Pred objavo uporabi migracijo `202612080019_portal_workspace.sql`. Preglej pričakovani izpis `supabase db push --remote --dry-run` na pravem projektu.
2. Po odobritvi objavi iz združenega `main`. Nova gradnja uporablja obstoječe nastavitve Astro, Cloudflare, Supabase, Stripe in Resend. Pregled deluje z rezervnim prikazom za stare podatke, točen seznam ciljnih dogodkov pa potrebuje migracijo 019.
3. Na testni uvajalni domeni z ločenimi računi potrdi celoten potek ponudbe, Stripe testnega plačila, dodelitve, pogovora in dostave. Preveri še dejanski prihod e-pošte in povezavo iz nabiralnika, nihanje povezave na mobilniku ter stanje izplačila v testnem računu.
4. Pri regresiji objavi zadnjo odobreno Cloudflare gradnjo. Dodana polja, indekse in obvestila pusti v bazi, da se ohrani zgodovina branja. Starejša različica uporablja obstoječa imena RPC in e-poštno čakalno vrsto, nova ciljna obvestila pa lahko prikaže brez novih oznak. Po odpravi regresije objavi popravljeno gradnjo. Povratni SQL, ki bi brisal zgodovino ali upravičene spremembe, ni del postopka.

Preizkusi PR uporabljajo lokalno PostgreSQL ter nadomestne odzive Supabase, Stripe in Resend. Posnetki v GitHub Actions prikazujejo razvojne podatke, zato ne vsebujejo dejanskih transakcij ali osebnih podatkov.
