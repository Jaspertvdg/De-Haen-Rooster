// Goedkeuringen (alleen bedrijfsmanager): één inbox met drie tabs
import * as store from '../store.js';
import { esc, fmtDateRanges, fmtShort, fmtLong, fmtRange, fmtHours, netMinutes, fmtStamp } from '../util.js';
import { ST, SWAP, ST_LABEL, SWAP_LABEL } from '../constants.js';
import { toast, tabs, empty, shiftLine, chip, alertBox } from '../ui.js';

let tab = 'unav';
const SLUG = { onbeschikbaarheid: 'unav', ruilverzoeken: 'swaps', uren: 'entries' };

const actionsHtml = (kind, id) => `
  <input type="text" class="remark" maxlength="200" placeholder="Opmerking (optioneel)" aria-label="Opmerking">
  <div class="req-actions two">
    <button class="btn btn-ok" data-action="approve" data-kind="${kind}" data-id="${id}">Goedkeuren</button>
    <button class="btn btn-no" data-action="reject" data-kind="${kind}" data-id="${id}">Afwijzen</button>
  </div>`;

function unavCard(r) {
  const clash = store.shiftsOnDates(r.userId, r.dates, r.allDay, r.start, r.end);
  return `<article class="card req approval">
    <header class="req-head"><strong>${esc(store.userName(r.userId))}</strong>${chip('Onbeschikbaar', 'nee')}</header>
    <div class="req-line">${fmtDateRanges(r.dates)} · ${r.allDay ? 'Hele dag' : `${r.start} - ${r.end}`}</div>
    ${r.reason ? `<p class="req-note">“${esc(r.reason)}”</p>` : ''}
    ${clash.length ? alertBox(`Staat die dag ingeroosterd: ${clash.map((s) => `${fmtShort(s.date)} ${fmtRange(s.start, s.end)}`).join(', ')}.`) : ''}
    <p class="req-sub">Aangevraagd ${fmtStamp(r.submittedAt)}</p>
    ${actionsHtml('unav', r.id)}
  </article>`;
}

function swapCard(r) {
  const s = store.shift(r.shiftId);
  const sw = r.swapShiftId ? store.shift(r.swapShiftId) : null;
  if (!s) return '';
  return `<article class="card req approval">
    <header class="req-head"><strong>${esc(store.userName(r.fromUser))} ⇄ ${esc(store.userName(r.toUser))}</strong>${chip(SWAP_LABEL[r.status], 'wacht')}</header>
    <div class="req-line">Dienst van ${esc(store.userName(r.fromUser))}</div>${shiftLine(s)}
    ${sw ? `<div class="req-line">Dienst van ${esc(store.userName(r.toUser))}, in ruil</div>${shiftLine(sw)}` : `<div class="req-line">${esc(store.userName(r.toUser))} neemt de dienst over.</div>`}
    ${r.note ? `<p class="req-note">“${esc(r.note)}”</p>` : ''}
    <p class="req-sub">Geaccepteerd door ${esc(store.userName(r.toUser))} · ${fmtStamp(r.acceptedAt)}. Na goedkeuring wordt het rooster aangepast.</p>
    ${actionsHtml('swaps', r.id)}
  </article>`;
}

function entryCard(e) {
  const sched = store.scheduleFor(e.userId, e.date);
  const net = netMinutes(e.start, e.end, e.brk);
  const diff = sched ? net - sched.net : null;
  return `<article class="card req approval">
    <header class="req-head"><strong>${esc(store.userName(e.userId))}</strong><span class="muted">${fmtLong(e.date)}</span></header>
    <div class="req-line">Ingevoerd: <strong>${fmtRange(e.start, e.end)}</strong>${e.brk ? ` · pauze ${e.brk} min` : ''} = ${fmtHours(net)}</div>
    <div class="req-line muted">${sched ? `Rooster: ${fmtRange(sched.start, sched.end)}${sched.brk ? ` · pauze ${sched.brk} min` : ''} = ${fmtHours(sched.net)}${diff ? ` (${diff > 0 ? '+' : ''}${fmtHours(diff)})` : ''}` : 'Geen ingeroosterde dienst die dag'}</div>
    <p class="req-sub">Ingediend ${fmtStamp(e.submittedAt)}</p>
    ${actionsHtml('entries', e.id)}
  </article>`;
}

