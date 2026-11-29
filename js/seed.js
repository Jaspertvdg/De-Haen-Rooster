// Voorbeelddata: ruim drie weken rooster rondom vandaag, zodat "vorige week", "morgen" enz. altijd te zien zijn.
import { uid, today, addDays, parse, toMin, fromMin, fmtLong } from './util.js';
import { ST, SWAP, WORK_TYPES } from './constants.js';

export const SEED_VERSION = 2;
const PASSWORD = 'dehaen';
const MIN = 60000;

// Medewerkers: Michel is bedrijfsmanager; Nils en Tom keuken; Alec en Lize spoelkeuken; de rest bediening.
const STAFF = [
  ['Michel', 'manager', null],
  ...['Anita', 'Benine', 'Bjorn', 'Dana', 'Fay', 'Jasper', 'Lucas', 'Romy', 'Ivone', 'Ole', 'Bram', 'Zoe', 'Sharon', 'Kate'].map((n) => [n, 'medewerker', 'bediening']),
  ['Nils', 'medewerker', 'keuken'], ['Tom', 'medewerker', 'keuken'],
  ['Alec', 'medewerker', 'spoelkeuken'], ['Lize', 'medewerker', 'spoelkeuken'],
];

// weekdag (0 = zondag) → [type, naam, start, eind, pauze]
const ROTA = {
  1: [['improductief', 'Nils', '09:00', '13:00', 0], ['improductief', 'Anita', '10:00', '12:00', 0]],
  2: [['bediening', 'Anita', '17:00', '22:00', 0], ['bediening', 'Benine', '17:00', '22:00', 0], ['bediening', 'Lucas', '17:00', '22:00', 0],
      ['keuken', 'Nils', '15:00', '22:00', 30], ['keuken', 'Tom', '16:00', '22:00', 30],
      ['spoelkeuken', 'Alec', '17:00', '22:00', 0]],
  3: [['bediening', 'Dana', '17:00', '22:00', 0], ['bediening', 'Fay', '17:00', '22:00', 0], ['bediening', 'Lucas', '17:00', '22:00', 0],
      ['keuken', 'Tom', '15:00', '22:00', 30], ['keuken', 'Nils', '17:00', '22:00', 0],
      ['spoelkeuken', 'Lize', '17:00', '22:00', 0]],
  4: [['bediening', 'Jasper', '17:00', '23:00', 30], ['bediening', 'Romy', '17:00', '22:00', 0], ['bediening', 'Ivone', '17:30', '22:00', 0], ['bediening', 'Ole', '17:00', '22:00', 0],
      ['keuken', 'Nils', '15:00', '22:00', 30], ['keuken', 'Tom', '16:00', '22:00', 30],
      ['spoelkeuken', 'Alec', '17:00', '22:00', 0]],
  5: [['bediening', 'Bram', '16:30', '23:30', 30], ['bediening', 'Zoe', '17:00', '23:00', 30], ['bediening', 'Sharon', '17:00', '22:00', 0], ['bediening', 'Kate', '17:00', '22:00', 0],
      ['bediening', 'Anita', '17:00', '22:00', 0], ['bediening', 'Lucas', '17:00', '23:00', 30],
      ['keuken', 'Nils', '15:00', '23:00', 30], ['keuken', 'Tom', '16:00', '23:00', 30],
      ['spoelkeuken', 'Lize', '17:00', '23:00', 30], ['spoelkeuken', 'Alec', '18:00', '23:00', 0]],
  6: [['bediening', 'Benine', '16:30', '23:30', 30], ['bediening', 'Bjorn', '16:30', '23:30', 30], ['bediening', 'Dana', '17:00', '23:00', 30],
      ['bediening', 'Fay', '17:00', '22:00', 0], ['bediening', 'Lucas', '17:00', '22:00', 0], ['bediening', 'Romy', '17:00', '23:00', 30],
      ['keuken', 'Nils', '15:00', '23:00', 30], ['keuken', 'Tom', '15:00', '23:00', 30],
      ['spoelkeuken', 'Alec', '17:00', '23:00', 30], ['spoelkeuken', 'Lize', '18:00', '23:00', 0]],
  0: [['bediening', 'Ivone', '11:30', '19:00', 30], ['bediening', 'Ole', '12:00', '19:00', 30], ['bediening', 'Bram', '12:00', '19:00', 30],
      ['keuken', 'Tom', '11:00', '19:00', 30], ['keuken', 'Nils', '11:30', '19:00', 30],
      ['spoelkeuken', 'Lize', '11:30', '19:00', 30]],
};

