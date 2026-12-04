// Vaste diensten (alleen bedrijfsmanager): overzicht van wekelijks herhaalde diensten, met stoppen
import * as store from '../store.js';
import { esc, DAGEN, fmtDM, shiftTime, noEnd, span } from '../util.js';
import { TYPES, DEPTS, WORK_TYPES } from '../constants.js';
import { toast, empty, confirmDialog, openModal, field } from '../ui.js';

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
  const sub = [t.label, r.brk ? `pauze ${r.brk} min` : '', `sinds ${fmtDM(r.startsOn)}`, r.note ? esc(r.note) : '', noEnd(r) ? '<span class="missing">eindtijd nog invullen</span>' : ''].filter(Boolean).join(' · ');
  return `<article class="card vast-card" style="--c:${t.color}">
    <span class="vast-main"><strong>${title}</strong><small>${sub}</small></span>
    <span class="vast-btns"><button class="btn btn-secondary btn-sm" data-action="vast-edit" data-id="${esc(r.id)}">Wijzigen</button>
    <button class="btn btn-danger-outline btn-sm" data-action="vast-stop" data-id="${esc(r.id)}">Stoppen</button></span>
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
    r.brk ? ['Pauze', `${r.brk} min`] : null,
    r.type === 'agenda' ? ['Omschrijving', esc(r.description)] : ['Medewerker', esc(store.displayName(r))],
    ['Afdeling', t.label],
    ['Sinds', fmtDM(r.startsOn)],
    r.note ? ['Notitie', esc(r.note)] : null,
    noEnd(r) ? ['Eindtijd', '<span class="missing">Nog niet ingevuld</span>'] : null,
  ].filter(Boolean);
  const m = openModal({ title: 'Vaste dienst', variant: 'sheet', cancel: 'Sluit', body: `<div class="detail" style="--c:${t.color}">
      <dl class="detail-list">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
      <p class="muted small">Een enkele dag wijzigen of schrappen doe je bij de dienst in het rooster.</p>
      <div class="detail-actions"><button class="btn btn-primary btn-block" data-do="edit">Wijzigen</button><button class="btn btn-danger-outline btn-block" data-do="stop">Vaste dienst stoppen</button></div></div>` });
  m.el.addEventListener('click', (e) => {
    if (e.target.closest('[data-do=stop]')) { m.close(); setTimeout(() => stop(id), 150); }
    if (e.target.closest('[data-do=edit]')) { m.close(); setTimeout(() => openEdit(id), 150); }
  });
}
async function stop(id) {
  const r = store.recurringOf(id);
  if (!r) return;
  const ok = await confirmDialog({ title: 'Vaste dienst stoppen?', message: `${store.recurringLabel(r.weekday)}, ${shiftTime(r)}${r.type === 'agenda' ? ` (${r.description})` : ` (${store.displayName(r)})`}. De diensten vanaf vandaag worden verwijderd; wat al geweest is blijft staan.`, confirm: 'Stoppen', danger: true });
  if (ok) { store.stopRecurring(r.id); toast('Vaste dienst gestopt', 'ok'); }
}

/** Een vaste dienst wijzigen: geldt voor alle komende diensten uit de reeks (van vandaag af). */
function openEdit(id) {
  const r = store.recurringOf(id);
  if (!r) return;
  const st = { weekday: r.weekday, type: r.type, userId: r.userId || '', personName: r.personName || '', start: r.start || '17:00', end: r.end || '', untilClose: !!r.untilClose, allDay: !!r.allDay, description: r.description || '', note: r.note || '', brk: r.brk || 0 };
  const types = ['bediening', 'keuken', 'spoelkeuken', 'improductief', 'agenda'];
  const empOptions = () => {
    const open = st.personName ? `<option value="name:${esc(st.personName)}" selected>${esc(st.personName)} (nog geen account)</option>` : '';
    const groups = [...Object.entries(DEPTS), [null, 'Management']];
    return `<option value="">Kies een medewerker…</option>${open}` + groups.map(([d, label]) => {
      const list = store.users().filter((u) => (u.dept || null) === d);
      return list.length ? `<optgroup label="${label}">${list.map((u) => `<option value="${u.id}"${u.id === st.userId ? ' selected' : ''}>${esc(u.name)}</option>`).join('')}</optgroup>` : '';
    }).join('');
  };
  const m = openModal({
    title: 'Vaste dienst wijzigen',
    confirm: { label: 'Bewaar', onClick: () => { save(); return false; } },
    body: `<div class="sf" id="vf">
      <p class="muted small" style="margin-bottom:12px">De wijziging geldt voor alle komende diensten van deze vaste dienst, vanaf vandaag. Wat al geweest is blijft zoals het was.</p>
      <div class="row2">
        ${field('Afdeling', `<select id="vf-type">${types.map((k) => `<option value="${k}"${st.type === k ? ' selected' : ''}>${TYPES[k].label}</option>`).join('')}</select>`, { id: 'vf-type' })}
        ${field('Dag', `<select id="vf-day">${ORDER.map((d) => `<option value="${d}"${st.weekday === d ? ' selected' : ''}>${DAGEN[d % 7]}</option>`).join('')}</select>`, { id: 'vf-day' })}
      </div>
      <div id="vf-user">${field('Medewerker', `<select id="vf-emp">${empOptions()}</select>`, { id: 'vf-emp' })}</div>
      <div id="vf-desc">${field('Omschrijving', `<input type="text" id="vf-descr" maxlength="120" value="${esc(st.description)}">`, { id: 'vf-descr' })}</div>
      <label class="switch-row" id="vf-allday-row"><span>Hele dag</span><input type="checkbox" id="vf-allday" class="switch" ${st.allDay ? 'checked' : ''}></label>
      <div id="vf-times">
        <div class="row2">
          ${field('Begintijd', `<input type="time" id="vf-start" step="300" value="${st.start}">`, { id: 'vf-start' })}
          <div id="vf-endwrap"${st.untilClose ? ' hidden' : ''}>${field('Eindtijd', `<input type="time" id="vf-end" step="300" value="${st.end}">`, { id: 'vf-end' })}</div>
        </div>
        <label class="switch-row"><span>Tot sluit <small class="muted">(eindtijd nog niet bekend)</small></span><input type="checkbox" id="vf-close" class="switch" ${st.untilClose ? 'checked' : ''}></label>
      </div>
      ${store.breaksSupported() ? `<div id="vf-brkwrap">${field('Pauze (onbetaald)', `<div class="suffix"><input type="number" id="vf-brk" min="0" max="480" step="5" inputmode="numeric" value="${st.brk || 0}"><span>min</span></div>`, { id: 'vf-brk', hint: 'De medewerker krijgt de pauze voorgevuld bij het invoeren van uren en het geplande aantal uren gaat erop af.' })}</div>` : ''}
      ${field('Notitie (optioneel)', `<textarea id="vf-note" rows="2" maxlength="300">${esc(st.note)}</textarea>`, { id: 'vf-note' })}
      <div id="vf-error" class="form-error" role="alert"></div>
    </div>`,
  });
  const $ = m.$;
  const sync = () => {
    const agenda = $('#vf-type').value === 'agenda', work = WORK_TYPES.includes($('#vf-type').value), all = agenda && $('#vf-allday').checked;
    $('#vf-user').hidden = agenda; $('#vf-desc').hidden = !agenda; $('#vf-allday-row').hidden = !agenda; $('#vf-times').hidden = all;
    $('#vf-endwrap').hidden = $('#vf-close').checked;
    const b = $('#vf-brkwrap'); if (b) b.hidden = !work || all;
  };
  m.el.addEventListener('change', sync);
  sync();
  function save() {
    const err = (t) => { $('#vf-error').textContent = t; };
    const type = $('#vf-type').value, agenda = type === 'agenda';
    const all = agenda && $('#vf-allday').checked, close = $('#vf-close').checked;
    const start = $('#vf-start').value, end = $('#vf-end').value, brk = Number($('#vf-brk')?.value) || 0;
    const empV = $('#vf-emp').value;
    if (agenda && !$('#vf-descr').value.trim()) return err('Vul een omschrijving in.');
    if (!agenda && !empV) return err('Kies een medewerker.');
    if (!all) {
      if (!start || (!end && !close)) return err(close ? 'Vul een begintijd in.' : 'Vul een begin- en eindtijd in.');
      if (!close && start === end) return err('Begin- en eindtijd mogen niet gelijk zijn.');
    }
    if (brk < 0 || brk > 480) return err('De pauze moet tussen 0 en 480 minuten zijn.');
    if (WORK_TYPES.includes(type) && !close && !all && end && brk >= span(start, end)) return err('De pauze is langer dan de dienst.');
    store.updateRecurring(id, {
      weekday: $('#vf-day').value, type, userId: empV.startsWith('name:') ? '' : empV, personName: empV.startsWith('name:') ? empV.slice(5) : '',
      start, end, untilClose: close, allDay: all, description: $('#vf-descr').value, note: $('#vf-note').value, brk,
    });
    toast('Vaste dienst gewijzigd', 'ok');
    m.close(true);
  }
}

export default {
  id: 'vast',
  title: 'Vaste diensten',
  actions: () => '',
  render() {
    const list = store.recurringList();
    const info = `<section class="card vast-info">Een vaste dienst komt elke week terug. De diensten voor de komende 12 weken worden automatisch aangemaakt. Maak een vaste dienst via <strong>Rooster → +</strong> en zet <strong>Vaste dienst</strong> aan. Tik hieronder op <strong>Wijzigen</strong> om een vaste dienst aan te passen (ook de pauze); een enkele dag wijzigen of schrappen doe je in het rooster zelf.</section>`;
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
    'vast-edit': (el) => openEdit(el.dataset.id),
    'vast-stop': (el) => stop(el.dataset.id),
  },
};
