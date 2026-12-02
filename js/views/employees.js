// Medewerkers (alleen bedrijfsmanager)
import * as store from '../store.js';
import { esc, today, monthStart, monthEnd, addMonths, parse, MAANDEN, fmtShort, fmtHours, fmtRange, netMinutes } from '../util.js';
import { ROLES, DEPTS, TYPES } from '../constants.js';
import { openModal, toast, field, icon, chip, confirmDialog, statusChip, tabs, empty } from '../ui.js';

function unlinkedHtml() {
  const list = store.unlinkedNames();
  if (!list.length) return '';
  return `<section class="card unlinked"><h2>Namen in het rooster zonder account</h2>
    <p class="muted small">Zodra iemand zich aanmeldt met precies deze voornaam en jij het account goedkeurt, worden de diensten automatisch gekoppeld.</p>
    <ul>${list.map((n) => `<li><strong>${esc(n.name)}</strong><span class="muted">${n.shifts} diensten${n.unav ? `, ${n.unav} periodes onbeschikbaar` : ''}</span></li>`).join('')}</ul></section>`;
}

let tab = 'uren';             // 'uren' | 'lijst'
let month = monthStart(today());
const monthLabel = (m) => `${MAANDEN[parse(m).getMonth()]} ${parse(m).getFullYear()}`;

/** Gewerkte uren per medewerker voor de gekozen maand. */
function hoursHtml() {
  const from = month, to = monthEnd(month);
  const rows = store.users().map((u) => ({ u, h: store.hoursSummary(u.id, from, to) }))
    .filter((r) => r.u.role === 'medewerker' || r.h.worked || r.h.pending || r.h.planned);
  const total = rows.reduce((a, r) => ({ worked: a.worked + r.h.worked, pending: a.pending + r.h.pending, missing: a.missing + r.h.missing }), { worked: 0, pending: 0, missing: 0 });
  return `<div class="daynav">
      <button class="icon-btn dark" data-action="emp-month-prev" aria-label="Vorige maand">${icon('left')}</button>
      <button class="daynav-title" data-action="emp-month-now" title="Naar deze maand"><span>${monthLabel(month)}</span>${month === monthStart(today()) ? '<small>deze maand</small>' : ''}</button>
      <button class="icon-btn dark" data-action="emp-month-next" aria-label="Volgende maand">${icon('right')}</button>
    </div>
    <section class="card summary" aria-label="Totaal">
      <div class="summary-main"><span class="summary-num">${fmtHours(total.worked)}</span><span class="muted">gewerkt door iedereen</span></div>
      <div class="summary-sub">${total.pending ? `<span>In afwachting <b>${fmtHours(total.pending)}</b></span>` : ''}${total.missing ? `<span class="missing">${total.missing} ${total.missing === 1 ? 'dag' : 'dagen'} nog niet ingevuld</span>` : ''}${!total.pending && !total.missing ? '<span>Alle uren zijn goedgekeurd</span>' : ''}</div>
    </section>
    <div class="stack tight">${rows.length ? rows.map(({ u, h }) => `
      <button type="button" class="card emp hrs" style="--c:${u.dept ? TYPES[u.dept].color : 'var(--c-grey)'}" data-action="emp-hours" data-id="${u.id}">
        <span class="emp-main"><strong>${esc(u.name)}</strong>
          <span class="muted small">${[h.pending ? `+ ${fmtHours(h.pending)} in afwachting` : '', h.planned ? `gepland ${fmtHours(h.planned)}` : ''].filter(Boolean).join(' · ') || (u.dept ? DEPTS[u.dept] : 'Management')}</span>
          ${h.missing ? `<span class="missing small">${h.missing} ${h.missing === 1 ? 'dag' : 'dagen'} nog niet ingevuld</span>` : ''}</span>
        <span class="hrs-num">${fmtHours(h.worked)}</span>
      </button>`).join('') : empty('Geen medewerkers.')}</div>
    <p class="muted small" style="margin-top:12px">Gewerkt = de door de medewerker ingevoerde en goedgekeurde uren, na aftrek van pauze. Tik op een medewerker voor de dagen en de voorgaande maanden.</p>`;
}