const AGENDA = { '-8': 'Fotoshoot nieuwe menukaart', '-1': 'Linda Mario kaarten Nijkerk', '3': 'Bedrijfsdiner Van Dijk (40 personen)', '6': 'Wijnproeverij met leverancier', '12': 'Kerstdiner Rotary (60 personen)' };

export function seed() {
  const t = today();
  const at = (off) => addDays(t, off);
  const users = STAFF.map(([name, role, dept]) => ({ id: 'u-' + name.toLowerCase(), name, email: `${name.toLowerCase()}@dehaen.nl`, password: PASSWORD, role, dept }));
  const byName = (n) => users.find((u) => u.name === n);

  const shifts = [];
  for (let off = -14; off <= 14; off++) {
    const date = at(off);
    const dow = parse(date).getDay();
    for (const [type, name, start, end, brk] of ROTA[dow] || []) {
      shifts.push({ id: uid(), date, type, userId: byName(name).id, start, end, brk, note: '', allDay: false, description: '' });
    }
    if (AGENDA[off]) shifts.push({ id: uid(), date, type: 'agenda', userId: null, start: '', end: '', brk: 0, note: '', allDay: true, description: AGENDA[off] });
  }

  const offsetOf = (s) => Math.round((parse(s.date) - parse(t)) / 86400000);
  const shiftOf = (name, minOff, maxOff = 99) => shifts.filter((s) => s.userId === byName(name).id && s.type !== 'agenda' && offsetOf(s) >= minOff && offsetOf(s) <= maxOff)
    .sort((a, b) => a.date.localeCompare(b.date))[0];
  const note = (name, off, text) => { const s = shiftOf(name, off, off); if (s) s.note = text; };
  note('Dana', 3, 'Opbouw tafels bedrijfsdiner');
  note('Lucas', 3, 'Tafels dekken bedrijfsdiner');
  note('Ivone', 0, 'Reservering 12 personen om 13:00');

  const now = Date.now();
  const manager = byName('Michel').id;

  // Onbeschikbaarheid
  const unavailability = [];
  const unav = (name, offs, o) => unavailability.push({
    id: uid(), userId: byName(name).id, dates: offs.map(at), allDay: true, start: '', end: '', reason: '',
    status: ST.WACHT, submittedAt: now - 5 * 3600 * MIN, decidedAt: null, decidedBy: null, managerNote: '', ...o,
  });
  // Goedgekeurd: Benine is dinsdag vrij (haar dienst die dag vervalt)
  const freeDay = at(2);
  for (let i = shifts.length - 1; i >= 0; i--) if (shifts[i].userId === byName('Benine').id && shifts[i].date === freeDay) shifts.splice(i, 1);
  unav('Benine', [2], { reason: 'Tentamen', status: ST.OK, decidedAt: now - 20 * 3600 * MIN, decidedBy: manager, submittedAt: now - 30 * 3600 * MIN });
  unav('Romy', [9, 10], { reason: 'Familiebezoek' });
  unav('Zoe', [5], { allDay: false, start: '17:00', end: '20:00', reason: 'Bruiloft van een vriend', submittedAt: now - 2 * 3600 * MIN });
  unav('Fay', [-6], { reason: 'Concert', status: ST.NEE, decidedAt: now - 7 * 86400000, decidedBy: manager, managerNote: 'Te druk, helaas.', submittedAt: now - 9 * 86400000 });

  // Ruilverzoeken
  const swaps = [];
  const swap = (fromName, shift, o) => swaps.push({
    id: uid(), shiftId: shift.id, fromUser: byName(fromName).id, toUser: null, swapShiftId: null, note: '', status: SWAP.OFFER,
    createdAt: now - 3 * 3600 * MIN, acceptedAt: null, decidedAt: null, decidedBy: null, managerNote: '', ...o,
  });
  swap('Bram', shiftOf('Bram', 4), { note: 'Ik heb die avond een verjaardag, wie wil overnemen?' });
  swap('Dana', shiftOf('Dana', 2), { toUser: byName('Jasper').id, swapShiftId: shiftOf('Jasper', 4).id, status: SWAP.ACCEPTED, acceptedAt: now - 1 * 3600 * MIN });
  swap('Lucas', shiftOf('Lucas', 3), { toUser: byName('Ole').id });

  // Uren: de afgelopen week ingevuld volgens rooster, twee afwijkingen wachten op goedkeuring
  const entries = [];
  const seen = new Set();
  for (const s of shifts) {
    const off = offsetOf(s);
    if (off >= 0 || off < -7 || !WORK_TYPES.includes(s.type)) continue;
    const k = s.userId + s.date;
    if (seen.has(k)) continue; seen.add(k);
    const e = { id: uid(), userId: s.userId, date: s.date, start: s.start, end: s.end, brk: s.brk, status: ST.OK, auto: true, submittedAt: now - Math.abs(off) * 86400000, decidedAt: now - Math.abs(off) * 86400000, decidedBy: null, managerNote: '' };
    if (off === -1 && s.userId === byName('Lucas').id) Object.assign(e, { end: fromMin(toMin(s.end) + 30), status: ST.WACHT, auto: false, decidedAt: null });
    if (off === -1 && s.userId === byName('Benine').id) Object.assign(e, { end: '00:00', status: ST.WACHT, auto: false, decidedAt: null });
    entries.push(e);
  }

  const notifications = [];
  const note_ = (userName, text, link, minAgo, read = false) => notifications.push({ id: uid(), userId: byName(userName).id, text, link, createdAt: now - minAgo * MIN, read });
  const lucasNext = shiftOf('Lucas', 3);
  note_('Lucas', `Je ruilverzoek met Ole staat open voor ${fmtLong(lucasNext.date)}.`, '#/ruilen', 180);
  note_('Lucas', `Nieuwe dienst op ${fmtLong(shiftOf('Lucas', 4).date)}: ${shiftOf('Lucas', 4).start} - ${shiftOf('Lucas', 4).end}`, '#/diensten', 600, true);
  note_('Ole', `Lucas wil een dienst met je ruilen (${fmtLong(lucasNext.date)}).`, '#/ruilen', 180);
  note_('Benine', 'Je onbeschikbaarheid (' + fmtLong(at(2)) + ') is goedgekeurd.', '#/beschikbaarheid', 20 * 60);
  note_('Jasper', 'Je ruilverzoek met Dana wacht op goedkeuring van de bedrijfsmanager.', '#/ruilen', 60);
  note_('Michel', 'Zoe vraagt onbeschikbaarheid aan.', '#/goedkeuringen/onbeschikbaarheid', 120);
  note_('Michel', 'Dana en Jasper willen hun diensten ruilen.', '#/goedkeuringen/ruilverzoeken', 60);
  note_('Michel', 'Lucas heeft uren ingevoerd die afwijken van het rooster.', '#/goedkeuringen/uren', 700);

  return { version: SEED_VERSION, settings: { autoApproveHours: true }, users, shifts, unavailability, swaps, entries, notifications };
}
