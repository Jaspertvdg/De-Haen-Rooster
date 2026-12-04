// Rooster: per dag, per week of per maand
import * as store from '../store.js';
import { today, addDays, weekStart, monthStart, monthEnd, isoWeek, fmtLong, fmtShort, fmtDM, fmtHours, relLabel, shiftTime, compactTime, noEnd, span, parse, iso, esc, DAGEN_KORT, MAANDEN } from '../util.js';
import { TYPES, TYPE_ORDER, WORK_TYPES, DEPTS } from '../constants.js';
import { shiftCard, icon, openModal } from '../ui.js';
import { openShiftForm } from './shiftform.js';

const MODES = { dag: 'Dag', week: 'Week', maand: 'Maand' };
const WEEKDAYS = ['Ma', 'Di', 'Wo', 'Do', 'Vr', 'Za', 'Zo'];
const KEY = 'dehaen.rooster.weergave';

// Weergave en filter zijn een gemak per apparaat (localStorage), de datum is het ankerpunt voor alle drie.
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const write = () => { try { localStorage.setItem(KEY, JSON.stringify({ mode, mine, weekLayout, monthLayout })); } catch { /* privémodus */ } };
const saved = read();
let mode = MODES[saved.mode] ? saved.mode : 'dag';
let mine = !!saved.mine;
// Week: onder elkaar (verticaal) of als tabel met de dagen naast elkaar (horizontaal). Maand (manager): kalender of per medewerker.
let weekLayout = saved.weekLayout === 'horizontaal' ? 'horizontaal' : 'verticaal';
let monthLayout = saved.monthLayout === 'medewerkers' ? 'medewerkers' : 'kalender';
let date = today();
export const setRosterDate = (d) => { date = d; };

/** Zelfde dag-van-de-maand in een andere maand (31 januari + 1 maand = 28 februari). */
function addMonthsKeepDay(s, n) {
  const d = parse(s);
  const target = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(d.getDate(), last));
  return iso(target);
}
const shift = (n) => { date = mode === 'dag' ? addDays(date, n) : mode === 'week' ? addDays(date, 7 * n) : addMonthsKeepDay(date, n); };

const visible = (me) => (e) => !mine || e.userId === me.id;
const typeIdx = (e) => TYPE_ORDER.indexOf(e.type);

function title() {
  if (mode === 'dag') return `<span>${fmtLong(date)}</span><small>${relLabel(date)}</small>`;
  if (mode === 'week') { const f = weekStart(date); return `<span>Week ${isoWeek(f)}</span><small>${fmtDM(f)} - ${fmtDM(addDays(f, 6))}</small>`; }
  const d = parse(date);
  return `<span>${MAANDEN[d.getMonth()]} ${d.getFullYear()}</span>`;
}
const navLabel = { dag: ['Vorige dag', 'Volgende dag'], week: ['Vorige week', 'Volgende week'], maand: ['Vorige maand', 'Volgende maand'] };

// ---------- Dag ----------
function dayView(me) {
  const all = store.dayEntries(date).filter(visible(me));
  const by = {};
  for (const e of all) (by[e.type] ||= []).push(e);
  const groups = TYPE_ORDER.filter((k) => by[k]?.length);
  return groups.length ? groups.map((k) => `<section class="group" aria-label="${TYPES[k].label}">
      <h3 class="group-head" style="--c:${TYPES[k].color}"><span class="dot"></span>${TYPES[k].label}<span class="count">${by[k].length}</span></h3>
      ${by[k].map((s) => shiftCard(s, { you: me.id })).join('')}
    </section>`).join('')
    : `<div class="empty">${mine ? 'Je hebt geen diensten op deze dag.' : 'Geen diensten op deze dag.'}${store.isManager(me) ? '<br><button class="btn btn-secondary" data-action="roster-new">Dienst toevoegen</button>' : ''}</div>`;
}

