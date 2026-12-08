# Rooster De Haen

Mobile-first roosterapp (PWA, werkt ook op desktop) voor medewerkers en bedrijfsmanagers van restaurant De Haen.
Alle teksten zijn Nederlands, datums in Nederlandse notatie ("Zaterdag 28 November").

## Starten

Geen build-stap nodig (vanilla JS, ES-modules). Serveer de map via http(s):

```bash
cd rooster-de-haen
python3 -m http.server 8123
```

Open daarna <http://localhost:8123>. Installeren als app kan via de browser ("Toevoegen aan beginscherm" / "App installeren"); de service worker maakt de app offline beschikbaar. Voor installatie op een telefoon is https nodig (localhost telt als veilig).

### Demo-accounts (wachtwoord: `dehaen`)

| Rol | E-mail |
| --- | --- |
| Bedrijfsmanager | `michel@dehaen.nl` |
| Medewerker | `lucas@dehaen.nl` (bediening), `nils@dehaen.nl` (keuken), `alec@dehaen.nl` (spoelkeuken); ook de overige collega's, bijv. `anita@dehaen.nl` |

In demo-modus wordt voorbeelddata (ruim 3 weken rooster, aanvragen, ruilverzoeken, uren, meldingen) bij de eerste start gegenereerd rondom de huidige datum. Opnieuw laden: menu → Medewerkers → "Voorbeelddata opnieuw laden".

## Twee modi

- **Demo-modus** (`js/config.js` leeg): alles staat in `localStorage` van de browser, met voorbeelddata en de demo-accounts hierboven. Geen gedeelde data tussen apparaten.
- **Supabase-modus** (`js/config.js` ingevuld): echte inlog (Supabase Auth), gedeelde database (Postgres met Row Level Security), alle apparaten zien hetzelfde rooster. Wijzigingen van collega's verschijnen binnen 30 seconden of zodra je terugkeert naar de app.

## Koppelen aan Supabase

1. **Project maken** op <https://supabase.com> (kies een regio in de EU, bijv. Frankfurt).
2. **Database inrichten** (Supabase → *SQL Editor*, plakken, *Run*):
   - Nieuw, leeg project: `supabase/schema.sql`.
   - Heb je een oudere versie van het schema al uitgevoerd? Draai dan de migraties in `supabase/migrations/` die je nog niet hebt gedraaid, op volgorde (`002_accounts_push.sql`, `003_rooster_namen.sql`, `004_vaste_diensten.sql`, `005_eindtijd_ontbreekt.sql`, `006_volgorde_vrij.sql`, `007_wie_vrij.sql`, `008_pauze_vast_en_accenten.sql`). Bestaande accounts blijven werken.
3. **Eerste manager:** *Authentication → Users → Add user* (e-mail + wachtwoord, "Auto Confirm User" aan). Maak dit account **voordat** je aanmelden aanzet: de allereerste gebruiker wordt automatisch bedrijfsmanager.
4. **Aanmelden:** *Authentication → Sign In / Providers*: laat "Allow new users to sign up" **aan** en zet "Confirm email" **uit** (de ingebouwde mailservice van Supabase verstuurt maar een paar mails per uur). Nieuwe aanmeldingen zien niets totdat een manager ze goedkeurt.
5. **Edge Functions plaatsen** (Supabase-website: *Edge Functions → Deploy a new function → Via Editor*, of met de CLI):
   ```bash
   npx supabase login
   npx supabase functions deploy manage-users --project-ref <project-ref>
   npx supabase functions deploy send-push    --project-ref <project-ref>
   ```
   - `manage-users`: medewerkers aanmaken/wijzigen/verwijderen vanuit de app.
   - `send-push`: verstuurt de pushmeldingen. Maak eerst een eigen sleutelpaar (`npx web-push generate-vapid-keys`), zet de publieke sleutel in `js/config.js` en stel dan drie **secrets** in (*Edge Functions → Secrets*): `VAPID_PUBLIC_KEY` (dezelfde waarde als `VAPID_PUBLIC_KEY` in `js/config.js`), `VAPID_PRIVATE_KEY` (de bijbehorende privésleutel, nergens anders bewaren) en `VAPID_SUBJECT` (bijv. `mailto:info@jouwdomein.nl`). Nieuwe sleutels maken: `npx web-push generate-vapid-keys`; zet de publieke in `js/config.js` en in de secret.
