import { GitHubStore, DemoStore } from './store.js';
import { MONTHS, iso, daysIn, weekday, today, occurrences, spanText, longDate } from './dates.js';

const KINDS = { birthday: 'Birthdays', trip: 'Trips', event: 'Events', attend: 'From “To attend”' };
const LISTS = {
  buy: { name: 'To buy', hint: 'Paste a link or type a name', empty: 'Nothing to buy yet.', done: 'Bought' },
  attend: { name: 'To attend', hint: 'Paste a link or type a name', empty: 'No plans yet.', done: 'Attended' },
  watch: { name: 'To watch', hint: 'Paste a link or type a film', empty: 'Nothing to watch yet.', done: 'Watched' },
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

let store = null;
let data = { events: [], items: [] };
let year = new Date().getFullYear();
let activeList = 'buy';
let tab = location.hash === '#lists' ? 'lists' : 'calendar';
const openDone = new Set();

/** Builds an element. Text is always set as text, never as HTML. */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key in node && key !== 'list') node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

/** Returns a safe web address, or '' if the text isn't one. */
function cleanLink(text) {
  let value = (text || '').trim();
  if (!value) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(value) && /^[^\s/]+\.[^\s]{2,}$/.test(value)) value = `https://${value}`;
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch { return ''; }
}
const siteOf = (link) => new URL(link).hostname.replace(/^www\./, '');

/** A readable name from a link, e.g. …/desk-lamp-black.html → "Desk lamp black". */
function nameFromLink(link) {
  const url = new URL(link);
  let parts = [];
  try { parts = decodeURIComponent(url.pathname).split('/').filter(Boolean); } catch { /* odd address */ }
  const best = parts.reverse().find((p) => /\p{L}{3,}/u.test(p) && /[-_ ]/.test(p));
  if (!best) return siteOf(link);
  const words = best.replace(/\.\w{2,5}$/, '').replace(/[-_+\s]+/g, ' ').trim();
  return (words[0].toUpperCase() + words.slice(1)).slice(0, 120);
}

/* ---------- status line ---------- */
let statusTimer;
function status(text, { error = false, keep = false } = {}) {
  const node = $('#status');
  clearTimeout(statusTimer);
  node.textContent = text;
  node.classList.toggle('bad', error);
  if (text && !keep) statusTimer = setTimeout(() => { node.textContent = ''; }, error ? 9000 : 2000);
}

/* ---------- calendar ---------- */
function renderCalendar() {
  $('#year-label').textContent = year;
  const all = occurrences(data, year);
  const now = today();
  $('#months').replaceChildren(...MONTHS.map((name, index) => {
    const m = index + 1;
    const total = daysIn(year, m);
    const from = iso(year, m, 1), to = iso(year, m, total);
    const mine = all.filter((o) => o.start <= to && o.end >= from);

    const grid = el('div', { class: 'grid' });
    for (const d of ['M', 'T', 'W', 'T', 'F', 'S', 'S']) grid.append(el('span', { class: 'wd', ariaHidden: 'true' }, d));
    for (let day = 1; day <= total; day++) {
      const date = iso(year, m, day);
      const here = mine.filter((o) => o.start <= date && o.end >= date);
      const names = here.map((o) => o.label).join(', ');
      const cell = el('button', {
        type: 'button', class: 'day', title: names || undefined,
        'aria-label': `${longDate(date)}${names ? `: ${names}` : ''}. Add event`,
        onclick: () => openEvent(null, date),
      }, String(day));
      if (day === 1) cell.style.gridColumnStart = weekday(year, m, 1) + 1;
      if (weekday(year, m, day) > 4) cell.classList.add('weekend');
      if (date === now) { cell.classList.add('today'); cell.setAttribute('aria-current', 'date'); }
      if (here.length) {
        cell.classList.add('marked');
        const kinds = [...new Set(here.map((o) => o.kind))].slice(0, 3);
        const step = 100 / kinds.length;
        cell.style.background = kinds.length === 1 ? `var(--${kinds[0]})`
          : `linear-gradient(135deg, ${kinds.map((k, i) => `var(--${k}) ${i * step}% ${(i + 1) * step}%`).join(', ')})`;
        if (here.some((o) => o.start < date)) cell.classList.add('joins-left');
        if (here.some((o) => o.end > date)) cell.classList.add('joins-right');
      }
      grid.append(cell);
    }

    const list = el('ul', { class: 'names' }, ...mine.map((o) => el('li', {},
      el('button', {
        type: 'button', class: o.end < now ? 'past' : '',
        onclick: () => (o.type === 'item' ? openItem(o.source) : openEvent(o.source)),
      },
      el('i', { class: `dot ${o.kind}` }),
      el('span', {}, el('b', {}, spanText(o.start, o.end)), ` ${o.label}`)))));

    return el('article', { class: `month${now.startsWith(from.slice(0, 7)) ? ' current' : ''}` },
      el('h2', {}, name), grid, list);
  }));
}