function historyRow(kind, r) {
  const who = kind === 'swaps' ? `${store.userName(r.fromUser)} ⇄ ${store.userName(r.toUser)}` : store.userName(r.userId);
  const what = kind === 'unav' ? fmtDateRanges(r.dates) : kind === 'swaps' ? (store.shift(r.shiftId) ? fmtShort(store.shift(r.shiftId).date) : '') : fmtShort(r.date);
  const ok = r.status === ST.OK || r.status === SWAP.OK;
  return `<li><span><strong>${esc(who)}</strong> · ${what}</span><span>${chip(ok ? 'Goedgekeurd' : 'Afgewezen', ok ? 'ok' : 'nee')}<small class="muted">${esc(store.userName(r.decidedBy))} · ${fmtStamp(r.decidedAt)}</small>${r.managerNote ? `<small class="muted">${esc(r.managerNote)}</small>` : ''}</span></li>`;
}

export default {
  id: 'goedkeuringen',
  title: 'Goedkeuringen',
  actions: () => '',
  render(me, params) {
    if (params && SLUG[params[0]]) { tab = SLUG[params[0]]; }
    const c = store.pendingCounts();
    const lists = { unav: store.pendingUnavailability(), swaps: store.pendingSwaps(), entries: store.pendingEntries() };
    const cards = { unav: unavCard, swaps: swapCard, entries: entryCard };
    const texts = { unav: 'Geen openstaande aanvragen voor onbeschikbaarheid.', swaps: 'Geen ruilverzoeken die op goedkeuring wachten.', entries: 'Geen uren die op goedkeuring wachten.' };
    const hist = store.decidedRecently(tab);
    return `${tabs([{ id: 'unav', label: 'Onbeschikbaarheid', count: c.unav }, { id: 'swaps', label: 'Ruilverzoeken', count: c.swaps }, { id: 'entries', label: 'Uren', count: c.entries }], tab)}
      <div class="stack">
        ${tab === 'entries' ? `<label class="switch-row card"><span>Uren gelijk aan het rooster automatisch goedkeuren</span><input type="checkbox" class="switch" data-on-change="auto-approve" ${store.settings().autoApproveHours ? 'checked' : ''}></label>` : ''}
        ${lists[tab].length ? lists[tab].map(cards[tab]).join('') : empty(texts[tab])}
        ${hist.length ? `<details class="history"><summary>Eerder afgehandeld (${hist.length})</summary><ul>${hist.map((r) => historyRow(tab, r)).join('')}</ul></details>` : ''}
      </div>`;
  },
  handlers: {
    tab: (el) => { tab = el.dataset.tab; },
    approve: (el) => decide(el, true),
    reject: (el) => decide(el, false),
    'auto-approve': (el) => { store.setAutoApprove(el.checked); toast(el.checked ? 'Uren gelijk aan het rooster worden automatisch goedgekeurd' : 'Alle uren worden handmatig goedgekeurd'); },
  },
};

function decide(el, approve) {
  const note = el.closest('.approval')?.querySelector('.remark')?.value || '';
  const { kind, id } = el.dataset;
  if (kind === 'unav') store.decideUnavailability(id, approve, note);
  else if (kind === 'entries') store.decideEntry(id, approve, note);
  else {
    const res = store.decideSwap(id, approve, note);
    if (!res.ok) { toast(res.error, 'error'); return; }
  }
  toast(approve ? 'Goedgekeurd' : 'Afgewezen', approve ? 'ok' : 'info');
}
