// Mijn uren: overzicht per week/maand + invoer van gewerkte tijden
import * as store from '../store.js';
import { esc, today, addDays, addMonths, weekStart, monthStart, monthEnd, isoWeek, fmtDM, fmtShort, fmtLong, fmtHours, fmtRange, netMinutes, datesBetween, parse, DAGEN_KORT, MAANDEN, fmtStamp, span } from '../util.js';
import { ST } from '../constants.js';
import { openModal, toast, field, alertBox, statusChip, icon, confirmDialog } from '../ui.js';

let mode = 'week';
let anchor = today();

function range() {
  if (mode === 'week') { const f = weekStart(anchor); return [f, addDays(f, 6)]; }
  return [monthStart(anchor), monthEnd(anchor)];
}
function label() {
  const [f, t] = range();
  if (mode === 'week') return `Week ${isoWeek(f)} · ${fmtDM(f)} - ${fmtDM(t)}`;
  return `${MAANDEN[parse(f).getMonth()]} ${parse(f).getFullYear()}`;
}

function dayRow(date, me) {
  const sched = store.scheduleFor(me.id, date);
  const e = store.entryFor(me.id, date);
  const future = date > today();
  const d = parse(date);
  const sub = [];
  if (sched) sub.push(`<span class="muted">Rooster ${sched.untilClose ? `${sched.start} - ${sched.noEnd ? '?' : 'sluit'}` : fmtRange(sched.start, sched.end)}</span>`);
  let right = '';
  if (e) {
    sub.push(`<span>Gewerkt ${fmtRange(e.start, e.end)}${e.brk ? ` · pauze ${e.brk} min` : ''}</span>`);
    right = `<strong>${fmtHours(netMinutes(e.start, e.end, e.brk))}</strong>${statusChip(e.status)}`;
    if (e.status === ST.NEE && e.managerNote) sub.push(`<span class="req-sub">${esc(e.managerNote)}</span>`);
  } else if (sched) {
    right = future ? `<span class="muted">${fmtHours(sched.net)}</span>` : `<span class="todo">Nog invullen</span>`;
  } else sub.push('<span class="muted">Geen dienst</span>');
  const tappable = date <= today();
  const tag = tappable ? 'button type="button"' : 'div';
  return `<${tag} class="card day-row${date === today() ? ' is-today' : ''}${tappable ? '' : ' static'}" ${tappable ? `data-action="open-entry" data-date="${date}"` : ''}>
    <span class="day-date"><b>${DAGEN_KORT[d.getDay()]}</b>${d.getDate()}</span>
    <span class="day-body">${sub.join('')}</span>
    <span class="day-right">${right}</span>
  </${tag.split(' ')[0]}>`;
}

export default {
  id: 'uren',
  title: 'Mijn uren',
  actions: () => '',
  render(me) {
    const [from, to] = range();
    const dates = datesBetween(from, to);
    let worked = 0, pending = 0, planned = 0;
    for (const d of dates) {
      planned += store.scheduleFor(me.id, d)?.net || 0;
      const e = store.entryFor(me.id, d);
      if (!e) continue;
      const n = netMinutes(e.start, e.end, e.brk);
      if (e.status === ST.OK) worked += n; else if (e.status === ST.WACHT) pending += n;
    }
    const rows = dates.filter((d) => mode === 'week' || store.scheduleFor(me.id, d) || store.entryFor(me.id, d));
    return `<div class="seg" role="tablist">
        <button role="tab" aria-selected="${mode === 'week'}" class="${mode === 'week' ? 'active' : ''}" data-action="hours-mode" data-mode="week">Week</button>
        <button role="tab" aria-selected="${mode === 'maand'}" class="${mode === 'maand' ? 'active' : ''}" data-action="hours-mode" data-mode="maand">Maand</button>
      </div>
      <div class="daynav">
        <button class="icon-btn dark" data-action="hours-prev" aria-label="Vorige">${icon('left')}</button>
        <div class="daynav-title">${label()}</div>
        <button class="icon-btn dark" data-action="hours-next" aria-label="Volgende">${icon('right')}</button>
      </div>
      <section class="card summary" aria-label="Totaal">
        <div class="summary-main"><span class="summary-num">${fmtHours(worked)}</span><span class="muted">goedgekeurd gewerkt</span></div>
        <div class="summary-sub"><span>Gepland <b>${fmtHours(planned)}</b></span>${pending ? `<span>In afwachting <b>${fmtHours(pending)}</b></span>` : ''}</div>
      </section>
      <div class="stack tight">${rows.length ? rows.map((d) => dayRow(d, me)).join('') : '<div class="empty">Geen diensten of uren in deze periode.</div>'}</div>`;
  },
  handlers: {
    'hours-mode': (el) => { mode = el.dataset.mode; },
    'hours-prev': () => { anchor = mode === 'week' ? addDays(anchor, -7) : addMonths(anchor, -1); },
    'hours-next': () => { anchor = mode === 'week' ? addDays(anchor, 7) : addMonths(anchor, 1); },
    'open-entry': (el) => openEntryForm(el.dataset.date),
  },
};

