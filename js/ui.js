// Gedeelde UI-bouwstenen: iconen, modals, toasts, kaarten.
import { esc, fmtLong, fmtShort, shiftTime, noEnd } from './util.js';
import { TYPES, ST_LABEL, SWAP_LABEL, SWAP } from './constants.js';
import * as store from './store.js';

const P = {
  menu: '<line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
  left: '<polyline points="15 18 9 12 15 6"/>',
  right: '<polyline points="9 18 15 12 9 6"/>',
  down: '<polyline points="6 9 12 15 18 9"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  swap: '<polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  list: '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>',
  grid: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/>',
  ban: '<circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/>',
  inbox: '<polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
  repeat: '<polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  flask: '<path d="M9 3h6"/><path d="M10 3v6L4.5 19a1.5 1.5 0 0 0 1.3 2h12.4a1.5 1.5 0 0 0 1.3-2L14 9V3"/><line x1="7" y1="15" x2="17" y2="15"/>',
  alert: '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
};
export const icon = (name, size = 24) => `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name]}</svg>`;

// ---------- Chips ----------
export const chip = (label, kind = 'neutral') => `<span class="chip chip-${kind}">${esc(label)}</span>`;
export const statusChip = (st) => chip(ST_LABEL[st] || st, st === 'goedgekeurd' ? 'ok' : st === 'afgewezen' ? 'nee' : 'wacht');
export const swapChip = (st) => chip(SWAP_LABEL[st] || st, st === SWAP.OK ? 'ok' : st === SWAP.NEE ? 'nee' : 'wacht');

// ---------- Dienstkaart ----------
export function shiftCard(s, { showType = false, you = null } = {}) {
  const t = TYPES[s.type];
  const tijd = shiftTime(s);
  const titel = s.type === 'agenda'
    ? `<span class="shift-time">${tijd}</span> <span class="shift-name">${s.allDay ? '– ' : ''}${esc(s.description)}</span>`
    : `<span class="shift-time">${tijd}</span> <span class="shift-name">${esc(store.displayName(s))}</span>`;
  const meta = [];
  if (showType) meta.push(t.label);
  if (s.brk) meta.push(`pauze ${s.brk} min`);
  if (s.note) meta.push(esc(s.note));
  const swap = s.derived ? null : store.swapFor(s.id);
  const badges = [];
  if (you && s.userId === you) badges.push(chip('jij', 'me'));
  if (s.recurringId) badges.push(chip('vast', 'neutral'));
  if (!s.derived && noEnd(s) && store.isManager()) badges.push(chip('eindtijd invullen', 'nee'));
  if (swap) badges.push(chip(swap.status === SWAP.OFFER ? 'ruil aangeboden' : 'ruil wacht op manager', 'wacht'));
  return `<button type="button" class="card shift" style="--c:${t.color}" data-action="open-shift" data-id="${esc(s.id)}">
    <span class="shift-main"><span class="shift-line">${titel}</span>${meta.length ? `<span class="shift-meta">${meta.join(' · ')}</span>` : ''}</span>
    ${badges.length ? `<span class="shift-badges">${badges.join('')}</span>` : ''}
  </button>`;
}

export const empty = (text) => `<div class="empty">${esc(text)}</div>`;

// ---------- Toast ----------
export function toast(text, kind = 'info') {
  const root = document.getElementById('toast-root');
  const el = document.createElement('div');
  el.className = `toast toast-${kind}`;
  el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  el.textContent = text;
  root.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 250); }, kind === 'error' ? 4500 : 2800);
}

// ---------- Modals ----------
const stack = [];

/**
 * variant: 'full' (formulier met Annuleer/Bewaar), 'sheet' (onderaan), 'dialog' (bevestiging)
 * confirm: { label, onClick(modal) → false laat het scherm open }
 */
export function openModal({ title, variant = 'full', cancel = 'Annuleer', confirm = null, body = '', onMount = null }) {
  const layer = document.createElement('div');
  layer.className = `modal-layer ${variant}`;
  layer.innerHTML = `<div class="modal-backdrop" data-m="cancel"></div>
    <section class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}" tabindex="-1">
      ${variant === 'dialog' ? '' : `<header class="modal-bar">
        <button type="button" class="bar-btn" data-m="cancel">${esc(cancel)}</button>
        <h2>${esc(title)}</h2>
        ${confirm ? `<button type="button" class="bar-btn primary" data-m="confirm">${esc(confirm.label)}</button>` : '<span class="bar-btn"></span>'}
      </header>`}
      <div class="modal-body">${body}</div>
    </section>`;
  const opener = document.activeElement;
  const m = {
    el: layer,
    $: (sel) => layer.querySelector(sel),
    $$: (sel) => [...layer.querySelectorAll(sel)],
    setBody(html) { layer.querySelector('.modal-body').innerHTML = html; },
    close(result) {
      const i = stack.indexOf(m); if (i >= 0) stack.splice(i, 1);
      layer.classList.add('closing');
      setTimeout(() => layer.remove(), 180);
      if (!stack.length) document.documentElement.classList.remove('modal-open');
      if (opener && opener.focus && document.contains(opener)) opener.focus({ preventScroll: true });
      m.onClose?.(result);
    },
  };
  layer.addEventListener('click', (e) => {
    const b = e.target.closest('[data-m]');
    if (!b || !layer.contains(b)) return;
    if (b.dataset.m === 'cancel') m.close(false);
    else if (b.dataset.m === 'confirm') { if (confirm.onClick(m) !== false) m.close(true); }
  });
  document.getElementById('modal-root').appendChild(layer);
  stack.push(m);
  document.documentElement.classList.add('modal-open');
  requestAnimationFrame(() => layer.classList.add('in'));
  layer.querySelector('.modal').focus({ preventScroll: true });
  onMount?.(m);
  return m;
}
export const topModal = () => stack[stack.length - 1];
export function closeAllModals() { [...stack].reverse().forEach((m) => m.close(false)); }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && stack.length) topModal().close(false); });