// ---------- Week ----------
function miniRow(e, me) {
  const t = TYPES[e.type];
  const label = e.type === 'agenda' ? `${e.allDay ? 'Hele dag' : shiftTime(e)} – ${esc(e.description)}` : `${shiftTime(e)} ${esc(store.displayName(e))}`;
  const flag = !e.derived && noEnd(e) && store.isManager(me) ? '<span class="mini-flag">eindtijd invullen</span>' : '';
  return `<button type="button" class="mini${e.userId === me.id ? ' mine' : ''}" style="--c:${t.color}" data-action="open-shift" data-id="${esc(e.id)}"><span class="mini-bar"></span><span class="mini-text">${label}</span>${flag}</button>`;
}
function weekView(me) {
  const from = weekStart(date), to = addDays(from, 6);
  const map = store.rangeEntries(from, to);
  const t = today();
  let html = '';
  for (let i = 0; i < 7; i++) {
    const d = addDays(from, i);
    const list = (map.get(d) || []).filter(visible(me)).sort((a, b) => typeIdx(a) - typeIdx(b) || store.byStart(a, b));
    html += `<section class="week-day${d === t ? ' is-today' : ''}" aria-label="${fmtLong(d)}">
      <button type="button" class="week-head" data-action="roster-goto" data-date="${d}"><h3>${fmtLong(d)}</h3><span class="rel">${relLabel(d)}</span>${icon('right', 18)}</button>
      ${list.length ? `<div class="mini-list">${list.map((e) => miniRow(e, me)).join('')}</div>` : '<div class="week-empty">Geen diensten</div>'}
    </section>`;
  }
  return html;
}

// ---------- Maand ----------
function monthView(me) {
  const first = monthStart(date), last = monthEnd(date);
  const from = weekStart(first), to = addDays(weekStart(last), 6);
  const map = store.rangeEntries(from, to);
  const t = today(), month = parse(first).getMonth();
  let cells = '';
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const list = (map.get(d) || []).filter(visible(me));
    const counts = {};
    for (const e of list) counts[e.type] = (counts[e.type] || 0) + 1;
    const pills = TYPE_ORDER.filter((k) => counts[k]).map((k) => `<span class="m-pill" style="--c:${TYPES[k].color}" title="${TYPES[k].label}">${counts[k]}</span>`).join('');
    const label = `${fmtLong(d)}, ${list.length ? `${list.length} ${list.length === 1 ? 'regel' : 'regels'}` : 'geen diensten'}`;
    cells += `<button type="button" class="m-cell${parse(d).getMonth() !== month ? ' other' : ''}${d === t ? ' is-today' : ''}${d === date ? ' is-sel' : ''}" data-action="roster-goto" data-date="${d}" aria-label="${label}">
      <span class="m-num">${parse(d).getDate()}</span><span class="m-pills">${pills}</span></button>`;
  }
  const legend = TYPE_ORDER.map((k) => `<span class="m-leg"><span class="m-pill" style="--c:${TYPES[k].color}"></span>${TYPES[k].label}</span>`).join('');
  return `<div class="m-grid" role="grid">${WEEKDAYS.map((w) => `<span class="m-dow" role="columnheader">${w}</span>`).join('')}${cells}</div>
    <p class="m-hint muted small">Het getal in een kleur is het aantal diensten per afdeling. Tik op een dag om die dag te openen.</p>
    <div class="m-legend">${legend}</div>`;
}

// ---------- Tabel: medewerkers onder elkaar, dagen naast elkaar (week horizontaal, maand per medewerker) ----------
const LIGHT = new Set(['agenda', 'bediening', 'beschikbaar', 'spoelkeuken']); // donkere tekst op lichte kleuren
const workMinutes = (e) => (WORK_TYPES.includes(e.type) && !e.allDay && !e.untilClose && e.end ? Math.max(0, span(e.start, e.end) - (e.brk || 0)) : 0);