export function openEntryForm(date) {
  const me = store.me();
  if (date > today()) { toast('Je kunt geen uren invoeren voor een dag in de toekomst.', 'error'); return; }
  const sched = store.scheduleFor(me.id, date);
  const existing = store.entryFor(me.id, date);
  const init = existing || (sched ? { start: sched.start, end: sched.end ?? '', brk: sched.brk || 0 } : { start: '', end: '', brk: 0 });
  const m = openModal({
    title: 'Uren invoeren',
    confirm: { label: 'Bewaar', onClick: () => { save(); return false; } },
    body: `<div class="sf">
      <div class="date-static">${fmtLong(date)}</div>
      ${sched ? (sched.untilClose ? `<p class="muted small">Rooster: ${sched.start} - ${sched.noEnd ? '?' : 'sluit'}. Vul zelf je eindtijd in; de bedrijfsmanager keurt die goed.</p>` : `<p class="muted small">Rooster: ${fmtRange(sched.start, sched.end)}${sched.brk ? ` · pauze ${sched.brk} min` : ''}. De geroosterde tijden zijn alvast ingevuld.</p>`) : '<p class="muted small">Op deze dag sta je niet ingeroosterd.</p>'}
      ${existing?.status === ST.NEE ? alertBox(`Afgewezen${existing.managerNote ? `: ${esc(existing.managerNote)}` : ''}. Pas de uren aan en verstuur opnieuw.`, 'warn') : ''}
      <div class="row2">
        ${field('Begintijd', `<input type="time" id="he-start" step="300" value="${init.start}">`, { id: 'he-start' })}
        ${field('Eindtijd', `<input type="time" id="he-end" step="300" value="${init.end}">`, { id: 'he-end' })}
      </div>
      ${field('Pauze', `<div class="suffix"><input type="number" id="he-brk" min="0" max="480" step="5" inputmode="numeric" value="${init.brk || 0}"><span>min</span></div>`, { id: 'he-brk', hint: 'Onbetaalde pauze; wordt van je werktijd afgetrokken.' })}
      <div id="he-total" class="total-line" aria-live="polite"></div>
      <div id="he-note" aria-live="polite"></div>
      <div id="he-error" class="form-error" role="alert"></div>
      ${existing ? '<button type="button" class="btn btn-danger-outline btn-block" id="he-delete">Invoer verwijderen</button>' : ''}
    </div>`,
  });
  const $ = m.$;
  const vals = () => ({ start: $('#he-start').value, end: $('#he-end').value, brk: Math.max(0, Math.round(Number($('#he-brk').value) || 0)) });
  function update() {
    const v = vals();
    if (!v.start || !v.end) { $('#he-total').textContent = ''; $('#he-note').innerHTML = ''; return; }
    $('#he-total').innerHTML = `Totaal: <strong>${fmtHours(netMinutes(v.start, v.end, v.brk))}</strong>`;
    const same = sched && sched.end !== null && sched.start === v.start && sched.end === v.end;
    $('#he-note').innerHTML = same && store.settings().autoApproveHours
      ? alertBox('Gelijk aan het rooster: wordt automatisch goedgekeurd.', 'ok')
      : alertBox(same ? 'De bedrijfsmanager keurt alle uren handmatig goed.' : sched?.untilClose ? (sched.noEnd ? 'Voor deze dienst staat nog geen eindtijd in het rooster: de bedrijfsmanager keurt je eindtijd goed.' : 'Dienst tot sluit: de bedrijfsmanager keurt je eindtijd goed.') : 'Wijkt af van het rooster: gaat ter goedkeuring naar de bedrijfsmanager.', 'info');
  }
  m.el.addEventListener('input', update);
  update();
  $('#he-delete')?.addEventListener('click', async () => {
    if (await confirmDialog({ title: 'Invoer verwijderen?', message: `Je ingevoerde uren van ${fmtLong(date)} worden verwijderd.`, confirm: 'Verwijderen', danger: true })) {
      store.deleteEntry(existing.id); toast('Invoer verwijderd'); m.close(true);
    }
  });
  function save() {
    const v = vals();
    const err = (t) => { $('#he-error').textContent = t; };
    if (!v.start || !v.end) return err('Vul een begin- en eindtijd in.');
    if (v.start === v.end) return err('Begin- en eindtijd mogen niet gelijk zijn.');
    if (v.brk >= span(v.start, v.end)) return err('De pauze is langer dan de dienst.');
    const e = store.saveEntry({ userId: me.id, date, ...v });
    toast(e.status === ST.OK ? 'Uren opgeslagen en goedgekeurd' : 'Uren verstuurd ter goedkeuring', 'ok');
    m.close(true);
  }
}
