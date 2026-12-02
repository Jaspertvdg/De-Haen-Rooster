// Vaste diensten (alleen bedrijfsmanager): overzicht van wekelijks herhaalde diensten, met stoppen
import * as store from '../store.js';
import { esc, DAGEN, fmtDM, shiftTime, noEnd } from '../util.js';
import { TYPES, DEPTS } from '../constants.js';
import { toast, empty, confirmDialog, openModal } from '../ui.js';

const ORDER = [1, 2, 3, 4, 5, 6, 7];
const WEEKDAYS = ['Ma', 'Di', 'Wo', 'Do', 'Vr', 'Za', 'Zo'];
const KEY = 'dehaen.vast.weergave';
const LIGHT = new Set(['agenda', 'bediening', 'beschikbaar', 'spoelkeuken']); // donkere tekst op lichte kleuren
// Verticaal (per weekdag een lijst met kaarten) of horizontaal (tabel: medewerkers onder elkaar, weekdagen naast elkaar); per apparaat onthouden
let layout = (() => { try { return JSON.parse(localStorage.getItem(KEY))?.layout === 'horizontaal' ? 'horizontaal' : 'verticaal'; } catch { return 'verticaal'; } })();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ layout })); } catch { /* privémodus */ } };

function card(r) {
  const t = TYPES[r.type];
  const title = r.type === 'agenda' ? `${r.allDay ? 'Hele dag' : shiftTime(r)} – ${esc(r.description)}` : `${shiftTime(r)} ${esc(store.displayName(r))}`;
  const sub = [t.label, `sinds ${fmtDM(r.startsOn)}`, r.note ? esc(r.note) : '', noEnd(r) ? '<span class="missing">eindtijd nog invullen</span>' : ''].filter(Boolean).join(' · ');
  return `<article class="card vast-card" style="--c:${t.color}">
    <span class="vast-main"><strong>${title}</strong><small>${sub}</small></span>
    <button class="btn btn-danger-outline btn-sm" data-action="vast-stop" data-id="${esc(r.id)}">Stoppen</button>
  </article>`;
}

/** Horizontaal: medewerkers per afdeling onder elkaar (alleen wie een vaste dienst heeft), weekdagen naast elkaar. */
function matrixHtml(list) {
  const cells = new Map(), agenda = new Map(), names = new Map();
  const add = (m, k, wd, r) => { if (!m.has(k)) m.set(k, new Map()); const dm = m.get(k); if (!dm.has(wd)) dm.set(wd, []); dm.get(wd).push(r); };
  for (const r of list) {
    if (r.type === 'agenda') { add(agenda, 'a', r.weekday, r); continue; }
    const key = store.personKey(r);
    if (!key) continue;
    add(cells, key, r.weekday, r);
    if (!names.has(key)) names.set(key, { key, name: store.displayName(r), dept: r.userId ? store.user(r.userId)?.dept || null : undefined });
  }
  const people = [...names.values()];
  const groups = [...Object.keys(DEPTS), null].map((d) => ({ label: d ? DEPTS[d] : 'Management', rows: people.filter((p) => p.dept === d) }))
    .concat([{ label: 'Zonder account', rows: people.filter((p) => p.dept === undefined) }])
    .map((g) => ({ ...g, rows: g.rows.sort((a, b) => a.name.localeCompare(b.name, 'nl')) })).filter((g) => g.rows.length);
  const chip = (r) => {
    const t = TYPES[r.type];
    const text = r.type === 'agenda' ? r.description : shiftTime(r);
    return `<button type="button" class="mx-chip mx-btn${LIGHT.has(r.type) ? ' light' : ''}" style="--c:${t.color}" data-action="vast-open" data-id="${esc(r.id)}" title="${esc(`${t.label}: ${shiftTime(r)}`)}">${esc(text)}${noEnd(r) ? ' <span class="mx-q">!</span>' : ''}</button>`;
  };
  const cell = (m, key, wd) => `<td class="mx-c">${(m.get(key)?.get(wd) || []).map(chip).join('')}</td>`;
  const head = ORDER.map((wd) => `<th class="mx-day" scope="col"><button type="button" tabindex="-1"><span>${WEEKDAYS[wd - 1]}</span></button></th>`).join('');
  const agendaRow = agenda.size ? `<tr class="mx-agenda"><th class="mx-name" scope="row"><span class="mx-n">Agenda</span></th>${ORDER.map((wd) => cell(agenda, 'a', wd)).join('')}</tr>` : '';
  const body = groups.map((g) => `<tr class="mx-group"><th colspan="8" scope="colgroup">${g.label}</th></tr>${g.rows.map((p) => {
    const n = [...cells.get(p.key).values()].reduce((a, l) => a + l.length, 0);
    return `<tr><th class="mx-name" scope="row"><span class="mx-n">${esc(p.name)}</span><small class="mx-stat">${n} ${n === 1 ? 'vaste dienst' : 'vaste diensten'}</small></th>${ORDER.map((wd) => cell(cells, p.key, wd)).join('')}</tr>`;
  }).join('')}`).join('');
  return `<div class="matrix-wrap"><table class="mx mx-wide" style="width:${118 + 7 * 124}px"><caption class="sr-only">Vaste diensten per medewerker</caption>
    <colgroup><col style="width:118px">${ORDER.map(() => '<col style="width:124px">').join('')}</colgroup>
    <thead><tr><th class="mx-name mx-corner" scope="col">Medewerker</th>${head}</tr></thead><tbody>${agendaRow}${body}</tbody></table></div>
    <p class="m-hint muted small">Tik op een vaste dienst voor details of om hem te stoppen.${list.some(noEnd) ? ' Een ! betekent dat de eindtijd nog moet worden ingevuld.' : ''}</p>`;
}

