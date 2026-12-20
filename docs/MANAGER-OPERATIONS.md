# Managerjeva čakalna vrsta, zadolžitve in odzivnost

Pregled »Za ukrepanje« združuje nove oddaje, prejete dopolnitve, aktivne objave brez veljavnih ponudb in prevoze v teku. Števec velja za celoten razdelek. Odpiranje in zapiranje stranskega panela ohrani stanje seznama.

Manager z MFA lahko za odprto povpraševanje določi eno odprto zadolžitev in rok ali jo preda drugi osebi. Ob dodelitvi operater vidi samo svojo zadolžitev, referenco in rok v zavihku »Zadolžitve in opomniki«. Rok uporablja časovni pas Europe/Ljubljana. Opomniki so prikazani v portalu. Za opis zadolžitve uporabi podatke, potrebne za opravilo, brez osebnih podatkov stranke.

Odzivnost uporablja prvo zabeleženo objavo izbranega obdobja. Delež brez ponudbe v 24 urah zajema samo objave, ki so imele celih 24 ur za odziv. Povprečje zajema objave z zabeleženo prvo ponudbo. Testni oglasi in Quick Deal so izločeni. Za zapise brez časa prve objave meritve ni. Relacije so združene po državi prevzema in dostave. Seznam relacij izpostavi do 20 parov po številu zamujenih odzivov.

## Uvedba

Nova migracija je 202612200032_manager_operations.sql. Zahteva dosledno zgodovino migracij do vključno 202612200031_inquiry_revisions_and_carrier_profile.sql. Produkcijske korake izvede lastnik po pregledu PR-ja. Izvedi migracijo pred združitvijo, če Cloudflare samodejno objavi gradnjo z veje main.

    git fetch origin
    git switch --detach origin/codex/manager-operations
    npx --yes supabase login
    npx --yes supabase link --project-ref hgnwrtqpjxhidzeemaqb
    npx --yes supabase db push --remote --dry-run

Preveri ciljni projekt in seznam čakajočih migracij. Po odobritvi za isti commit zaženi **npx --yes supabase db push --remote**. Pri že združenem PR-ju uporabi **git switch --detach origin/main**. Po uspešni migraciji združi PR in preveri Cloudflare objavo ter prikaz z obstoječim računom Manager z MFA in dodeljenim operaterjem. Obstoječi stikali za njuna portala veljata tudi za nove prikaze.

Ob napaki gradnje vrni Cloudflare na zadnjo uspešno objavo oziroma pripravi revert PR. Migracija je aditivna. Ob povrnitvi gradnje lahko evidenca zadolžitev ostane v bazi.

Zasebna pravila se preverjajo v bazi. Dodelitev osebi je dovoljena samo za potrjene in odobrene administratorje in operaterje. Po predaji je opravilo vidno novemu skrbniku. Manager lahko pregleda zgodovino predaje in zaključka.
