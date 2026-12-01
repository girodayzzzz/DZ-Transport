# Podrobnosti povpraševanja

Obstoječe povezave /tovor/?id=…, /en/load/?id=… in /de/fracht/?id=… še vedno uporabljajo isti javni ID. Posamezna objava prikazuje stanje in pregledane javne podatke, ki jih skrbnik vnese v obstoječi obrazec za objavo. Objavljene podrobnosti so ločene od izvornega povpraševanja. Pri starejših objavah se ohranijo že izbrani kraj ali država in kategorija. Dodatna polja se prikažejo po pregledu in vnosu skrbnika.

## Zemljevid in fotografije

Zemljevid uporablja lokalni imenik približnih točk in ne kliče zunanjega ponudnika. Pri kraju brez točke prikaže središče države z besedilno relacijo. Prikaz je shematski, brez cestnih kilometrov in časa vožnje. Skrbnik lahko javno objavi do tri pregledane fotografije. Brskalnik fotografijo pretvori v JPEG brez izvornih metapodatkov, Supabase pa zavrne dodatne slikovne metapodatke. Pri pregledu preveri, da fotografija vizualno ne prikazuje osebnih podatkov, naslovov ali registrskih tablic. Ne prenašaj izvornih opisov in navodil za prevzem v javni opis.

## Pravila dostopa in preklica

- Javni RPC vrača pregledane podatke, približno relacijo in stanje. Zasebni RPC za naslova preveri lastnika, skrbniško pravico ali izbranega prevoznika pri obstoječem potrjenem stanju. Če je naročilo plačljivo, rezervacija Checkout še ne odklene naslovov.
- Odobreni prevoznik na strani odda vprašanje in ponudbo. Lastnik zasebno vidi ponudbe za konkretni javni ID. Sprejem uporabi obstoječe postopke za običajno ponudbo ali Stripe Checkout. Klepet ostane v obstoječem zasebnem portalu.
- Lastnik lahko prekliče povpraševanje pred potrditvijo, če ni aktivne rezervacije plačila, Quick Deala ali naročila. Pri rezervaciji najprej uporabi obstoječi postopek v plačilih. Po potrditvi je na voljo obstoječi postopek odpovedi naročila.
- Preklic zaklene isto vrstico kot sprejem, oddaja ponudbe in začetek plačila. Umakne odprte ponudbe. Po preklicu stabilna javna povezava prikaže zaprto stanje, če objava ni skrita ali arhivirana.

## Vrstni red uvedbe

1. Na nepovezani testni bazi preizkusi migracije in preglej spremembe RPC.
2. Po odobritvi naprej uporabi migracijo `202612010015_transport_request_details.sql` v projektu Supabase. Preveri nove RPC in posodobljeno PostgREST shemo. Obstoječi RPC in poti ostanejo združljivi za staro gradnjo.
3. Šele nato združi PR oziroma objavi Cloudflare gradnjo iz združenega `main`. Preveri javno povezavo in ločeno prijavo lastnika, skrbnika ter prevoznikov. Pri preverjanju ne ustvarjaj plačil ali naročnin.
