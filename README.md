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

De voorbeelddata (ruim 3 weken rooster, aanvragen, ruilverzoeken, uren, meldingen) wordt bij de eerste start gegenereerd rondom de huidige datum. Opnieuw laden: menu → Medewerkers → "Voorbeelddata opnieuw laden".

## Belangrijk: dit is een demo-backend

De data staat nu in `localStorage` van de browser (`js/store.js`). Dat betekent: **geen gedeelde data tussen apparaten, geen echte beveiliging** (wachtwoorden staan leesbaar in de demo-data) en **geen push-meldingen** (meldingen zijn in-app: belletje in de header + melding bij openen).

Voor productie met Supabase:

1. Maak een Supabase-project en draai `supabase/schema.sql` (tabellen, RLS-beleid, `approve_swap()`; **nog niet uitgevoerd/getest**).
2. Vervang de functies in `js/store.js` door Supabase-aanroepen. De namen en velden komen overeen met het schema; schrijfacties worden asynchroon.
3. Vervang `login()`/`me()` door Supabase Auth (e-mail + wachtwoord). Het aanmaken van medewerkers vraagt een Edge Function met de service-role key.
4. Voor echte push-meldingen: Web Push + een Edge Function.

## Structuur

```
index.html, manifest.webmanifest, sw.js
css/app.css                 huisstijl
js/app.js                   router, shell, header, hamburgermenu, login
js/store.js                 data + bedrijfslogica (goedkeuren, ruilen, uren, meldingen)
js/seed.js                  voorbeelddata
js/util.js                  datum-/tijdhulpjes (NL)
js/ui.js, js/constants.js   iconen, modals, kaarten; afdelingskleuren
js/views/                   schermen (mine, roster, shiftform, availability, swaps, hours, approvals, employees, notifications)
supabase/schema.sql         database-ontwerp
assets/                     logo + app-iconen
```

## Gedragsregels

- **Uren**: voorgevuld met het rooster; gelijk aan rooster → automatisch goedgekeurd (instelling voor de manager: Goedkeuringen → Uren); afwijking → ter goedkeuring.
- **Ruilen**: Aangeboden → Geaccepteerd door collega → Goedgekeurd/Afgewezen. Het rooster wordt pas bij goedkeuring door de manager aangepast.
- **Waarschuwing**: een manager die iemand inroostert op een (goedgekeurde) onbeschikbare dag of tijd krijgt een waarschuwing en kan bewust doorgaan.
- De hint "Je kan het rooster tot maximaal 2 uur" staat onder elk type in "Nieuwe dienst"; de regel wordt (nog) niet afgedwongen, omdat niet vaststaat wat er precies mee bedoeld wordt.
