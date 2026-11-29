// Meldingen
import * as store from '../store.js';
import { esc, fmtStamp } from '../util.js';
import { empty } from '../ui.js';
import { pushCardHtml } from '../pushui.js';

export default {
  id: 'meldingen',
  title: 'Meldingen',
  actions: (me) => store.unreadCount(me.id) ? `<button class="bar-text" data-action="notif-readall">Alles gelezen</button>` : '',
  render(me) {
    const list = store.notificationsFor(me.id);
    return pushCardHtml({ full: true }) + (list.length
      ? `<div class="stack tight" style="margin-top:12px">${list.map((n) => `<button type="button" class="card notif${n.read ? '' : ' unread'}" data-action="notif-open" data-id="${n.id}" data-link="${esc(n.link)}">
          <span class="notif-dot" aria-hidden="true"></span><span class="notif-main"><span>${esc(n.text)}</span><small class="muted">${fmtStamp(n.createdAt)}${n.read ? '' : ' · nieuw'}</small></span></button>`).join('')}</div>`
      : empty('Geen meldingen.'));
  },
  handlers: {
    'notif-readall': () => store.markAllRead(store.me().id),
    'notif-open': (el) => { store.markRead(el.dataset.id); if (el.dataset.link) location.hash = el.dataset.link; },
  },
};