6. **Koppelen:** `js/config.js` bevat de Project URL, de publieke (publishable/anon) key en de publieke VAPID-sleutel. Zet hier **nooit** de service_role/secret key of de VAPID-privésleutel neer.
7. **Medewerkers:** laat ze zelf een account aanmaken (inlogscherm → "Account aanmaken") en keur ze goed onder Goedkeuringen → Aanmeldingen, of maak ze aan via menu → Medewerkers → "+", of alle 19 tegelijk met `supabase/import-users.mjs` (pas eerst `supabase/staff.json` aan). Iedereen kan het wachtwoord wijzigen via menu → Wachtwoord wijzigen.

Zo werkt het intern: `js/store.js` houdt de gegevens in het geheugen, `js/remote.js` vertaalt naar de tabellen en schrijft alleen gewijzigde rijen weg (nieuw = `insert`, gewijzigd = `update`, weg = `delete`). Mislukt een schrijfactie, dan toont de app een melding en wordt de stand van de server opnieuw geladen. Elke 30 seconden en bij terugkeren naar de app wordt de nieuwste stand opgehaald. De Supabase-bibliotheek staat in `vendor/` (v2.119.0).

### Rooster importeren

`supabase/import-rooster.sql` bevat het rooster uit `Rooster de Haen.xlsx`: week 22 t/m 51 van 2026 (1 juni t/m 20 december), omgezet naar diensten. Uitvoeren (na migratie 003): Supabase → SQL Editor → plakken → Run. Het script stopt zonder iets toe te voegen als je het een tweede keer draait of er al diensten in die periode staan.

Zo is het Excel-bestand gelezen:
- Twee cellen per dag: begintijd en eindtijd. `18.00` + `22.00` = dienst van 18:00 tot 22:00.
- Eindtijd `sluit` = **tot sluit**.
- Eindtijd `afwas` = dienst bij de **spoelkeuken**, tot sluit. Eindtijd `keuken` = dienst in de **keuken**, tot sluit.
- Eindtijd als tekst bij een feest of locatie (`20.00 kelder`, `20.30 party`, `19.30 feest`) = tot sluit, met die tekst als notitie. Een begintijd zonder eindtijd = eindtijd nog niet ingevuld (geen "tot sluit"); de manager vult die in.
- `x` = die dag niet beschikbaar: goedgekeurde onbeschikbaarheid (opeenvolgende dagen als één periode), zonder reden of bronvermelding.
- De regel "Bijzonder" (Gesloten, Big band, repair club, kelder feest, ...) = agenda-items voor de hele dag.
- Afdeling per persoon: Nils en Tom keuken, Alec, Lize en Milo spoelkeuken, de rest bediening.
- Niet overgenomen (onduidelijk): Nils op 29 oktober (`Werken` zonder tijd) en Jasper op 20 november (alleen `sluit`, geen begintijd).

**Vaste diensten importeren.** `supabase/import-vaste-diensten.sql` zet het vaste weekpatroon uit de laatste tab (zonder weeknummer) als vaste diensten: 27 diensten en 4 agenda-items (Gesloten maandag en zondag, Big band woensdag, Repair club zaterdag), geldig vanaf maandag 21 december 2026. Uitvoeren na migratie 004. De diensten zelf worden automatisch voor de komende 12 weken aangemaakt.

**Koppelen op voornaam.** De diensten staan eerst onder alleen de voornaam. Wie een account aanmaakt vult alleen zijn voornaam in; zodra de manager dat account goedkeurt, worden alle diensten en onbeschikbare dagen met die voornaam (hoofdletters maken niet uit) aan het account gekoppeld. Bestaat er al een goedgekeurd account met die voornaam, dan gebeurt het koppelen meteen aan het eind van het importscript. Hoort een voornaam bij twee accounts, dan wordt er niets gekoppeld en waarschuwt de goedkeuringskaart de manager. Onder Medewerkers staat een lijst met namen in het rooster die nog geen account hebben.

### Aanmelden met goedkeuring

