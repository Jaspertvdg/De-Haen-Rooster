// Nieuwe dienst / dienst wijzigen (alleen bedrijfsmanager)
import * as store from '../store.js';
import { esc, fmtLong, fmtDM, shiftTime, span } from '../util.js';
import { TYPES, TYPE_ORDER, WORK_TYPES, HINT_TEXT, DEPTS } from '../constants.js';
import { openModal, confirmDialog, choiceDialog, toast, field, alertBox, icon } from '../ui.js';

export function openShiftForm({ date, shiftId = null, userId = '', personName = '' }) {
  const editing = shiftId ? store.shift(shiftId) : null;
  const st = {
    date: editing?.date || date, type: editing?.type || null, userId: editing?.userId || userId || '', personName: editing?.personName || personName || '',
    start: editing?.start || '17:00', end: editing ? editing.end || '' : '22:00', // bij een bestaande dienst zonder eindtijd blijft het veld leeg
    note: editing?.note || '', allDay: editing ? editing.allDay : true, description: editing?.description || '', untilClose: editing?.untilClose || false, recurring: !!editing?.recurringId, brk: editing?.brk || 0,
  };

  const typeRow = (k, selected) => `<button type="button" class="type-row${selected ? ' sel' : ''}" style="--c:${TYPES[k].color}" data-type="${k}" aria-pressed="${selected}">
      <span class="type-bar"></span>
      <span class="type-text"><span class="type-name">${TYPES[k].label}</span><span class="type-hint">${HINT_TEXT}</span></span>
      ${selected ? `<span class="type-change">Wijzig</span>` : ''}
    </button>`;

  const m = openModal({
    title: editing ? 'Dienst wijzigen' : 'Nieuwe dienst',
    confirm: { label: 'Bewaar', onClick: () => { save(); return false; } },
    body: `<div class="sf">
      <label class="date-pick"><span id="sf-date" class="date-pick-label">${fmtLong(st.date)}</span>
        <span class="date-pick-sub">Datum wijzigen</span>
        <input type="date" id="sf-date-input" value="${st.date}" aria-label="Datum"></label>
      <div id="sf-types" class="type-list" role="group" aria-label="Type"></div>
      <div id="sf-fields"></div>
    </div>`,
  });

  const $ = m.$;
  const isShiftLike = () => st.type && st.type !== 'agenda';

  function renderTypes() {
    const box = $('#sf-types');
    box.innerHTML = st.type ? typeRow(st.type, true) : TYPE_ORDER.map((k) => typeRow(k, false)).join('');
  }

  function employeeOptions() {
    const groups = [...Object.entries(DEPTS), [null, 'Management']];
    const open = st.personName ? `<option value="name:${esc(st.personName)}" selected>${esc(st.personName)} (nog geen account)</option>` : '';
    return `<option value="">Kies een medewerker…</option>${open}` + groups.map(([d, label]) => {
      const list = store.users().filter((u) => (u.dept || null) === d);
      return list.length ? `<optgroup label="${label}">${list.map((u) => `<option value="${u.id}"${u.id === st.userId ? ' selected' : ''}>${esc(u.name)}</option>`).join('')}</optgroup>` : '';
    }).join('');
  }

  function renderFields() {
    const box = $('#sf-fields');
    if (!st.type) { box.innerHTML = ''; return; }
    const agenda = st.type === 'agenda';
    const times = `<div class="row2">
        ${field('Begintijd', `<input type="time" id="sf-start" step="300" value="${st.start}">`, { id: 'sf-start' })}
        <div id="sf-endwrap"${st.untilClose ? ' hidden' : ''}>${field('Eindtijd', `<input type="time" id="sf-end" step="300" value="${st.end}">`, { id: 'sf-end' })}</div>
      </div>
      <label class="switch-row"><span>Tot sluit <small class="muted">(eindtijd nog niet bekend)</small></span><input type="checkbox" id="sf-close" class="switch" ${st.untilClose ? 'checked' : ''}></label>`;
    // Pauze bij vaste diensten (de medewerker krijgt hem voorgevuld bij het invoeren van uren)
    const brkField = store.breaksSupported() && WORK_TYPES.includes(st.type) ? `<div id="sf-brkwrap"${st.recurring ? '' : ' hidden'}>${field('Pauze (onbetaald)', `<div class="suffix"><input type="number" id="sf-brk" min="0" max="480" step="5" inputmode="numeric" value="${st.brk || 0}"><span>min</span></div>`, { id: 'sf-brk' })}</div>` : '';
    const vast = store.recurringSupported() ? `<label class="switch-row"><span>Vaste dienst <small class="muted" id="sf-rec-label">(${store.recurringLabel(store.isoWeekday(st.date))} herhalen)</small></span><input type="checkbox" id="sf-recurring" class="switch" ${st.recurring ? 'checked' : ''}></label>` : '';
    const allDay = `<label class="switch-row"><span>Hele dag</span><input type="checkbox" id="sf-allday" class="switch" ${st.allDay ? 'checked' : ''}></label>`;
    box.innerHTML = `
      ${agenda ? '' : field('Medewerker', `<select id="sf-user">${employeeOptions()}</select>`, { id: 'sf-user' })}
      ${agenda || st.type === 'beschikbaar' || st.type === 'onbeschikbaar' ? allDay : ''}
      ${agenda ? field('Omschrijving', `<input type="text" id="sf-desc" maxlength="120" placeholder="Bijv. Bedrijfsdiner Van Dijk" value="${esc(st.description)}">`, { id: 'sf-desc' }) : ''}
      <div id="sf-times"${st.allDay && (agenda || st.type === 'beschikbaar' || st.type === 'onbeschikbaar') ? ' hidden' : ''}>${times}</div>
      ${field('Notitie (optioneel)', `<textarea id="sf-note" rows="2" maxlength="300" placeholder="Bijv. sleutel ophalen bij Michel">${esc(st.note)}</textarea>`, { id: 'sf-note' })}
      ${vast}
      ${brkField}
      <div id="sf-warn" aria-live="polite"></div>
      <div id="sf-error" class="form-error" role="alert"></div>
      ${editing ? `<button type="button" class="btn btn-danger-outline btn-block" id="sf-delete">Dienst verwijderen</button>` : ''}`;
    $('#sf-delete')?.addEventListener('click', remove);
    updateWarn();
  }

  function read() {
    const g = (id) => $(id);
    if (g('#sf-user')) {
      const v = g('#sf-user').value;
      if (v.startsWith('name:')) { st.userId = ''; st.personName = v.slice(5); } else { st.userId = v; st.personName = ''; }
    }
    if (g('#sf-start')) st.start = g('#sf-start').value;
    if (g('#sf-end')) st.end = g('#sf-end').value;
    if (g('#sf-close')) st.untilClose = g('#sf-close').checked;
    if (g('#sf-recurring')) st.recurring = g('#sf-recurring').checked;
    if (g('#sf-brk')) st.brk = g('#sf-brk').value;
    if (g('#sf-note')) st.note = g('#sf-note').value;
    if (g('#sf-desc')) st.description = g('#sf-desc').value;
    if (g('#sf-allday')) st.allDay = g('#sf-allday').checked;
  }

  function conflictsText() {
    if (!isShiftLike() || !st.userId || (!st.allDay && (!st.start || (!st.end && !st.untilClose)))) return [];
    const out = [];
    const start = st.allDay ? '00:00' : st.start, end = st.allDay ? '23:59' : st.untilClose ? '00:00' : st.end;
    if (WORK_TYPES.includes(st.type)) {
      const c = store.unavailabilityConflicts(st.userId, st.date, start, end, editing?.id);
      if (c.length) out.push(`${store.userName(st.userId)} is op ${fmtLong(st.date)} onbeschikbaar (${c.join(', ')}).`);
      const o = store.overlappingShift(st.userId, st.date, start, end, editing ? [editing.id] : []);
      if (o) out.push(`${store.userName(st.userId)} heeft die dag al een dienst van ${shiftTime(o)}.`);
    }
    return out;
  }
  function updateWarn() {
    const w = conflictsText();
    $('#sf-warn').innerHTML = w.length ? alertBox(`<strong>Let op:</strong> ${w.map(esc).join(' ')}`) : '';
  }

  // --- events ---
  m.el.addEventListener('click', (e) => {
    const t = e.target.closest('[data-type]');
    if (!t) return;
    read();
    if (st.type === t.dataset.type) st.type = null; // inklappen ↔ opnieuw kiezen
    else {
      const prev = st.type;
      st.type = t.dataset.type;
      if (!prev) st.allDay = st.type === 'agenda';
      else if ((prev === 'agenda') !== (st.type === 'agenda')) st.allDay = st.type === 'agenda';
      if (st.type === 'agenda') st.untilClose = false;
    }
    renderTypes(); renderFields();
  });
  m.el.addEventListener('input', (e) => { if (e.target.id === 'sf-date-input') return; read(); updateWarn(); });
  m.el.addEventListener('change', (e) => {
    if (e.target.id === 'sf-date-input') {
      if (e.target.value) {
        st.date = e.target.value; $('#sf-date').textContent = fmtLong(st.date); updateWarn();
        const lab = $('#sf-rec-label'); if (lab) lab.textContent = `(${store.recurringLabel(store.isoWeekday(st.date))} herhalen)`;
      }
    } else if (e.target.id === 'sf-allday') {
      read(); $('#sf-times').hidden = st.allDay; updateWarn();
    } else if (e.target.id === 'sf-recurring') {
      read(); const w = $('#sf-brkwrap'); if (w) w.hidden = !st.recurring; updateWarn();
    } else if (e.target.id === 'sf-close') {
      read(); $('#sf-endwrap').hidden = st.untilClose; updateWarn();
    } else { read(); updateWarn(); }
  });
  m.el.addEventListener('click', (e) => { if (e.target.id === 'sf-date-input') e.target.showPicker?.(); });

  function showError(msg) { const el = $('#sf-error'); if (el) { el.textContent = msg; el.scrollIntoView({ block: 'nearest' }); } }

  async function save() {
    read();
    if (!st.type) return showError('Kies eerst een type.');
    if (st.type === 'agenda') {
      if (!st.description.trim()) return showError('Vul een omschrijving in.');
    } else if (!st.userId && !st.personName) return showError('Kies een medewerker.');
    if (!st.allDay) {
      if (!st.start || (!st.end && !st.untilClose)) return showError(st.untilClose ? 'Vul een begintijd in.' : 'Vul een begin- en eindtijd in.');
      if (!st.untilClose && st.start === st.end) return showError('Begin- en eindtijd mogen niet gelijk zijn.');
    }
    const w = conflictsText();
    if (w.length) {
      const ok = await confirmDialog({ title: 'Let op', message: `${w.join(' ')} Toch opslaan?`, confirm: 'Toch opslaan' });
      if (!ok) return;
    }
    if (store.breaksSupported() && WORK_TYPES.includes(st.type) && st.recurring) {
      const brk = Number(st.brk) || 0;
      if (brk < 0 || brk > 480) return showError('De pauze moet tussen 0 en 480 minuten zijn.');
      if (!st.allDay && !st.untilClose && st.start && st.end && brk >= span(st.start, st.end)) return showError('De pauze is langer dan de dienst.');
    }
    let scope = 'one';
    if (editing?.recurringId && st.recurring) {
      scope = await choiceDialog({ title: 'Vaste dienst wijzigen', message: `Dit is een vaste dienst (${store.recurringLabel(store.isoWeekday(editing.date))}). Wat wil je wijzigen?`,
        options: [{ label: 'Alleen deze dienst', value: 'one' }, { label: 'Deze en alle volgende weken', value: 'following' }] });
      if (!scope) return;
      if (scope === 'following' && st.date !== editing.date) return showError('Een vaste dienst naar een andere dag verplaatsen kan alleen voor deze ene dienst.');
    } else if (editing?.recurringId && !st.recurring) {
      const ok = await confirmDialog({ title: 'Niet meer vast?', message: 'Deze dienst blijft staan, maar de vaste dienst stopt: de volgende weken worden verwijderd.', confirm: 'Stoppen met herhalen' });
      if (!ok) return;
    }
    store.saveShift({ scope, recurring: st.recurring, id: editing?.id, date: st.date, type: st.type, userId: st.userId, personName: st.personName, start: st.start, end: st.end, untilClose: st.untilClose, brk: st.brk, note: st.note, allDay: st.allDay, description: st.description });
    toast(editing ? 'Dienst gewijzigd' : `Dienst toegevoegd op ${fmtDM(st.date)}`, 'ok');
    m.close(true);
  }

  renderTypes();
  renderFields();

  async function remove() {
    let scope = 'one';
    if (editing.recurringId) {
      scope = await choiceDialog({ title: 'Vaste dienst verwijderen', message: `Dit is een vaste dienst (${store.recurringLabel(store.isoWeekday(editing.date))}). Wat wil je verwijderen?`,
        options: [{ label: 'Alleen deze dienst', value: 'one' }, { label: 'Deze en alle volgende weken', value: 'following', danger: true }] });
      if (!scope) return;
    } else {
      const ok = await confirmDialog({ title: 'Dienst verwijderen?', message: `Deze dienst op ${fmtLong(editing.date)} wordt verwijderd${editing.userId ? ` en ${store.userName(editing.userId)} krijgt een melding` : ''}.`, confirm: 'Verwijderen', danger: true });
      if (!ok) return;
    }
    // Heeft de medewerker voor deze dag al uren ingevoerd (en misschien goedgekeurd gekregen)? Die blijven anders meetellen.
    let removeHours = false;
    const hours = store.hoursLinkedTo(editing);
    if (hours) {
      const choice = await choiceDialog({ title: 'Uren ook verwijderen?', message: `${store.userName(editing.userId)} heeft voor ${fmtLong(editing.date)} al uren ingevoerd (${hours.start} - ${hours.end}${hours.brk ? `, pauze ${hours.brk} min` : ''}, ${hours.status === 'goedgekeurd' ? 'goedgekeurd' : hours.status === 'afgewezen' ? 'afgewezen' : 'in afwachting'}). Die tellen anders nog mee in de gewerkte uren.`,
        options: [{ label: 'Uren ook verwijderen', value: 'remove', danger: true }, { label: 'Uren laten staan', value: 'keep' }], cancel: 'Niet verwijderen' });
      if (!choice) return;
      removeHours = choice === 'remove';
    }
    store.deleteShift(editing.id, scope, { removeHours });
    toast(scope === 'following' ? 'Vaste dienst gestopt' : removeHours ? 'Dienst en uren verwijderd' : 'Dienst verwijderd', 'ok');
    m.close(true);
  }
  return m;
}
