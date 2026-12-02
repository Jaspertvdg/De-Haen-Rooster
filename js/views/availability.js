// Beschikbaarheid: onbeschikbaarheid doorgeven en volgen
import * as store from '../store.js';
import { esc, today, addDays, fmtDateRanges, fmtShort, datesBetween, fmtStamp } from '../util.js';
import { ST } from '../constants.js';
import { openModal, toast, field, alertBox, statusChip, empty, confirmDialog, icon, rankChips, whoHtml } from '../ui.js';

function card(r) {
  const tijd = r.allDay ? 'Hele dag' : `${r.start} - ${r.end}`;
  return `<article class="card req" style="--c:var(--c-onbeschikbaar)">
    <header class="req-head"><strong>${fmtDateRanges(r.dates)}</strong>${statusChip(r.status)}</header>
    <div class="req-line">${tijd}${r.reason ? ` · ${esc(r.reason)}` : ''}</div>
    ${rankChips(store.requestRanks(r), 'Jij bent nummer')}
    ${whoHtml(store.requestWho(r), { currentId: r.id })}
    ${r.managerNote ? `<p class="req-note">Opmerking manager: ${esc(r.managerNote)}</p>` : ''}
    ${r.decidedAt ? `<p class="req-sub">${r.status === ST.OK ? 'Goedgekeurd' : 'Afgewezen'} door ${esc(store.userName(r.decidedBy))} · ${fmtStamp(r.decidedAt)}</p>` : `<p class="req-sub">Aangevraagd op ${fmtStamp(r.submittedAt)}</p>`}
    ${r.status === ST.WACHT ? `<div class="req-actions"><button class="btn btn-ghost" data-action="unav-withdraw" data-id="${r.id}">Intrekken</button></div>` : ''}
  </article>`;
}

export default {
  id: 'beschikbaarheid',
  title: 'Beschikbaarheid',
  actions: () => `<button class="icon-btn" data-action="unav-new" aria-label="Onbeschikbaarheid doorgeven">${icon('plus')}</button>`,
  render(me) {
    const list = store.unavailabilityOf(me.id);
    return `<div class="stack">
      <button class="btn btn-primary btn-block" data-action="unav-new">Onbeschikbaarheid doorgeven</button>
      ${list.length ? list.map(card).join('') : empty('Je hebt nog geen onbeschikbaarheid doorgegeven.')}
    </div>`;
  },
  handlers: {
    'unav-new': () => openUnavForm(),
    async 'unav-withdraw'(el) {
      if (await confirmDialog({ title: 'Aanvraag intrekken?', message: 'De aanvraag wordt verwijderd.', confirm: 'Intrekken', danger: true })) {
        store.withdrawUnavailability(el.dataset.id); toast('Aanvraag ingetrokken');
      }
    },
  },
};

