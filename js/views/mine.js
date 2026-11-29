// Mijn diensten: chronologisch, gegroepeerd per dag, opent op vandaag
import * as store from '../store.js';
import { today, fmtLong, relLabel } from '../util.js';
import { shiftCard } from '../ui.js';
import { installBannerHtml } from '../install.js';
import { pushCardHtml } from '../pushui.js';

export default {
  id: 'diensten',
  title: 'Mijn diensten',
  actions: () => '',
  render(me) {
    const t = today();
    const groups = new Map();
    for (const s of store.entriesOfUser(me.id)) {
      if (!groups.has(s.date)) groups.set(s.date, []);
      groups.get(s.date).push(s);
    }
    if (!groups.has(t)) groups.set(t, []); // vandaag is altijd het ankerpunt
    const dates = [...groups.keys()].sort();
    return `<div class="day-list">${dates.map((d) => `
      <section class="day-group${d === t ? ' is-today' : ''}" data-date="${d}" aria-label="${fmtLong(d)}">
        <header class="day-head"><h2>${fmtLong(d)}</h2><span class="rel">${relLabel(d)}</span></header>
        ${groups.get(d).length ? groups.get(d).map((s) => shiftCard(s, { showType: true })).join('') : '<div class="empty small">Geen diensten</div>'}
        ${d === t ? `${installBannerHtml()}${pushCardHtml()}` : ''}
      </section>`).join('')}</div>`;
  },
  mount(root, me, params, { first }) {
    if (!first) return;
    // Scroll naar vandaag; eerdere diensten staan erboven, komende eronder.
    root.querySelector('.day-group.is-today')?.scrollIntoView({ block: 'start' });
  },
  handlers: {},
};