Een nieuw account heeft status `in_afwachting` en ziet alleen een wachtscherm. Alle tabellen zijn in de database afgeschermd (Row Level Security): pas na goedkeuring door een manager kan het account iets lezen of schrijven. De manager kiest bij het goedkeuren de afdeling (bediening, keuken, spoelkeuken) en de rol. Accounts die de manager zelf aanmaakt zijn meteen goedgekeurd. De rol "manager" kan niemand zichzelf geven.

### Pushmeldingen

Meldingen in de app (belletje) worden ook als echte pushmelding verstuurd naar toestellen waarop de gebruiker meldingen heeft aangezet (menu → Meldingen → "Aanzetten", of de uitnodiging op Mijn diensten). De app roept na het aanmaken van meldingen de Edge Function `send-push` aan; die verstuurt elke melding precies één keer. Op een **iPhone** werken pushmeldingen alleen als de app op het beginscherm staat (iOS 16.4 of nieuwer). Bij uitloggen krijgt dat toestel geen meldingen meer voor die gebruiker.

### App installeren

Op Android/Chrome en desktop biedt de browser een installatieknop (de app toont "Installeren"). Op een iPhone laat de app stap voor stap zien hoe je hem via Safari op het beginscherm zet (banner op Mijn diensten, inlogscherm en menu).

### Bekende beperkingen (Supabase-modus)

- De Supabase-koppeling is niet tegen een echt Supabase-project getest, wel tegen een nagebootste Supabase, en het schema en de rechten zijn uitgevoerd en getest op een echte Postgres 16. De Edge Functions zijn niet uitgevoerd (geen Deno beschikbaar) en echte pushberichten naar een telefoon zijn niet geprobeerd.
- Uren die gelijk zijn aan het rooster worden door de app zelf als goedgekeurd gemarkeerd; een medewerker met technische kennis kan dit via de API ook voor andere uren doen. Ruilverzoeken veranderen het rooster alleen als een manager ze goedkeurt (alleen managers mogen diensten schrijven).
- Iedereen die is goedgekeurd kan meldingen aanmaken voor collega's (nodig voor de werking van de app); dat kan dus ook misbruikt worden voor spam.
- De app laadt diensten en uren van de afgelopen 120 dagen en alle toekomstige.

## Structuur

```
index.html, manifest.webmanifest, sw.js
css/app.css                 huisstijl
js/app.js                   router, shell, header, hamburgermenu, login
js/store.js                 data + bedrijfslogica (goedkeuren, ruilen, uren, meldingen)
js/remote.js, js/config.js  Supabase-koppeling + instellingen
js/install.js, js/pushui.js app installeren, pushmeldingen (knoppen/kaarten)
js/seed.js                  voorbeelddata
js/util.js                  datum-/tijdhulpjes (NL)
js/ui.js, js/constants.js   iconen, modals, kaarten; afdelingskleuren
js/views/                   schermen (mine, roster, shiftform, availability, swaps, hours, approvals, employees, notifications, vast)
supabase/                   schema.sql, migrations/, functions/ (manage-users, send-push), import-rooster.sql, import-users.mjs, staff.json
vendor/                     supabase-js (UMD)
assets/                     logo + app-iconen
```

## Gedragsregels