/** Uren van één medewerker: de gekozen maand per dag, en de afgelopen 12 maanden. */
function openHours(userId) {
  const u = store.user(userId);
  let mo = month;
  const m = openModal({ title: u.name, variant: 'sheet', cancel: 'Sluit', body: '' });
  const render = () => {
    const from = mo, to = monthEnd(mo), h = store.hoursSummary(userId, from, to);
    const days = store.entriesOf(userId, from, to);
    const months = Array.from({ length: 12 }, (_, i) => addMonths(monthStart(today()), -i));
    m.setBody(`<div class="daynav">
        <button class="icon-btn dark" data-h="prev" aria-label="Vorige maand">${icon('left')}</button>
        <div class="daynav-title"><span>${monthLabel(mo)}</span></div>
        <button class="icon-btn dark" data-h="next" aria-label="Volgende maand">${icon('right')}</button>
      </div>
      <section class="card summary"><div class="summary-main"><span class="summary-num">${fmtHours(h.worked)}</span><span class="muted">gewerkt (goedgekeurd)</span></div>
        <div class="summary-sub">${h.pending ? `<span>In afwachting <b>${fmtHours(h.pending)}</b></span>` : ''}${h.planned ? `<span>Gepland <b>${fmtHours(h.planned)}</b></span>` : ''}${h.missing ? `<span class="missing">${h.missing} ${h.missing === 1 ? 'dag' : 'dagen'} nog niet ingevuld</span>` : ''}</div></section>
      <div class="stack tight">${days.length ? days.map((e) => `<div class="card hrs-day"><span class="day-date"><b>${fmtShort(e.date).split(' ')[0]}</b>${parse(e.date).getDate()}</span>
          <span class="day-body"><span>${fmtRange(e.start, e.end)}${e.brk ? ` · pauze ${e.brk} min` : ''}</span></span>
          <span class="day-right"><strong>${fmtHours(netMinutes(e.start, e.end, e.brk))}</strong>${statusChip(e.status)}<button type="button" class="btn btn-danger-outline btn-sm hrs-del" data-h="del" data-id="${esc(e.id)}">Verwijderen</button></span></div>`).join('') : '<div class="empty small">Geen uren ingevoerd in deze maand.</div>'}</div>
      <h3 class="hrs-h">Afgelopen 12 maanden</h3>
      <div class="card hrs-months">${months.map((mm) => { const s = store.hoursSummary(userId, mm, monthEnd(mm)); return `<button type="button" class="hrs-m${mm === mo ? ' sel' : ''}" data-h="month" data-month="${mm}"><span>${monthLabel(mm)}</span><span>${s.pending ? `<small class="muted">+${fmtHours(s.pending)} in afw. </small>` : ''}<strong>${fmtHours(s.worked)}</strong></span></button>`; }).join('')}</div>`);
  };
  m.el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-h]');
    if (!b) return;
    if (b.dataset.h === 'del') {
      const en = store.entriesOf(userId, '0000-01-01', '9999-12-31').find((x) => x.id === b.dataset.id);
      if (!en) return;
      confirmDialog({ title: 'Uren verwijderen?', message: `De uren van ${u.name} op ${fmtShort(en.date)} (${fmtRange(en.start, en.end)}, ${fmtHours(netMinutes(en.start, en.end, en.brk))}) worden verwijderd en tellen niet meer mee. ${u.name} krijgt hiervan een melding.`, confirm: 'Verwijderen', danger: true })
        .then((ok) => { if (ok) { store.deleteEntry(en.id); toast('Uren verwijderd', 'ok'); render(); } });
      return;
    }
    if (b.dataset.h === 'prev') mo = addMonths(mo, -1);
    else if (b.dataset.h === 'next') mo = addMonths(mo, 1);
    else mo = b.dataset.month;
    render();
  });
  render();
}