/* ---------- lists ---------- */
function renderLists() {
  // Keep half-typed quick-add text when the page refreshes itself.
  const typed = Object.fromEntries($$('.quick input').map((i) => [i.name, i.value]));
  const focused = document.activeElement?.closest?.('.quick') ? document.activeElement.name : null;

  const open = (key) => data.items.filter((i) => i.list === key && !i.done);
  $('#list-switch').replaceChildren(...Object.entries(LISTS).map(([key, info]) => el('button', {
    type: 'button', 'aria-pressed': String(key === activeList),
    onclick: () => { activeList = key; renderLists(); },
  }, `${info.name} `, el('small', {}, String(open(key).length)))));

  $('#columns').replaceChildren(...Object.entries(LISTS).map(([key, info]) => {
    const waiting = open(key);
    if (key === 'attend') waiting.sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
    const finished = data.items.filter((i) => i.list === key && i.done);
    return el('section', { class: `column${key === activeList ? ' active' : ''}`, 'aria-label': info.name },
      el('h2', {}, info.name, ' ', el('small', {}, String(waiting.length))),
      el('form', { class: 'quick', onsubmit: (e) => { e.preventDefault(); quickAdd(key, e.currentTarget); } },
        el('input', { name: key, placeholder: info.hint, 'aria-label': `Add to ${info.name}`, autocomplete: 'off', maxLength: 2000, value: typed[key] || '' }),
        el('button', { type: 'submit' }, 'Add')),
      waiting.length ? el('ul', { class: 'items' }, ...waiting.map(itemRow)) : el('p', { class: 'empty' }, info.empty),
      finished.length > 0 && el('details', {
        open: openDone.has(key),
        ontoggle: (e) => (e.currentTarget.open ? openDone.add(key) : openDone.delete(key)),
      }, el('summary', {}, `${info.done} (${finished.length})`), el('ul', { class: 'items' }, ...finished.map(itemRow))));
  }));
  if (focused) $(`.quick input[name=${focused}]`).focus();
}

function itemRow(item) {
  const link = cleanLink(item.link);
  const facts = [item.date && longDate(item.date), item.price, link && siteOf(link), item.by && `added by ${item.by}`].filter(Boolean);
  return el('li', { class: item.done ? 'done' : '' },
    el('input', {
      type: 'checkbox', checked: item.done, 'aria-label': `${LISTS[item.list].done}: ${item.title}`,
      onchange: (e) => toggleDone(item, e.currentTarget.checked),
    }),
    el('div', { class: 'what' },
      link ? el('a', { href: link, target: '_blank', rel: 'noopener noreferrer' }, item.title) : el('span', { class: 'title' }, item.title),
      facts.length > 0 && el('small', {}, facts.join(' · ')),
      item.notes && el('p', {}, item.notes)),
    el('button', { type: 'button', class: 'quiet', 'aria-label': `Edit ${item.title}`, onclick: () => openItem(item) }, 'Edit'));
}

