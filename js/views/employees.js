// Medewerkers (alleen bedrijfsmanager)
import * as store from '../store.js';
import { esc } from '../util.js';
import { ROLES, DEPTS, TYPES } from '../constants.js';
import { openModal, toast, field, icon, chip, confirmDialog } from '../ui.js';

function unlinkedHtml() {
  const list = store.unlinkedNames();
  if (!list.length) return '';
  return `<section class="card unlinked"><h2>Namen in het rooster zonder account</h2>
    <p class="muted small">Zodra iemand zich aanmeldt met precies deze voornaam en jij het account goedkeurt, worden de diensten automatisch gekoppeld.</p>
    <ul>${list.map((n) => `<li><strong>${esc(n.name)}</strong><span class="muted">${n.shifts} diensten${n.unav ? `, ${n.unav} periodes onbeschikbaar` : ''}</span></li>`).join('')}</ul></section>`;
}

export default {
  id: 'medewerkers',
  title: 'Medewerkers',
  actions: () => `<button class="icon-btn" data-action="emp-new" aria-label="Nieuwe medewerker">${icon('plus')}</button>`,
  render() {
    const list = store.users();
    return `<div class="stack tight">${list.map((u) => `
      <button type="button" class="card emp" style="--c:${u.dept ? TYPES[u.dept].color : 'var(--c-grey)'}" data-action="emp-edit" data-id="${u.id}">
        <span class="emp-main"><strong>${esc(u.name)}</strong><span class="muted">${esc(u.email)}</span></span>
        <span class="emp-tags">${chip(u.dept ? DEPTS[u.dept] : 'Management', 'neutral')}${u.role === 'manager' ? chip('Manager', 'me') : ''}</span>
      </button>`).join('')}
      </div>
      ${unlinkedHtml()}
      ${store.isRemote() ? '' : '<p class="demo-reset"><button class="link-btn" data-action="demo-reset">Voorbeelddata opnieuw laden</button></p>'}`;
  },
  handlers: {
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