/** Details van één vaste dienst, met stoppen. */
function openOne(id) {
  const r = store.recurringOf(id);
  if (!r) return;
  const t = TYPES[r.type];
  const rows = [
    ['Dag', store.recurringLabel(r.weekday)],
    ['Tijd', r.allDay ? 'Hele dag' : shiftTime(r)],
    r.type === 'agenda' ? ['Omschrijving', esc(r.description)] : ['Medewerker', esc(store.displayName(r))],
    ['Afdeling', t.label],
    ['Sinds', fmtDM(r.startsOn)],
    r.note ? ['Notitie', esc(r.note)] : null,
    noEnd(r) ? ['Eindtijd', '<span class="missing">Nog niet ingevuld</span>'] : null,
  ].filter(Boolean);
  const m = openModal({ title: 'Vaste dienst', variant: 'sheet', cancel: 'Sluit', body: `<div class="detail" style="--c:${t.color}">
      <dl class="detail-list">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
      <p class="muted small">Wijzigen of één dag schrappen doe je bij de dienst in het rooster.</p>
      <div class="detail-actions"><button class="btn btn-danger-outline btn-block" data-do="stop">Vaste dienst stoppen</button></div></div>` });
  m.el.addEventListener('click', (e) => { if (e.target.closest('[data-do=stop]')) { m.close(); setTimeout(() => stop(id), 150); } });
}
async function stop(id) {
  const r = store.recurringOf(id);
  if (!r) return;
  const ok = await confirmDialog({ title: 'Vaste dienst stoppen?', message: `${store.recurringLabel(r.weekday)}, ${shiftTime(r)}${r.type === 'agenda' ? ` (${r.description})` : ` (${store.displayName(r)})`}. De diensten vanaf vandaag worden verwijderd; wat al geweest is blijft staan.`, confirm: 'Stoppen', danger: true });
  if (ok) { store.stopRecurring(r.id); toast('Vaste dienst gestopt', 'ok'); }
}

export default {
  id: 'vast',
  title: 'Vaste diensten',
  actions: () => '',
  render() {
    const list = store.recurringList();
    const info = `<section class="card vast-info">Een vaste dienst komt elke week terug. De diensten voor de komende 12 weken worden automatisch aangemaakt. Maak een vaste dienst via <strong>Rooster → +</strong> en zet <strong>Vaste dienst</strong> aan; wijzigen of één dag schrappen doe je in het rooster zelf.</section>`;
    if (!list.length) return `${info}${empty('Er zijn nog geen vaste diensten.')}`;
    const seg = `<div class="roster-tools"><div class="seg seg-sm" role="tablist" aria-label="Indeling">${[['verticaal', 'Verticaal'], ['horizontaal', 'Horizontaal']].map(([k, v]) =>
      `<button type="button" role="tab" aria-selected="${layout === k}" class="${layout === k ? 'active' : ''}" data-action="vast-layout" data-layout="${k}">${v}</button>`).join('')}</div></div>`;
    if (layout === 'horizontaal') return info + seg + matrixHtml(list);
    return info + seg + ORDER.filter((d) => list.some((r) => r.weekday === d)).map((d) => `<section class="vast-day">
      <h3>${DAGEN[d % 7]}</h3>${list.filter((r) => r.weekday === d).map(card).join('')}</section>`).join('');
  },
  handlers: {
    'vast-layout': (el) => { layout = el.dataset.layout; save(); },
    'vast-open': (el) => openOne(el.dataset.id),
    'vast-stop': (el) => stop(el.dataset.id),
  },
};