export function confirmDialog({ title, message, confirm = 'Bevestigen', cancel = 'Annuleer', danger = false }) {
  return new Promise((resolve) => {
    const m = openModal({
      title, variant: 'dialog',
      body: `<h2 class="dlg-title">${esc(title)}</h2><p class="dlg-text">${esc(message)}</p>
        <div class="dlg-actions"><button type="button" class="btn btn-ghost" data-m="cancel">${esc(cancel)}</button>
        <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-m="confirm">${esc(confirm)}</button></div>`,
      confirm: { label: confirm, onClick: () => { resolve(true); } },
    });
    m.onClose = (r) => { if (r !== true) resolve(false); };
  });
}

/** Keuzescherm met meerdere knoppen. Geeft de gekozen waarde terug, of null bij Annuleer. */
export function choiceDialog({ title, message, options, cancel = 'Annuleer' }) {
  return new Promise((resolve) => {
    const m = openModal({
      title, variant: 'dialog',
      body: `<h2 class="dlg-title">${esc(title)}</h2><p class="dlg-text">${esc(message)}</p>
        <div class="dlg-choices">${options.map((o, i) => `<button type="button" class="btn ${o.danger ? 'btn-danger' : 'btn-secondary'} btn-block" data-choice="${i}">${esc(o.label)}</button>`).join('')}
        <button type="button" class="btn btn-ghost btn-block" data-m="cancel">${esc(cancel)}</button></div>`,
    });
    let chosen = null;
    m.el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-choice]');
      if (b) { chosen = options[Number(b.dataset.choice)].value; m.close(true); }
    });
    m.onClose = () => resolve(chosen);
  });
}

// ---------- Formulierhulp ----------
export const field = (label, control, { id = '', hint = '' } = {}) =>
  `<div class="field"><label${id ? ` for="${id}"` : ''}>${esc(label)}</label>${control}${hint ? `<div class="field-hint">${hint}</div>` : ''}</div>`;
export const alertBox = (html, kind = 'warn') => `<div class="alert alert-${kind}" role="${kind === 'warn' ? 'alert' : 'note'}">${icon('alert', 18)}<div>${html}</div></div>`;

/** Volgnummers van een verzoek om vrij: per dag een rondje met 1, 2, 3, ... (hoeveelste er die dag vrij vraagt). */
export function rankChips(ranks, label = 'Volgorde') {
  if (!ranks.length) return '';
  const shown = ranks.slice(0, 14);
  return `<div class="rank-row"><span class="muted small">${esc(label)}:</span>${shown.map((x) => `<span class="rank-day" title="Nummer ${x.rank} van ${x.total} aanvragen voor ${esc(fmtLong(x.date))}"><span class="rank-date">${esc(fmtShort(x.date))}</span><b class="rank" aria-label="nummer ${x.rank}">${x.rank}</b></span>`).join('')}${ranks.length > shown.length ? '<span class="muted small">…</span>' : ''}</div>`;
}

/** "Wie vroeg ook vrij?": per dag de namen in volgorde van indienen, met status. open = standaard uitgeklapt. */
export function whoHtml(items, { open = false, currentId = null } = {}) {
  if (!items.length) return '';
  const others = new Set(items.flatMap((i) => i.list.filter((x) => x.requestId !== currentId && !x.isMe).map((x) => x.name))).size;
  const day = (it) => `<div class="who-day"><span class="who-date">${esc(fmtShort(it.date))}</span><span class="who-list">${it.list.map((x) =>
    `<span class="who${x.requestId === currentId ? ' cur' : ''}"><b class="rank">${x.rank}</b>${esc(x.isMe ? 'Jij' : x.name)}<small${x.status === 'goedgekeurd' ? ' class="ok"' : ''}>${x.status === 'goedgekeurd' ? 'goedgekeurd' : 'in afwachting'}</small></span>`).join('')}${it.list.length === 1 ? '<span class="muted small">Verder niemand</span>' : ''}</span></div>`;
  return `<details class="rank-who"${open ? ' open' : ''}><summary>Wie vroeg ook vrij? <span class="muted">${others ? `(${others} ${others === 1 ? 'collega' : 'collega’s'})` : '(niemand anders)'}</span></summary>${items.slice(0, 14).map(day).join('')}</details>`;
}

// ---------- Tabs & regels ----------
export const tabs = (items, active) => `<div class="tabs" role="tablist">${items.map((t) =>
  `<button type="button" role="tab" aria-selected="${t.id === active}" class="tab${t.id === active ? ' active' : ''}" data-action="tab" data-tab="${t.id}">${esc(t.label)}${t.count ? `<span class="count">${t.count}</span>` : ''}</button>`).join('')}</div>`;

/** Compacte dienstomschrijving met kleurstreep, voor in aanvragen. */
export const shiftLine = (s) => `<div class="shiftline" style="--c:${TYPES[s.type].color}"><span class="type-bar"></span><span><strong>${fmtLong(s.date)}</strong> · ${shiftTime(s)} · ${TYPES[s.type].label}</span></div>`;