function render() {
  $('#calendar').hidden = tab !== 'calendar';
  $('#lists').hidden = tab !== 'lists';
  $('#year-nav').hidden = tab !== 'calendar';
  $('#add').textContent = tab === 'calendar' ? 'Add event' : 'Add item';
  for (const a of $$('[data-tab]')) {
    if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  renderCalendar();
  renderLists();
}

/* ---------- saving ---------- */
async function save(apply, message) {
  status('Saving…', { keep: true });
  try {
    data = await store.change(apply, message);
    render();
    status(store.demo ? 'Sample data, not saved' : 'Saved');
  } catch (error) {
    status('Not saved', { error: true });
    throw error;
  }
}

function put(collection, record) {
  const at = collection.findIndex((r) => r.id === record.id);
  if (at < 0) collection.push(record); else collection[at] = { ...collection[at], ...record };
}

async function toggleDone(item, done) {
  try {
    await save((d) => { const found = d.items.find((i) => i.id === item.id); if (found) found.done = done; },
      `${done ? 'Done' : 'Not done'}: ${item.title}`);
  } catch (error) { render(); status(error.message, { error: true }); }
}

async function quickAdd(list, form) {
  const input = $('input', form);
  const text = input.value.trim();
  if (!text || form.dataset.busy) return;
  form.dataset.busy = '1';
  const link = cleanLink(text);
  const item = { id: crypto.randomUUID(), list, title: link ? nameFromLink(link) : text.slice(0, 200), link, done: false, by: store.name };
  input.value = '';
  try {
    await save((d) => { if (!d.items.some((i) => i.id === item.id)) d.items.unshift(item); }, `Add: ${item.title}`);
  } catch (error) {
    const current = $(`.quick input[name=${list}]`);
    if (!current.value) current.value = text;
    status(error.message, { error: true });
  } finally { delete form.dataset.busy; }
}

/* ---------- add / edit windows ---------- */
function setUpDialog(dialog, { switchName, collect, collection, noun }) {
  const form = $('form', dialog);
  const errorLine = $('.error', form);
  const deleteButton = $('[data-delete]', form);
  const submit = $('[type=submit]', form);
  let current = null;

  const showError = (text) => { errorLine.textContent = text; errorLine.hidden = !text; };
  const fit = () => {
    const chosen = form.elements[switchName].value;
    for (const part of $$('[data-for]', form)) part.hidden = !part.dataset.for.split(' ').includes(chosen);
    const label = $('[data-start-label]', form);
    if (label) label.textContent = chosen === 'birthday' ? 'Date' : 'Starts';
  };
  const busy = (on) => { for (const b of $$('button', form)) b.disabled = on; submit.textContent = on ? 'Saving…' : 'Save'; };
  const run = async (apply, message) => {
    busy(true); showError('');
    try { await save(apply, message); dialog.close(); } catch (error) { showError(error.message); } finally { busy(false); }
  };

  form.addEventListener('change', fit);
  $('[data-cancel]', form).addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', (e) => { if (submit.disabled) e.preventDefault(); });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(form));
    const result = collect(values, form);
    if (typeof result === 'string') { showError(result); return; }
    const record = { ...result, id: current?.id || crypto.randomUUID(), by: current?.by || store.name };
    run((d) => put(d[collection], record), `${current ? 'Edit' : 'Add'}: ${record.title}`);
  });
  deleteButton.addEventListener('click', () => {
    if (!deleteButton.dataset.sure) { deleteButton.dataset.sure = '1'; deleteButton.textContent = 'Really delete?'; return; }
    const { id, title } = current;
    run((d) => { d[collection] = d[collection].filter((r) => r.id !== id); }, `Delete: ${title}`);
  });

  return (record, defaults) => {
    current = record;
    form.reset();
    showError('');
    const values = { ...defaults, ...record };
    for (const [key, value] of Object.entries(values)) {
      const field = form.elements[key];
      if (!field) continue;
      if (field.type === 'checkbox') field.checked = Boolean(value); else field.value = value ?? '';
    }
    $('h2', form).textContent = `${record ? 'Edit' : 'New'} ${noun}`;
    deleteButton.hidden = !record;
    deleteButton.textContent = 'Delete';
    delete deleteButton.dataset.sure;
    fit();
    dialog.showModal();
    form.elements.title.focus();
  };
}

