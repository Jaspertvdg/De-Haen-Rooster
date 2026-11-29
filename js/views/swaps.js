// Ruilen: scherm + "Dienst ruilen"-formulier
import * as store from '../store.js';
import { esc, fmtLong, fmtShort, today, fmtRange, fmtStamp } from '../util.js';
import { TYPES, SWAP } from '../constants.js';
import { openModal, toast, field, empty, swapChip, tabs, shiftLine, confirmDialog, icon } from '../ui.js';

let tab = 'open';

function requestCard(r, me) {
  const s = store.shift(r.shiftId);
  if (!s) return '';
  const sw = r.swapShiftId ? store.shift(r.swapShiftId) : null;
  const from = r.fromUser === me.id ? 'Jij' : store.userName(r.fromUser);
  const to = r.toUser ? (r.toUser === me.id ? 'jou' : store.userName(r.toUser)) : 'iedereen';
  const iAmTarget = r.toUser === me.id && r.status === SWAP.OFFER;
  const mine = r.fromUser === me.id;
  const open = r.status === SWAP.OFFER || r.status === SWAP.ACCEPTED;
  return `<article class="card req">
    <header class="req-head"><strong>${esc(from)} → ${esc(to)}</strong>${swapChip(r.status)}</header>
    <div class="req-line">${mine ? 'Jouw dienst' : `Dienst van ${esc(store.userName(r.fromUser))}`}</div>${shiftLine(s)}
    ${sw ? `<div class="req-line">${r.toUser === me.id ? 'Jouw dienst' : `Dienst van ${esc(store.userName(r.toUser))}`}, in ruil</div>${shiftLine(sw)}` : ''}
    ${r.note ? `<p class="req-note">“${esc(r.note)}”</p>` : ''}
    ${r.status === SWAP.NEE && r.managerNote ? `<p class="req-note">${esc(r.managerNote)}</p>` : ''}
    ${r.status === SWAP.ACCEPTED ? `<p class="req-sub">Wacht op goedkeuring van de bedrijfsmanager.</p>` : ''}
    ${r.decidedAt && (r.status === SWAP.OK || r.status === SWAP.NEE) ? `<p class="req-sub">${r.status === SWAP.OK ? 'Goedgekeurd' : 'Afgewezen'} door ${esc(store.userName(r.decidedBy))} · ${fmtStamp(r.decidedAt)}</p>` : ''}
    ${iAmTarget || (mine && open) ? `<div class="req-actions">
      ${iAmTarget ? `<button class="btn btn-ok" data-action="swap-accept" data-id="${r.id}">Accepteren</button><button class="btn btn-danger-outline" data-action="swap-decline" data-id="${r.id}">Weigeren</button>` : ''}
      ${mine && open ? `<button class="btn btn-ghost" data-action="swap-withdraw" data-id="${r.id}">Intrekken</button>` : ''}
    </div>` : ''}
  </article>`;
}

function offerCard(r, me) {
  const s = store.shift(r.shiftId);
  if (!s) return '';
  return `<article class="card req">
    <header class="req-head"><strong>${esc(store.userName(r.fromUser))} biedt een dienst aan</strong>${swapChip(r.status)}</header>
    ${shiftLine(s)}
    ${r.note ? `<p class="req-note">“${esc(r.note)}”</p>` : ''}
    <div class="req-actions"><button class="btn btn-primary" data-action="swap-accept" data-id="${r.id}">Overnemen</button></div>
  </article>`;
}

export default {
  id: 'ruilen',
  title: 'Ruilen',
  actions: () => `<button class="icon-btn" data-action="swap-pick" aria-label="Dienst ruilen">${icon('plus')}</button>`,
  render(me) {
    const all = store.swaps().filter((r) => store.shift(r.shiftId));
    const offers = all.filter((r) => r.status === SWAP.OFFER && !r.toUser && r.fromUser !== me.id && store.shift(r.shiftId).date >= today())
      .sort((a, b) => store.shift(a.shiftId).date.localeCompare(store.shift(b.shiftId).date));
    const mine = all.filter((r) => r.fromUser === me.id || r.toUser === me.id).sort((a, b) => b.createdAt - a.createdAt);
    const todo = mine.filter((r) => r.toUser === me.id && r.status === SWAP.OFFER).length;
    return `${tabs([{ id: 'open', label: 'Open aanbod', count: offers.length }, { id: 'mine', label: 'Mijn ruilverzoeken', count: todo }], tab)}
      <div class="stack">
      ${tab === 'open'
        ? (offers.length ? offers.map((r) => offerCard(r, me)).join('') : empty('Er zijn nu geen diensten aangeboden.'))
        : (mine.length ? mine.map((r) => requestCard(r, me)).join('') : empty('Je hebt nog geen ruilverzoeken. Open een eigen dienst en kies “Dienst ruilen”.'))}
      </div>`;
  },
  handlers: {
    tab: (el) => { tab = el.dataset.tab; return 'render'; },
    'swap-pick': () => openPicker(),
    async 'swap-accept'(el) {
      const me = store.me();
      const r = store.swaps().find((x) => x.id === el.dataset.id);
      const s = r && store.shift(r.shiftId);
      if (!s) return;
      const ok = await confirmDialog({ title: r.toUser ? 'Ruil accepteren?' : 'Dienst overnemen?', message: `${fmtLong(s.date)}, ${fmtRange(s.start, s.end)} (${TYPES[s.type].label}). Na jouw akkoord moet de bedrijfsmanager de ruil nog goedkeuren.`, confirm: r.toUser ? 'Accepteren' : 'Overnemen' });
      if (!ok) return;
      const res = store.acceptSwap(r.id, me.id);
      if (!res.ok) toast(res.error, 'error'); else { toast('Verstuurd naar de bedrijfsmanager', 'ok'); tab = 'mine'; }
    },
    async 'swap-decline'(el) {
      const ok = await confirmDialog({ title: 'Ruil weigeren?', message: 'De aanvrager krijgt hiervan een melding.', confirm: 'Weigeren', danger: true });
      if (ok) { store.declineSwap(el.dataset.id, store.me().id); toast('Ruilverzoek geweigerd'); }
    },
    async 'swap-withdraw'(el) {
      const ok = await confirmDialog({ title: 'Ruilverzoek intrekken?', message: 'Het verzoek wordt verwijderd.', confirm: 'Intrekken', danger: true });
      if (ok) { store.withdrawSwap(el.dataset.id); toast('Ruilverzoek ingetrokken'); }
    },
  },
};