export function openUnavForm(startDate = today()) {
  const me = store.me();
  const st = { mode: 'dagen', dates: [], from: startDate, to: startDate, allDay: true, start: '17:00', end: '22:00', reason: '' };
  const m = openModal({
    title: 'Onbeschikbaar',
    confirm: { label: 'Verstuur', onClick: () => { send(); return false; } },
    body: `<div class="sf">
      <div class="seg" role="tablist">
        <button type="button" role="tab" class="active" data-mode="dagen">Losse dagen</button>
        <button type="button" role="tab" data-mode="periode">Periode</button>
      </div>
      <div id="ua-dagen">
        ${field('Datum toevoegen', `<div class="add-date"><input type="date" id="ua-date" min="${today()}" value="${startDate}"><button type="button" class="btn btn-secondary" id="ua-add">Toevoegen</button></div>`, { id: 'ua-date' })}
        <div id="ua-chips" class="chips" aria-live="polite"></div>
      </div>
      <div id="ua-periode" hidden>
        <div class="row2">
          ${field('Van', `<input type="date" id="ua-from" min="${today()}" value="${startDate}">`, { id: 'ua-from' })}
          ${field('Tot en met', `<input type="date" id="ua-to" min="${today()}" value="${startDate}">`, { id: 'ua-to' })}
        </div>
      </div>
      <label class="switch-row"><span>Hele dag</span><input type="checkbox" id="ua-allday" class="switch" checked></label>
      <div id="ua-times" hidden><div class="row2">
        ${field('Van', `<input type="time" id="ua-start" step="300" value="${st.start}">`, { id: 'ua-start' })}
        ${field('Tot', `<input type="time" id="ua-end" step="300" value="${st.end}">`, { id: 'ua-end' })}
      </div></div>
      ${field('Reden (optioneel)', `<input type="text" id="ua-reason" maxlength="150" placeholder="Bijv. tandarts">`, { id: 'ua-reason' })}
      <div id="ua-rank" aria-live="polite"></div>
      <div id="ua-warn" aria-live="polite"></div>
      <div id="ua-error" class="form-error" role="alert"></div>
    </div>`,
  });
  const $ = m.$;
  const chosenDates = () => (st.mode === 'dagen' ? st.dates : $('#ua-from').value && $('#ua-to').value ? datesBetween($('#ua-from').value, $('#ua-to').value) : []);
  const renderChips = () => {
    $('#ua-chips').innerHTML = st.dates.length
      ? st.dates.map((d) => `<span class="chip-x">${fmtShort(d)}<button type="button" data-rm="${d}" aria-label="Verwijder ${fmtShort(d)}">${icon('x', 14)}</button></span>`).join('')
      : '<span class="muted small">Nog geen datums gekozen.</span>';
  };
  const warn = () => {
    const dates = chosenDates();
    const allDay = $('#ua-allday').checked;
    const clash = dates.length ? store.shiftsOnDates(me.id, dates, allDay, $('#ua-start').value, $('#ua-end').value) : [];
    $('#ua-warn').innerHTML = clash.length ? alertBox(`Let op: je staat al ingeroosterd op ${clash.map((s) => fmtShort(s.date)).join(', ')}. De bedrijfsmanager beslist of je vrij krijgt.`) : '';
  };
  // Hoeveelste zou je zijn? (anderen die al vrij hebben gevraagd op de gekozen dagen)
  let rankReq = 0;
  const rankPreview = async () => {
    const ds = chosenDates().filter((d) => d >= today()).slice(0, 14);
    const mine = ++rankReq;
    if (!ds.length) { $('#ua-rank').innerHTML = ''; return; }
    const who = await store.dayRequestsFor(ds);
    if (mine !== rankReq || !$('#ua-rank')) return;
    const ranks = ds.map((d) => ({ date: d, rank: (who[d]?.length || 0) + 1, total: (who[d]?.length || 0) + 1 }));
    const some = ranks.some((x) => x.rank > 1);
    const names = ds.filter((d) => who[d]?.length).map((d) => `<div class="who-day"><span class="who-date">${esc(fmtShort(d))}</span><span class="who-list">${who[d].map((x) => `<span class="who"><b class="rank">${x.rank}</b>${esc(x.name)}<small${x.status === 'goedgekeurd' ? ' class="ok"' : ''}>${x.status === 'goedgekeurd' ? 'goedgekeurd' : 'in afwachting'}</small></span>`).join('')}</span></div>`).join('');
    $('#ua-rank').innerHTML = `<div class="rank-box">${rankChips(ranks, 'Als je dit nu aanvraagt, ben je nummer')}${names ? `<div class="who-box"><p class="muted small">Al vrij gevraagd:</p>${names}</div>` : ''}<p class="muted small">${some ? 'Een hoger nummer betekent dat er al collega’s vrij hebben gevraagd op die dag.' : 'Nog niemand heeft op deze dag vrij gevraagd.'}</p></div>`;
  };
  const refreshHints = () => { warn(); rankPreview(); };
  renderChips();
  m.el.addEventListener('click', (e) => {
    const modeBtn = e.target.closest('[data-mode]');
    if (modeBtn) {
      st.mode = modeBtn.dataset.mode;
      m.$$('[data-mode]').forEach((b) => b.classList.toggle('active', b === modeBtn));
      $('#ua-dagen').hidden = st.mode !== 'dagen'; $('#ua-periode').hidden = st.mode !== 'periode';
      refreshHints();
    }
    if (e.target.closest('#ua-add')) {
      const v = $('#ua-date').value;
      if (!v) return;
      if (v < today()) { $('#ua-error').textContent = 'Kies een datum vanaf vandaag.'; return; }
      $('#ua-error').textContent = '';
      if (!st.dates.includes(v)) st.dates.push(v);
      st.dates.sort(); renderChips(); refreshHints();
      $('#ua-date').value = addDays(v, 1);
    }
    const rm = e.target.closest('[data-rm]');
    if (rm) { st.dates = st.dates.filter((d) => d !== rm.dataset.rm); renderChips(); refreshHints(); }
  });
  m.el.addEventListener('change', (e) => {
    if (e.target.id === 'ua-allday') $('#ua-times').hidden = e.target.checked;
    if (e.target.id === 'ua-from' && $('#ua-to').value < e.target.value) $('#ua-to').value = e.target.value;
    refreshHints();
  });
  function send() {
    const err = (t) => { $('#ua-error').textContent = t; };
    const dates = chosenDates();
    const allDay = $('#ua-allday').checked;
    if (st.mode === 'periode') {
      if (!$('#ua-from').value || !$('#ua-to').value) return err('Vul een begin- en einddatum in.');
      if ($('#ua-to').value < $('#ua-from').value) return err('De einddatum ligt vóór de begindatum.');
      if (dates.length >= 120) return err('Kies een periode van maximaal 120 dagen.');
    }
    if (!dates.length) return err(st.mode === 'dagen' ? 'Voeg minstens één datum toe.' : 'Kies een periode.');
    if (dates.some((d) => d < today())) return err('Kies datums vanaf vandaag.');
    if (!allDay) {
      if (!$('#ua-start').value || !$('#ua-end').value) return err('Vul een begin- en eindtijd in.');
      if ($('#ua-start').value === $('#ua-end').value) return err('Begin- en eindtijd mogen niet gelijk zijn.');
    }
    store.addUnavailability({ userId: me.id, dates, allDay, start: $('#ua-start').value, end: $('#ua-end').value, reason: $('#ua-reason').value });
    toast('Aanvraag verstuurd. Status: in afwachting', 'ok');
    m.close(true);
    if (location.hash !== '#/beschikbaarheid') location.hash = '#/beschikbaarheid';
  }
}