function matrixView(me, from, to, wide) {
  const manager = store.isManager(me);
  const dates = [];
  for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d);
  const map = store.rangeEntries(from, to);
  const t = today();
  const cells = new Map(), agenda = new Map(), unlinked = new Map();
  const add = (m, k, d, e) => { if (!m.has(k)) m.set(k, new Map()); const dm = m.get(k); if (!dm.has(d)) dm.set(d, []); dm.get(d).push(e); };
  for (const [d, list] of map) {
    for (const e of list) {
      if (e.type === 'agenda') { add(agenda, 'a', d, e); continue; }
      const key = store.personKey(e);
      if (!key) continue;
      add(cells, key, d, e);
      if (!e.userId && !unlinked.has(key)) unlinked.set(key, e.personName);
    }
  }
  // rijen: eerst alle accounts per afdeling (ook zonder diensten), dan namen zonder account
  const groups = [];
  const users = store.users();
  for (const dept of [...Object.keys(DEPTS), null]) {
    groups.push({ label: dept ? DEPTS[dept] : 'Management', rows: users.filter((u) => (u.dept || null) === dept).map((u) => ({ key: u.id, name: u.name, userId: u.id })) });
  }
  groups.push({ label: 'Zonder account', rows: [...unlinked].map(([key, name]) => ({ key, name, personName: name })).sort((a, b) => a.name.localeCompare(b.name, 'nl')) });
  const shown = groups.map((g) => ({ ...g, rows: g.rows.filter((r) => !mine || r.key === me.id) })).filter((g) => g.rows.length);

  const chip = (e) => {
    const c = TYPES[e.type].color;
    const text = e.type === 'onbeschikbaar' ? (wide ? (e.allDay ? 'Onbeschikbaar' : shiftTime(e)) : '×') : (wide ? shiftTime(e) : compactTime(e));
    // smalle cel: "16:30-23:30" past niet op één regel, dus begin- en eindtijd onder elkaar
    const parts = text.split('-');
    const html = !wide && e.type !== 'onbeschikbaar' && text.length > 6 && parts.length === 2 ? `${esc(parts[0])}<br>${esc(parts[1])}` : esc(text);
    return `<span class="mx-chip${LIGHT.has(e.type) ? ' light' : ''}" style="--c:${c}" title="${esc(`${TYPES[e.type].label}: ${shiftTime(e)}`)}">${html}</span>`;
  };
  const dayCls = (d) => `${[0, 6].includes(parse(d).getDay()) ? ' mx-we' : ''}${d === t ? ' mx-today' : ''}`;
  const cell = (row, d) => {
    const list = (cells.get(row.key)?.get(d) || []).sort((a, b) => TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type) || store.byStart(a, b));
    if (!list.length) {
      return manager ? `<td class="mx-c${dayCls(d)}"><button type="button" class="mx-add" data-action="matrix-add" data-date="${d}" data-user="${esc(row.userId || '')}" data-name="${esc(row.personName || '')}" aria-label="Dienst toevoegen voor ${esc(row.name)} op ${fmtLong(d)}"></button></td>` : `<td class="mx-c${dayCls(d)}"></td>`;
    }
    const one = list.length === 1;
    const act = one ? `data-action="open-shift" data-id="${esc(list[0].id)}"` : `data-action="roster-goto" data-date="${d}"`;
    return `<td class="mx-c${dayCls(d)}"><button type="button" class="mx-cell" ${act} aria-label="${esc(row.name)}, ${fmtLong(d)}: ${esc(list.map(shiftTime).join(', '))}">${list.map(chip).join('')}</button></td>`;
  };
  const stat = (row) => {
    let n = 0, mins = 0, open = false;
    for (const list of cells.get(row.key)?.values() || []) for (const e of list) {
      if (!WORK_TYPES.includes(e.type)) continue;
      n++; mins += workMinutes(e); if (e.untilClose || noEnd(e)) open = true;
    }
    return n ? `${n} ${n === 1 ? 'dienst' : 'diensten'}${mins ? ` · ${fmtHours(mins)}` : ''}${open ? '+' : ''}` : '–';
  };

  const head = dates.map((d) => `<th class="mx-day${dayCls(d)}" scope="col"><button type="button" data-action="roster-goto" data-date="${d}" aria-label="${fmtLong(d)}"><span>${DAGEN_KORT[parse(d).getDay()]}</span><b>${parse(d).getDate()}</b></button></th>`).join('');
  const agendaRow = !mine && agenda.size ? `<tr class="mx-agenda"><th class="mx-name" scope="row"><span class="mx-n">Agenda</span></th>${dates.map((d) => {
    const list = agenda.get('a')?.get(d) || [];
    return `<td class="mx-c${dayCls(d)}">${list.length ? `<button type="button" class="mx-cell" data-action="roster-goto" data-date="${d}" aria-label="${esc(list.map((e) => e.description).join(', '))}">${list.map((e) => `<span class="mx-chip light" style="--c:${TYPES.agenda.color}" title="${esc(e.description)}">${esc(e.description)}</span>`).join('')}</button>` : ''}</td>`;
  }).join('')}</tr>` : '';
  const body = shown.map((g) => `<tr class="mx-group"><th colspan="${dates.length + 1}" scope="colgroup">${g.label}</th></tr>${g.rows.map((r) => `<tr><th class="mx-name" scope="row"><span class="mx-n">${esc(r.name)}</span><small class="mx-stat">${stat(r)}</small></th>${dates.map((d) => cell(r, d)).join('')}</tr>`).join('')}`).join('');
  const legend = TYPE_ORDER.filter((k) => k !== 'agenda').map((k) => `<span class="m-leg"><span class="m-pill" style="--c:${TYPES[k].color}"></span>${TYPES[k].label}</span>`).join('');
  const colW = wide ? 112 : 48; // vaste kolombreedte: lange teksten worden afgekapt i.p.v. de kolom te rekken
  return `<div class="matrix-wrap"><table class="mx ${wide ? 'mx-wide' : 'mx-compact'}" style="width:${118 + dates.length * colW}px"><caption class="sr-only">Rooster per medewerker</caption>
      <colgroup><col style="width:118px">${dates.map(() => `<col style="width:${colW}px">`).join('')}</colgroup>
      <thead><tr><th class="mx-name mx-corner" scope="col">Medewerker</th>${head}</tr></thead><tbody>${agendaRow}${body || `<tr><td colspan="${dates.length + 1}" class="empty">Geen medewerkers om te tonen.</td></tr>`}</tbody></table></div>
    <div class="m-legend">${legend}</div>
    <p class="m-hint muted small">${wide ? '' : '17-22 = begin- en eindtijd, 17→ = tot sluit, 12-? = eindtijd nog niet ingevuld, × = onbeschikbaar. '}Onder elke naam staan het aantal diensten en de uren (met + als er diensten tot sluit of zonder eindtijd bij zitten). Tik op een dienst voor details${manager ? ', of op een lege plek om een dienst toe te voegen' : ''}.</p>`;
}