const showEvent = setUpDialog($('#event-dialog'), {
  switchName: 'kind', collection: 'events', noun: 'event',
  collect(v, form) {
    const birthday = v.kind === 'birthday';
    const title = v.title.trim();
    if (!title) return 'Give it a name.';
    if (!v.start) return 'Choose a date.';
    const end = birthday || v.end === v.start ? '' : v.end;
    if (end && end < v.start) return 'The end date is before the start date.';
    const yearly = birthday || (v.kind === 'event' && form.elements.yearly.checked);
    if (yearly && end && Date.parse(end) - Date.parse(v.start) > 300 * 864e5) return 'An event that repeats every year must be shorter than a year.';
    const birthYear = birthday && v.birthYear ? Number(v.birthYear) : null;
    if (birthYear !== null && !(birthYear >= 1900 && birthYear <= 2100)) return 'Write the birth year with four digits, such as 1990.';
    const link = birthday ? '' : cleanLink(v.link);
    if (!birthday && v.link.trim() && !link) return 'That link doesn’t look like a web address.';
    return { title, kind: v.kind, start: v.start, end, yearly, birthYear, link, notes: v.notes.trim() };
  },
});
function openEvent(event, date) {
  const t = today();
  showEvent(event, { kind: 'event', start: date || (t.startsWith(String(year)) ? t : iso(year, 1, 1)) });
}

const showItem = setUpDialog($('#item-dialog'), {
  switchName: 'list', collection: 'items', noun: 'item',
  collect(v) {
    const link = cleanLink(v.link);
    if (v.link.trim() && !link) return 'That link doesn’t look like a web address.';
    const title = v.title.trim() || (link && nameFromLink(link));
    if (!title) return 'Give it a name or a link.';
    return {
      list: v.list, title, link, notes: v.notes.trim(),
      price: v.list === 'buy' ? v.price.trim() : '',
      date: v.list === 'attend' ? v.date : '',
    };
  },
});
const openItem = (item) => showItem(item, { list: activeList });

/* ---------- start ---------- */
async function refresh() {
  if (!store || store.demo || document.hidden) return;
  try {
    const latest = await store.load();
    if (JSON.stringify(latest) !== JSON.stringify(data)) { data = latest; render(); }
    if ($('#status').classList.contains('bad')) status('');
  } catch (error) {
    if (error.signedOut) { store.signOut(); store = null; for (const d of $$('dialog[open]')) d.close(); showSignIn(error.message); } else status(error.message, { error: true, keep: true });
  }
}

function showSignIn(message = '') {
  $('#app').hidden = true;
  $('#signin').hidden = false;
  const line = $('#signin .error');
  line.textContent = message;
  line.hidden = !message;
}

function showApp() {
  $('#signin').hidden = true;
  $('#app').hidden = false;
  if (store.demo) $('#signout').textContent = 'Leave sample';
  render();
  // On a phone the months are stacked, so start at the current one.
  if (innerWidth < 700 && tab === 'calendar' && new Date().getMonth() > 0) $('.month.current')?.scrollIntoView();
}

$('#signin-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const button = $('button', form);
  button.disabled = true;
  button.textContent = 'Signing in…';
  try {
    store = await GitHubStore.signIn(form.elements.name.value.trim(), form.elements.token.value.trim());
    data = store.data;
    form.reset();
    showApp();
  } catch (error) { store = null; showSignIn(error.message); } finally { button.disabled = false; button.textContent = 'Sign in'; }
});

$('#signout').addEventListener('click', () => {
  store.signOut();
  location.href = location.pathname;
});
$('#add').addEventListener('click', () => (tab === 'lists' ? openItem(null) : openEvent(null)));
$('#year-prev').addEventListener('click', () => { year--; renderCalendar(); });
$('#year-next').addEventListener('click', () => { year++; renderCalendar(); });
$('#legend').append(...Object.entries(KINDS).map(([kind, name]) => el('span', {}, el('i', { class: `dot ${kind}` }), name)));
function showTab(name) {
  tab = name;
  if (store) { render(); scrollTo(0, 0); }
}
for (const a of $$('[data-tab]')) {
  a.addEventListener('click', (e) => {
    e.preventDefault();
    showTab(a.dataset.tab);
    // Remember the tab in the address, so reloading or bookmarking keeps it.
    try { history.replaceState(null, '', `#${tab}`); } catch { /* not possible in embedded previews */ }
  });
}
addEventListener('hashchange', () => showTab(location.hash === '#lists' ? 'lists' : 'calendar'));
document.addEventListener('visibilitychange', refresh);
setInterval(refresh, 60_000);

if (new URLSearchParams(location.search).has('demo')) {
  store = new DemoStore();
  data = store.data;
  showApp();
} else {
  const session = GitHubStore.savedSession();
  if (session?.token) {
    store = new GitHubStore(session);
    const cached = store.cached();
    if (cached) data = cached;
    showApp();
    refresh();
  } else showSignIn();
}
