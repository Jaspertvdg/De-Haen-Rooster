// Rooster: dagoverzicht van alle medewerkers, gegroepeerd per afdeling
import * as store from '../store.js';
import { today, addDays, fmtLong, relLabel } from '../util.js';
import { TYPES, TYPE_ORDER } from '../constants.js';
import { shiftCard, icon } from '../ui.js';
import { openShiftForm } from './shiftform.js';

let date = today();
export const setRosterDate = (d) => { date = d; };

export default {
  id: 'rooster',
  title: 'Rooster',
  actions: (me) => `<label class="icon-btn" aria-label="Kies een datum" title="Kies een datum">${icon('calendar')}<input type="date" class="date-overlay" value="${date}" data-on-change="roster-pick" data-showpicker aria-label="Datum"></label>
    ${store.isManager(me) ? `<button class="icon-btn" data-action="roster-new" aria-label="Nieuwe dienst" title="Nieuwe dienst">${icon('plus')}</button>` : ''}`,
  render(me) {
    const all = store.dayEntries(date);
    const by = {};
    for (const e of all) (by[e.type] ||= []).push(e);
    const groups = TYPE_ORDER.filter((k) => by[k]?.length);
    const rel = relLabel(date);
    return `<div class="daynav">
        <button class="icon-btn dark" data-action="roster-prev" aria-label="Vorige dag">${icon('left')}</button>
        <button class="daynav-title" data-action="roster-today" title="Naar vandaag"><span>${fmtLong(date)}</span><small>${rel}</small></button>
        <button class="icon-btn dark" data-action="roster-next" aria-label="Volgende dag">${icon('right')}</button>
      </div>
      ${groups.length ? groups.map((k) => `<section class="group" aria-label="${TYPES[k].label}">
          <h3 class="group-head" style="--c:${TYPES[k].color}"><span class="dot"></span>${TYPES[k].label}<span class="count">${by[k].length}</span></h3>
          ${by[k].map((s) => shiftCard(s, { you: me.id })).join('')}
        </section>`).join('')
      : `<div class="empty">Geen diensten op deze dag.${store.isManager(me) ? '<br><button class="btn btn-secondary" data-action="roster-new">Dienst toevoegen</button>' : ''}</div>`}`;
  },
  handlers: {
    'roster-prev': () => { date = addDays(date, -1); },
    'roster-next': () => { date = addDays(date, 1); },
    'roster-today': () => { date = today(); },
    'roster-new': () => openShiftForm({ date }),
    'roster-pick': (el) => { if (el.value) date = el.value; },
  },
};