function body(me) {
  if (mode === 'dag') return dayView(me);
  if (mode === 'week') return weekLayout === 'horizontaal' ? matrixView(me, weekStart(date), addDays(weekStart(date), 6), true) : weekView(me);
  return store.isManager(me) && monthLayout === 'medewerkers' ? matrixView(me, monthStart(date), monthEnd(date), false) : monthView(me);
}
/** Kleine schakelaar onder Dag | Week | Maand: indeling van de week, of (voor de manager) van de maand. */
function layoutSwitch(me) {
  const seg = (items, active, action, label) => `<div class="seg seg-sm" role="tablist" aria-label="${label}">${items.map(([k, v]) =>
    `<button type="button" role="tab" aria-selected="${active === k}" class="${active === k ? 'active' : ''}" data-action="${action}" data-layout="${k}">${v}</button>`).join('')}</div>`;
  if (mode === 'week') return seg([['verticaal', 'Verticaal'], ['horizontaal', 'Horizontaal']], weekLayout, 'roster-weeklayout', 'Indeling van de week');
  if (mode === 'maand' && store.isManager(me)) return seg([['kalender', 'Kalender'], ['medewerkers', 'Medewerkers']], monthLayout, 'roster-monthlayout', 'Indeling van de maand');
  return '';
}

