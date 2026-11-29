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

- **Demo-modus** (standaard, `js/config.js` leeg): alles staat in `localStorage` van de browser, met voorbeelddata en de demo-accounts hierboven. Geen gedeelde data tussen apparaten.
- **Supabase-modus** (`js/config.js` ingevuld): echte inlog (Supabase Auth), gedeelde database (Postgres met Row Level Security), alle apparaten zien hetzelfde rooster. Wijzigingen van collega's verschijnen binnen 30 seconden of zodra je terugkeert naar de app.

## Koppelen aan Supabase

1. **Project maken** op <https://supabase.com> (kies een regio in de EU, bijv. Frankfurt).
2. **Database inrichten:** Supabase → *SQL Editor* → plak de inhoud van `supabase/schema.sql` → *Run*. Dit maakt de tabellen, de rechten per rol en de trigger die bij elke nieuwe inlog een profiel aanmaakt. **De allereerste gebruiker wordt automatisch bedrijfsmanager.**
3. **Aanmelden uitzetten:** *Authentication → Sign In / Providers* (of *Settings*) → zet "Allow new users to sign up" **uit**. Anders kan iedereen met de publieke key zelf een account maken.
4. **Eerste manager:** *Authentication → Users → Add user → Create new user* (e-mail + wachtwoord, "Auto Confirm User" aan). Maak dit account als eerste aan: dat is Michel.
5. **Edge Function plaatsen** (nodig om medewerkers in de app aan te maken/wijzigen/verwijderen, omdat dat de geheime service-role key vraagt):
   ```bash
   npx supabase login
   npx supabase functions deploy manage-users --project-ref <project-ref>
   ```
   De project-ref staat in je project-URL (`https://<project-ref>.supabase.co`).
6. **Koppelen:** vul in `js/config.js` de *Project URL* en de *anon public* key in (*Project Settings → API*). De anon key is bedoeld voor in de browser; zet hier **nooit** de `service_role` key neer. Commit en push; de app gebruikt vanaf dan Supabase.
7. **Medewerkers toevoegen:** in de app via menu → Medewerkers → "+", of alle 19 tegelijk met `supabase/import-users.mjs` (zie het bestand; pas eerst de e-mailadressen in `supabase/staff.json` aan). Iedereen kan het wachtwoord wijzigen via menu → Wachtwoord wijzigen.

Zo werkt het intern: `js/store.js` houdt de gegevens in het geheugen, `js/remote.js` vertaalt naar de tabellen en schrijft alleen gewijzigde rijen weg (nieuw = `insert`, gewijzigd = `update`, weg = `delete`). Mislukt een schrijfactie (bijv. geen rechten of geen verbinding), dan toont de app een melding en wordt de stand van de server opnieuw geladen. De Supabase-bibliotheek staat in `vendor/` (v2.119.0), zodat de app ook zonder externe CDN laadt.

### Bekende beperkingen (Supabase-modus)

- Niet getest tegen een echt Supabase-project: de koppeling is getest tegen een nagebootste Supabase (mapping, schrijven, fouten, verversen). Verwacht dat er bij de eerste echte start nog een instelling of rechtenregel gecorrigeerd moet worden.
- Uren die gelijk zijn aan het rooster worden door de app zelf als goedgekeurd gemarkeerd; een medewerker met technische kennis kan dit via de API ook voor andere uren doen. Ruilverzoeken veranderen het rooster alleen als een manager ze goedkeurt (alleen managers mogen diensten schrijven).
- Geen push-meldingen: meldingen staan in de app (belletje in de header).
- Geschiedenis: de app laadt diensten en uren van de afgelopen 120 dagen en alle toekomstige.

## Structuur

```
index.html, manifest.webmanifest, sw.js
css/app.css                 huisstijl
js/app.js                   router, shell, header, hamburgermenu, login
js/store.js                 data + bedrijfslogica (goedkeuren, ruilen, uren, meldingen)
js/remote.js, js/config.js  Supabase-koppeling + instellingen
js/seed.js                  voorbeelddata
js/util.js                  datum-/tijdhulpjes (NL)
js/ui.js, js/constants.js   iconen, modals, kaarten; afdelingskleuren
js/views/                   schermen (mine, roster, shiftform, availability, swaps, hours, approvals, employees, notifications)
supabase/                   schema.sql, functions/manage-users, import-users.mjs, staff.json
vendor/                     supabase-js (UMD)
assets/                     logo + app-iconen
```

## Gedragsregels

- **Uren**: voorgevuld met het rooster; gelijk aan rooster → automatisch goedgekeurd (instelling voor de manager: Goedkeuringen → Uren); afwijking → ter goedkeuring.
- **Ruilen**: Aangeboden → Geaccepteerd door collega → Goedgekeurd/Afgewezen. Het rooster wordt pas bij goedkeuring door de manager aangepast.
- **Waarschuwing**: een manager die iemand inroostert op een (goedgekeurde) onbeschikbare dag of tijd krijgt een waarschuwing en kan bewust doorgaan.
- De hint "Je kan het rooster tot maximaal 2 uur" staat onder elk type in "Nieuwe dienst"; de regel wordt (nog) niet afgedwongen, omdat niet vaststaat wat er precies mee bedoeld wordt.
