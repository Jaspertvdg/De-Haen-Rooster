// Vaste diensten (alleen bedrijfsmanager): overzicht van wekelijks herhaalde diensten, met stoppen
import * as store from '../store.js';
import { esc, DAGEN, fmtDM, shiftTime, noEnd } from '../util.js';
import { TYPES } from '../constants.js';
import { toast, empty, confirmDialog } from '../ui.js';

const ORDER = [1, 2, 3, 4, 5, 6, 7];

function card(r) {
  const t = TYPES[r.type];
  const title = r.type === 'agenda' ? `${r.allDay ? 'Hele dag' : shiftTime(r)} – ${esc(r.description)}` : `${shiftTime(r)} ${esc(store.displayName(r))}`;
  const sub = [t.label, `sinds ${fmtDM(r.startsOn)}`, r.note ? esc(r.note) : '', noEnd(r) ? '<span class="missing">eindtijd nog invullen</span>' : ''].filter(Boolean).join(' · ');
  return `<article class="card vast-card" style="--c:${t.color}">
    <span class="vast-main"><strong>${title}</strong><small>${sub}</small></span>
    <button class="btn btn-danger-outline btn-sm" data-action="vast-stop" data-id="${esc(r.id)}">Stoppen</button>
  </article>`;
}

export default {
  id: 'vast',
  title: 'Vaste diensten',
  actions: () => '',
  render() {
    const list = store.recurringList();
    const info = `<section class="card vast-info">Een vaste dienst komt elke week terug. De diensten voor de komende 12 weken worden automatisch aangemaakt. Maak een vaste dienst via <strong>Rooster → +</strong> en zet <strong>Vaste dienst</strong> aan; wijzigen of één dag schrappen doe je in het rooster zelf.</section>`;
    if (!list.length) return `${info}${empty('Er zijn nog geen vaste diensten.')}`;
    return info + ORDER.filter((d) => list.some((r) => r.weekday === d)).map((d) => `<section class="vast-day">
      <h3>${DAGEN[d % 7]}</h3>${list.filter((r) => r.weekday === d).map(card).join('')}</section>`).join('');
  },
  handlers: {
    async 'vast-stop'(el) {
      const r = store.recurringOf(el.dataset.id);
      if (!r) return;
      const ok = await confirmDialog({ title: 'Vaste dienst stoppen?', message: `${store.recurringLabel(r.weekday)}, ${shiftTime(r)}${r.type === 'agenda' ? ` (${r.description})` : ` (${store.displayName(r)})`}. De diensten vanaf vandaag worden verwijderd; wat al geweest is blijft staan.`, confirm: 'Stoppen', danger: true });
      if (ok) { store.stopRecurring(r.id); toast('Vaste dienst gestopt', 'ok'); }
    },
  },
};