export default {
  id: 'rooster',
  title: 'Rooster',
  actions: (me) => `<label class="icon-btn" aria-label="Kies een datum" title="Kies een datum">${icon('calendar')}<input type="date" class="date-overlay" value="${date}" data-on-change="roster-pick" data-showpicker aria-label="Datum"></label>
    ${store.isManager(me) ? `<button class="icon-btn" data-action="roster-new" aria-label="Nieuwe dienst" title="Nieuwe dienst">${icon('plus')}</button>` : ''}`,
  render(me) {
    const [prev, next] = navLabel[mode];
    const todo = store.isManager(me) ? store.missingEnd() : [];
    const warn = todo.length ? `<section class="card banner warn" role="alert"><span class="banner-ico">${icon('alert', 22)}</span>
        <span class="banner-text"><strong>${todo.length} ${todo.length === 1 ? 'dienst heeft' : 'diensten hebben'} nog geen eindtijd</strong><small>Vul de eindtijd in, of kies “Tot sluit”.</small></span>
        <button class="btn btn-primary btn-sm" data-action="missing-open">Bekijken</button></section>` : '';
    return `${warn}<div class="seg" role="tablist" aria-label="Weergave">${Object.entries(MODES).map(([k, v]) =>
        `<button type="button" role="tab" aria-selected="${mode === k}" class="${mode === k ? 'active' : ''}" data-action="roster-mode" data-mode="${k}">${v}</button>`).join('')}</div>
      <div class="roster-tools">${layoutSwitch(me)}<button type="button" class="chip-toggle" aria-pressed="${mine}" data-action="roster-mine">${mine ? '✓ Alleen mijn diensten' : 'Alleen mijn diensten'}</button></div>
      <div class="daynav">
        <button class="icon-btn dark" data-action="roster-prev" aria-label="${prev}">${icon('left')}</button>
        <button class="daynav-title" data-action="roster-today" title="Naar vandaag">${title()}</button>
        <button class="icon-btn dark" data-action="roster-next" aria-label="${next}">${icon('right')}</button>
      </div>
      ${body(me)}`;
  },
  handlers: {
    'roster-mode': (el) => { mode = el.dataset.mode; write(); },
    'roster-mine': () => { mine = !mine; write(); },
    'roster-weeklayout': (el) => { weekLayout = el.dataset.layout; write(); },
    'roster-monthlayout': (el) => { monthLayout = el.dataset.layout; write(); },
    'matrix-add': (el) => openShiftForm({ date: el.dataset.date, userId: el.dataset.user, personName: el.dataset.name }),
    'roster-prev': () => shift(-1),
    'roster-next': () => shift(1),
    'roster-today': () => { date = today(); },
    'roster-goto': (el) => { date = el.dataset.date; mode = 'dag'; write(); window.scrollTo(0, 0); },
    'roster-new': () => openShiftForm({ date }),
    'missing-open': () => openMissing(),
    'roster-pick': (el) => { if (el.value) date = el.value; },
  },
};

/** Lijst van diensten zonder eindtijd; tikken opent het formulier om de eindtijd in te vullen. */
function openMissing() {
  const list = store.missingEnd();
  const m = openModal({
    title: 'Eindtijd invullen', variant: 'sheet', cancel: 'Sluit',
    body: list.length ? `<p class="muted small" style="margin-bottom:10px">Bij deze diensten staat alleen een begintijd. Tik op een dienst om de eindtijd in te vullen.</p><div class="pick-list">${list.map((s) => `<button class="pick-row" data-id="${esc(s.id)}" style="--c:${TYPES[s.type].color}"><span class="type-bar"></span><span><strong>${fmtShort(s.date)} · ${esc(store.displayName(s))}</strong><br><span class="muted">${shiftTime(s)} · ${TYPES[s.type].label}${s.recurringId ? ' · vaste dienst' : ''}</span></span></button>`).join('')}</div>` : '<div class="empty">Alle diensten hebben een eindtijd.</div>',
  });
  m.el.addEventListener('click', (e) => {
    const b = e.target.closest('.pick-row');
    if (b) { m.close(); setTimeout(() => openShiftForm({ shiftId: b.dataset.id }), 150); }
  });
}