/** Kies een eigen aankomende dienst om te ruilen. */
function openPicker() {
  const me = store.me();
  const list = store.shiftsOfUser(me.id).filter((s) => s.date >= today() && !store.swapFor(s.id));
  const m = openModal({
    title: 'Kies een dienst', variant: 'sheet', cancel: 'Sluit',
    body: list.length ? `<div class="pick-list">${list.map((s) => `<button class="pick-row" data-id="${s.id}" style="--c:${TYPES[s.type].color}"><span class="type-bar"></span><span><strong>${fmtLong(s.date)}</strong><br><span class="muted">${fmtRange(s.start, s.end)} · ${TYPES[s.type].label}</span></span></button>`).join('')}</div>` : empty('Je hebt geen aankomende diensten om te ruilen.'),
  });
  m.el.addEventListener('click', (e) => {
    const b = e.target.closest('.pick-row');
    if (b) { m.close(); setTimeout(() => openSwapForm(b.dataset.id), 120); }
  });
}

export function openSwapForm(shiftId) {
  const me = store.me();
  const s = store.shift(shiftId);
  if (!s) return;
  const st = { mode: 'open', to: '', swapShift: '', note: '' };
  const colleagues = store.users().filter((u) => u.id !== me.id);
  const m = openModal({
    title: 'Dienst ruilen',
    confirm: { label: 'Versturen', onClick: () => { send(); return false; } },
    body: `<div class="sf">
      <div class="swap-shift">${shiftLine(s, true)}</div>
      <fieldset class="radio-group"><legend class="sr-only">Hoe wil je ruilen?</legend>
        <label class="radio-card"><input type="radio" name="sw-mode" value="open" checked>
          <span><strong>Aanbieden aan iedereen</strong><small>Alle collega’s krijgen een melding; wie het eerst overneemt, gaat naar de bedrijfsmanager.</small></span></label>
        <label class="radio-card"><input type="radio" name="sw-mode" value="direct">
          <span><strong>Ruilen met een specifieke collega</strong><small>Eventueel tegen een dienst van die collega.</small></span></label>
      </fieldset>
      <div id="sw-direct" hidden>
        ${field('Collega', `<select id="sw-to"><option value="">Kies een collega…</option>${colleagues.map((u) => `<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select>`, { id: 'sw-to' })}
        <div id="sw-shift-wrap"></div>
      </div>
      ${field('Opmerking (optioneel)', `<textarea id="sw-note" rows="2" maxlength="200" placeholder="Bijv. reden van de ruil"></textarea>`, { id: 'sw-note' })}
      <div id="sw-error" class="form-error" role="alert"></div>
      <p class="muted small">Pas na akkoord van de collega én goedkeuring van de bedrijfsmanager wordt het rooster aangepast.</p>
    </div>`,
  });
  const $ = m.$;
  const shiftOptions = (uid) => {
    const list = store.shiftsOfUser(uid).filter((x) => x.date >= today() && !store.swapFor(x.id));
    return `<option value="">Geen, de collega neemt mijn dienst over</option>${list.map((x) => `<option value="${x.id}">${fmtShort(x.date)} · ${fmtRange(x.start, x.end)} · ${TYPES[x.type].label}</option>`).join('')}`;
  };
  m.el.addEventListener('change', (e) => {
    if (e.target.name === 'sw-mode') { st.mode = e.target.value; $('#sw-direct').hidden = st.mode !== 'direct'; }
    if (e.target.id === 'sw-to') {
      st.to = e.target.value;
      $('#sw-shift-wrap').innerHTML = st.to ? field('Tegen een dienst van deze collega (optioneel)', `<select id="sw-shift">${shiftOptions(st.to)}</select>`, { id: 'sw-shift' }) : '';
    }
  });
  function send() {
    const err = (t) => { $('#sw-error').textContent = t; };
    if (st.mode === 'direct' && !st.to) return err('Kies een collega.');
    const res = store.createSwap({
      shiftId: s.id, toUser: st.mode === 'direct' ? st.to : null,
      swapShiftId: st.mode === 'direct' ? ($('#sw-shift')?.value || null) : null, note: $('#sw-note').value,
    });
    if (!res.ok) return err(res.error);
    toast(st.mode === 'direct' ? 'Ruilverzoek verstuurd naar je collega' : 'Dienst aangeboden aan iedereen', 'ok');
    tab = 'mine';
    m.close(true);
    if (location.hash !== '#/ruilen') location.hash = '#/ruilen';
  }
}