- **Uren**: voorgevuld met het rooster; medewerkers kunnen een onbetaalde **pauze** invullen (wordt van de werktijd afgetrokken). Begin- en eindtijd gelijk aan het rooster → automatisch goedgekeurd (instelling voor de manager: Goedkeuringen → Uren; de pauze telt niet mee voor die vergelijking); afwijking → ter goedkeuring.
- **Rooster**: schakelaar **Dag | Week | Maand**. Week = alle 7 dagen onder elkaar met compacte regels; Maand = kalender met per dag het aantal diensten per afdeling (kleur). Tikken op een dag opent die dag. "Alleen mijn diensten" filtert alle drie de weergaven; weergave en filter worden per apparaat onthouden.
- **Vaste diensten**: de manager zet bij een dienst "Vaste dienst" aan; die wordt dan elke week herhaald (op dezelfde weekdag). De diensten voor de komende 12 weken worden automatisch aangemaakt en zijn gewone diensten (ruilen, uren). Bij wijzigen of verwijderen kies je: alleen deze dienst, of deze en alle volgende weken. "Vaste dienst" uitzetten of stoppen via menu → Vaste diensten laat de reeks eindigen. Vereist migratie 004; zonder die migratie verbergt de app deze onderdelen.
- **Rooster per week**: onder Week kies je **Verticaal** (de dagen onder elkaar) of **Horizontaal** (een tabel met de medewerkers onder elkaar en de 7 dagen naast elkaar, per afdeling gegroepeerd, met het aantal diensten en uren per persoon). **Maand per medewerker** (alleen bedrijfsmanager): onder Maand kies je **Medewerkers**; dan staan alle medewerkers onder elkaar en de dagen van de maand naast elkaar, met per persoon het aantal diensten en de uren. Namen uit het rooster zonder account staan onder "Zonder account". In beide tabellen tik je op een dienst voor details, en de manager op een lege plek om een dienst toe te voegen voor die persoon en dag. De keuze wordt per apparaat onthouden.
- **Gewerkte uren per maand** (manager): menu → Medewerkers → tabblad **Gewerkte uren**. Per medewerker de goedgekeurde uren van de gekozen maand (na aftrek van pauze), met de uren die nog op goedkeuring wachten, het geplande aantal uren en het aantal dagen waarvoor nog geen uren zijn ingevoerd. Met de pijltjes blader je naar voorgaande maanden; tik op een medewerker voor de dagen van die maand en een overzicht van de afgelopen 12 maanden. De app laadt de ingevoerde uren van ruim een jaar terug. Het tabblad **Medewerkers** bevat de lijst om medewerkers te bewerken.
- **Uren corrigeren door de manager**: verwijder je een dienst waarvoor de medewerker al uren heeft ingevoerd, dan vraagt de app of die uren ook weg moeten (anders tellen ze nog mee in de gewerkte uren). Ook kan de manager onder Medewerkers → Gewerkte uren → medewerker bij elke dag op **Verwijderen** tikken; de medewerker krijgt dan een melding.
- **Vaste diensten wijzigen en pauze** (manager): in het scherm Vaste diensten tik je bij een vaste dienst op **Wijzigen** (ook via de horizontale tabel: tik op de dienst). Je kunt afdeling, weekdag, medewerker, tijden (of tot sluit), notitie en een **onbetaalde pauze** aanpassen; dat geldt voor alle komende diensten uit de reeks vanaf vandaag, wat al geweest is blijft staan. Verplaats je een vaste dienst naar een andere weekdag, dan worden de komende diensten opnieuw aangemaakt. De pauze kun je ook instellen bij het aanmaken (zet **Vaste dienst** aan, dan verschijnt het pauzeveld). De pauze staat bij de dienst, wordt voorgevuld bij het invoeren van uren en gaat af van de geplande uren. Vereist migratie 008; zonder die migratie ontbreekt het pauzeveld.
- **Namen met accenten**: voornamen worden zonder letten op hoofdletters en accenten vergeleken, dus diensten van "Bjorn" worden aan het account "Björn" gekoppeld. Migratie 008 koppelt de bestaande diensten, vaste diensten en onbeschikbare dagen meteen.
- **Wie vroeg ook vrij?**: bij een verzoek om vrij staat een uitklapbare lijst met per dag de namen van iedereen die die dag vrij vroeg, in volgorde van indienen en met de status (in afwachting of goedgekeurd). De manager ziet die lijst standaard uitgeklapt bij elk verzoek, een medewerker bij zijn eigen verzoek (ingeklapt) en ook in het aanvraagformulier voordat hij indient. Afgewezen verzoeken staan er niet bij en de reden van een collega is nooit zichtbaar. Voor medewerkers regelt de databasefunctie `day_requests()` (migratie 007) dit; wil je de namen niet delen, verwijder dan die functie (`drop function day_requests(date[])`), dan toont de app alleen nog het volgnummer.
- **Vaste diensten overzicht** (manager, menu → Vaste diensten): kies **Verticaal** (per weekdag een lijst met kaarten) of **Horizontaal** (een tabel met de medewerkers per afdeling onder elkaar en Ma t/m Zo naast elkaar, vaste agenda-items bovenin; een ! betekent dat de eindtijd nog ontbreekt). Tik op een vaste dienst voor details en om hem te stoppen. De keuze wordt per apparaat onthouden.
- **Volgorde bij vrij vragen**: bij elk verzoek om vrij staat per dag een rondje met een volgnummer (1, 2, 3, ...): hoeveelste er die dag vrij vraagt, op volgorde van indienen. De aanvrager ziet het bij zijn eigen verzoek (bij Beschikbaarheid), de manager bij elk verzoek (bij Goedkeuringen), en in het aanvraagformulier staat vooraf "als je dit nu aanvraagt, ben je nummer 3". Afgewezen verzoeken tellen niet mee, dus een nummer kan oplopen of dalen als een eerder verzoek wordt afgewezen of ingetrokken. Medewerkers zien alleen het nummer en nooit de namen van collega's (de database rekent het uit). Vereist migratie 006; zonder die migratie ziet een medewerker geen nummers, de manager wel.
- **Eindtijd ontbreekt**: een dienst met alleen een begintijd (de eindtijd is nog niet bekend, en het is ook niet "tot sluit") toont "12:00 - ?". De bedrijfsmanager krijgt een gele melding bovenaan het rooster ("N diensten hebben nog geen eindtijd") met een lijst om ze in te vullen, een rode chip "eindtijd invullen" bij de dienst en een teller bij Rooster in het menu. Medewerkers zien alleen "12:00 - ?"; bij het invoeren van uren vullen ze hun eindtijd zelf in en de manager keurt die goed. Migratie 005 zet de vier diensten en twee vaste diensten uit het geïmporteerde rooster waar alleen een begintijd stond hiernaartoe terug.
- **Tot sluit**: de manager kan bij een dienst "Tot sluit" kiezen in plaats van een eindtijd ("17:00 - sluit"). De medewerker vult daarna zelf de eindtijd in bij de uren; die gaat altijd ter goedkeuring naar de manager.
- **Ruilen**: Aangeboden → Geaccepteerd door collega → Goedgekeurd/Afgewezen. Het rooster wordt pas bij goedkeuring door de manager aangepast.
- **Waarschuwing**: een manager die iemand inroostert op een (goedgekeurde) onbeschikbare dag of tijd krijgt een waarschuwing en kan bewust doorgaan.
- **Instellingen** (menu → Instellingen): weergave Automatisch/Licht/Donker (per toestel), per soort pushmelding aan/uit (rooster, ruilen, beschikbaarheid, uren; manager ook goedkeuringen) en de **werkherinnering**: op de dag zelf of de dag ervoor op een gekozen tijd, of een aantal uur voor de dienst. Niets ingesteld = alle meldingen en een herinnering op de dag zelf om 09:00. Vereist migratie 009 (zet ook pg_cron aan, die elke 5 minuten herinneringen klaarzet) en de nieuwste `send-push`, gedeployed met `--no-verify-jwt`; zonder migratie werkt alleen de weergavekeuze.
- De hint "Je kan het rooster tot maximaal 2 uur" staat onder elk type in "Nieuwe dienst"; de regel wordt (nog) niet afgedwongen, omdat niet vaststaat wat er precies mee bedoeld wordt.

## Bèta-omgeving

- Branch `main` is de live app; branch `beta` wordt gepubliceerd op `<link van de app>/beta/` (zie `.github/workflows/pages.yml`).
  Eenmalig instellen: GitHub → Settings → Pages → Build and deployment → Source: **GitHub Actions**.
- De bèta draait altijd met demodata in de eigen browser (eigen opslag, geen verbinding met Supabase), dus testen raakt nooit de echte gegevens.
  Bovenin staat een balk om te wisselen tussen bedrijfsmanager en medewerker.
- In de live app ziet alleen een bèta-tester de knop **Bèta-versie** in het menu (lijst in `js/beta.js`, als SHA-256 van het e-mailadres in kleine letters; uitrekenen met `printf '%s' 'naam@voorbeeld.nl' | sha256sum`).
- Werkwijze: wijzigingen eerst naar `beta`; pas na akkoord samenvoegen met `main`.
  Dezelfde bestanden draaien live en in de bèta: de service worker kiest zelf een eigen cachenaam en de workflow zet "(bèta)" in de naam van de bèta-app. Verhoog bij een release `VERSION` in `sw.js`.
