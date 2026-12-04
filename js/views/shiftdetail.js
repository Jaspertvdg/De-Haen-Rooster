// Detailscherm van een dienst (bottom sheet) met acties
import * as store from '../store.js';
import { esc, fmtLong, today, fmtHours, netMinutes, shiftTime, noEnd } from '../util.js';
import { TYPES, WORK_TYPES, SWAP_LABEL } from '../constants.js';
import { openModal } from '../ui.js';
import { openShiftForm } from './shiftform.js';
import { openSwapForm } from './swaps.js';
import { openEntryForm } from './hours.js';

export function openShiftDetail(id) {
  const s = store.entryById(id);
  if (!s) return;
  const me = store.me();
  const t = TYPES[s.type];
  const own = s.userId === me.id;
  const work = WORK_TYPES.includes(s.type) && !s.derived;
  const swap = s.derived ? null : store.swapFor(s.id);
  const rows = [
    ['Datum', fmtLong(s.date)],
    ['Tijd', shiftTime(s)],
    s.type === 'agenda' ? ['Omschrijving', esc(s.description)] : ['Medewerker', `${esc(store.displayName(s))}${!s.userId ? ' <span class="muted">(nog geen account)</span>' : ''}`],
    work && s.brk ? ['Pauze', `${s.brk} min`] : null,
    work && !s.allDay && !s.untilClose && s.end ? ['Werktijd', fmtHours(netMinutes(s.start, s.end, s.brk))] : null,
    work && noEnd(s) ? ['Eindtijd', `<span class="missing">Nog niet ingevuld</span>`] : null,
    s.note ? [s.derived ? 'Reden' : 'Notitie', esc(s.note)] : null,
    s.recurringId ? ['Herhaling', `Vaste dienst, ${store.recurringLabel(store.isoWeekday(s.date))}`] : null,
    swap ? ['Ruil', `${SWAP_LABEL[swap.status]}${swap.toUser ? ` (${esc(store.userName(swap.toUser))})` : ' (open aanbod)'}`] : null,
  ].filter(Boolean);

  const canSwap = work && own && s.date >= today() && !swap;
  const canHours = work && own && s.date <= today();
  const manager = store.isManager(me) && !s.derived;

  const m = openModal({
    title: t.label, variant: 'sheet', cancel: 'Sluit',
    body: `<div class="detail" style="--c:${t.color}">
        <div class="detail-head"><span class="detail-dot"></span><span>${t.label}</span></div>
        <dl class="detail-list">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
        <div class="detail-actions">
          ${canSwap ? `<button class="btn btn-primary btn-block" data-do="swap">Dienst ruilen</button>` : ''}
          ${canHours ? `<button class="btn btn-secondary btn-block" data-do="hours">Uren invoeren</button>` : ''}
          ${manager ? `<button class="btn ${noEnd(s) ? 'btn-primary' : 'btn-secondary'} btn-block" data-do="edit">${noEnd(s) ? 'Eindtijd toevoegen' : 'Wijzigen'}</button>` : ''}
        </div>
      </div>`,
  });
  m.el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-do]');
    if (!b) return;
    m.close();
    setTimeout(() => {
      if (b.dataset.do === 'swap') openSwapForm(s.id);
      if (b.dataset.do === 'hours') openEntryForm(s.date);
      if (b.dataset.do === 'edit') openShiftForm({ shiftId: s.id });
    }, 120);
  });
}