export default {
  id: 'medewerkers',
  title: 'Medewerkers',
  actions: () => `<button class="icon-btn" data-action="emp-new" aria-label="Nieuwe medewerker">${icon('plus')}</button>`,
  render() {
    const list = store.users();
    const head = tabs([{ id: 'uren', label: 'Gewerkte uren' }, { id: 'lijst', label: 'Medewerkers' }], tab);
    if (tab === 'uren') return `${head}${hoursHtml()}`;
    return `${head}<div class="stack tight">${list.map((u) => `
      <button type="button" class="card emp" style="--c:${u.dept ? TYPES[u.dept].color : 'var(--c-grey)'}" data-action="emp-edit" data-id="${u.id}">
        <span class="emp-main"><strong>${esc(u.name)}</strong><span class="muted">${esc(u.email)}</span></span>
        <span class="emp-tags">${chip(u.dept ? DEPTS[u.dept] : 'Management', 'neutral')}${u.role === 'manager' ? chip('Manager', 'me') : ''}</span>
      </button>`).join('')}
      </div>
      ${unlinkedHtml()}
      ${store.isRemote() ? '' : '<p class="demo-reset"><button class="link-btn" data-action="demo-reset">Voorbeelddata opnieuw laden</button></p>'}`;
  },
  handlers: {
    tab: (el) => { tab = el.dataset.tab; },
    'emp-month-prev': () => { month = addMonths(month, -1); },
    'emp-month-next': () => { month = addMonths(month, 1); },
    'emp-month-now': () => { month = monthStart(today()); },
    'emp-hours': (el) => openHours(el.dataset.id),
    'emp-new': () => openForm(null),
    'emp-edit': (el) => openForm(el.dataset.id),
    async 'demo-reset'() {
      if (await confirmDialog({ title: 'Voorbeelddata herstellen?', message: 'Alle wijzigingen in deze demo worden vervangen door nieuwe voorbeelddata rond vandaag.', confirm: 'Herstellen', danger: true })) {
        store.resetDemo(); location.hash = '#/diensten'; toast('Voorbeelddata hersteld', 'ok');
      }
    },
  },
};

function openForm(id) {
  const u = id ? store.user(id) : null;
  const me = store.me();
  const m = openModal({
    title: u ? 'Medewerker wijzigen' : 'Nieuwe medewerker',
    confirm: { label: 'Bewaar', onClick: () => { save(); return false; } },
    body: `<div class="sf">
      ${field('Naam', `<input type="text" id="em-name" maxlength="60" autocomplete="off" value="${esc(u?.name || '')}">`, { id: 'em-name' })}
      ${field('E-mail', `<input type="email" id="em-email" autocomplete="off" value="${esc(u?.email || '')}">`, { id: 'em-email' })}
      <div class="row2">
        ${field('Rol', `<select id="em-role">${Object.entries(ROLES).map(([k, v]) => `<option value="${k}"${u?.role === k ? ' selected' : ''}>${v}</option>`).join('')}</select>`, { id: 'em-role' })}
        ${field('Afdeling', `<select id="em-dept">${Object.entries(DEPTS).map(([k, v]) => `<option value="${k}"${u?.dept === k ? ' selected' : ''}>${v}</option>`).join('')}</select>`, { id: 'em-dept' })}
      </div>
      ${field(u ? 'Nieuw wachtwoord (leeg laten = ongewijzigd)' : 'Wachtwoord', `<input type="text" id="em-pw" autocomplete="off" value="">`, { id: 'em-pw' })}
      <div id="em-error" class="form-error" role="alert"></div>
      ${u && u.id !== me.id ? '<button type="button" class="btn btn-danger-outline btn-block" id="em-delete">Medewerker verwijderen</button>' : ''}
    </div>`,
  });
  const $ = m.$;
  const syncDept = () => { $('#em-dept').disabled = $('#em-role').value === 'manager'; };
  $('#em-role').addEventListener('change', syncDept); syncDept();
  $('#em-delete')?.addEventListener('click', async () => {
    if (await confirmDialog({ title: `${u.name} verwijderen?`, message: 'Alle diensten, aanvragen en uren van deze medewerker worden ook verwijderd.', confirm: 'Verwijderen', danger: true })) {
      const res = await store.deleteUser(u.id);
      if (!res.ok) { $('#em-error').textContent = res.error; return; }
      toast('Medewerker verwijderd'); m.close(true);
    }
  });
  async function save() {
    const err = (t) => { $('#em-error').textContent = t; };
    const name = $('#em-name').value.trim(), email = $('#em-email').value.trim(), pw = $('#em-pw').value;
    if (!name) return err('Vul een naam in.');
    if (!/^\S+@\S+\.\S+$/.test(email)) return err('Vul een geldig e-mailadres in.');
    if (!u && pw.length < 6) return err('Een wachtwoord heeft minstens 6 tekens.');
    if (u && pw && pw.length < 6) return err('Een wachtwoord heeft minstens 6 tekens.');
    err('');
    const res = await store.saveUser({ id: u?.id, name, email, role: $('#em-role').value, dept: $('#em-dept').value, password: pw });
    if (!res.ok) return err(res.error);
    toast(u ? 'Medewerker bijgewerkt' : 'Medewerker toegevoegd', 'ok');
    m.close(true);
  }
}
