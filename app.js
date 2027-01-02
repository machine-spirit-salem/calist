import { GitHubStore, DemoStore } from './store.js?v=21';
import { Attachments, fileButton, setUpViewer } from './files.js?v=21';
import { setUpPicker, showDates } from './picker.js?v=21';
import { titleOf } from './titles.js?v=21';
import { updateIfNeeded } from './update.js?v=21';
import { MONTHS, WEEKDAYS, iso, daysIn, weeksOf, weekdayOf, weekDaysOf, weekDaysText, today, occurrences, repeatOf, hoursOf, lengthOf, daysBetween, spanText, longDate } from './dates.js?v=21';

const LISTS = {
  unsorted: { name: 'Unsorted', empty: 'Nothing to sort.', done: 'Done' },
  todo: { name: 'To do', empty: 'Nothing to do yet.', done: 'Done' },
  buy: { name: 'To get', empty: 'Nothing to get yet.', done: 'Got' },
  attend: { name: 'To attend', empty: 'No plans yet.', done: 'Attended' },
  watch: { name: 'To watch', empty: 'Nothing to watch yet.', done: 'Watched' },
};

// The two people. Their names also stand in index.html, their colours in style.css.
const PEOPLE = { kyle: 'Kyle', ralitza: 'Ralitza' };
const otherThan = (person) => (person === 'kyle' ? 'ralitza' : 'kyle');

// An event belongs to one person ("person"). With "involve" it also shows in the other person's calendar.
// Older events could be for 'both' or for nobody; they show in both calendars until someone edits them.
const isOwned = (source) => Boolean(PEOPLE[source.person]);
const belongsTo = (o, person) => o.type === 'item' || !isOwned(o.source) || o.source.person === person || Boolean(o.source.involve);
/** The colour: the person's own, yellow when the other person involved them, or plain. */
function lookFor({ source }, person) {
  if (source.person === person) return person;
  return source.person === 'both' || isOwned(source) ? 'shared' : 'nobody';
}

const TABS = {
  'kyle-annual': { view: 'annual', who: 'kyle' },
  'ra-annual': { view: 'annual', who: 'ralitza' },
  'kyle-weekly': { view: 'weekly', who: 'kyle' },
  'ra-weekly': { view: 'weekly', who: 'ralitza' },
  lists: { view: 'lists', who: '' },
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

let store = null;
let data = { events: [], items: [] };
let year = new Date().getFullYear();
let month = new Date().getMonth() + 1; // the month shown in the weekly calendar
let drawnOn = ''; // the day the page was last drawn, to move the "today" mark after midnight
let activeList = 'unsorted';
/** The tab named in the address, or else the annual calendar of whoever is logged in. */
function tabFromAddress() {
  const name = location.hash.slice(1);
  if (TABS[name]) return name;
  return `${store?.person === 'ralitza' ? 'ra' : 'kyle'}-${name === 'weekly' ? 'weekly' : 'annual'}`;
}
let tab = 'kyle-annual';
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

setUpPicker($('#date-dialog'));
const openFile = setUpViewer($('#file-dialog'), () => store);
const attachments = (box) => new Attachments(box, { open: openFile, getStore: () => store });

/* ---------- calendars ---------- */
// The weekly calendar shows every event. The annual one leaves out events added in the weekly one (annual: false).
const plusButton = (label, start, annual) => el('button', {
  type: 'button', class: 'plus', title: 'Add event', 'aria-label': label, onclick: () => openEvent(null, { start, annual }),
}, '+');

/** In a day, the hours come first. In a month, the date comes first and the hours last. */
const eventList = (found, now, inMonth) => el('ul', { class: 'events' }, ...found.map((o) => {
  const hours = hoursOf(o.source);
  const length = lengthOf(o.source);
  const { who } = TABS[tab];
  const look = [o.end < now && 'past', lookFor(o, who)].filter(Boolean).join(' ');
  const people = o.type === 'item' ? 'From the list “To attend”' : o.source.person === who
    ? (o.source.involve ? `${PEOPLE[otherThan(who)]} is involved` : undefined)
    : isOwned(o.source) ? `Added by ${PEOPLE[o.source.person]}` : 'In both calendars';
  return el('li', { class: look }, el('button', {
    type: 'button',
    title: people,
    onclick: () => (o.type === 'item' ? openItem(o.source) : openEvent(o.source)),
  },
  inMonth && el('b', { class: o.when && 'when' }, o.when || spanText(o.start, o.end)),
  el('span', {}, !inMonth && hours && el('time', {}, hours, length && el('small', {}, ` (${length})`)), o.source.title, inMonth && hours && el('time', {}, hours))));
}));

/** In a month box, something that repeats daily or weekly gets one line instead of one per day. */
function foldRepeats(found) {
  const single = [], folded = new Map();
  for (const o of found) {
    const repeat = o.type === 'event' ? repeatOf(o.source) : '';
    if (repeat !== 'day' && repeat !== 'week') single.push(o);
    else if (folded.has(o.source.id)) folded.get(o.source.id).end = o.end;
    else folded.set(o.source.id, { ...o, when: repeat === 'day' ? 'Every day' : weekDaysText(weekDaysOf(o.source)) });
  }
  return [...single, ...folded.values()];
}

function renderAnnual() {
  const { who } = TABS[tab];
  const all = occurrences(data, year).filter((o) => o.source.annual !== false && belongsTo(o, who));
  const now = today();
  $('#months').replaceChildren(...MONTHS.map((name, index) => {
    const from = iso(year, index + 1, 1), to = iso(year, index + 1, daysIn(year, index + 1));
    const mine = all.filter((o) => o.start <= to && o.end >= from);
    const current = now >= from && now <= to;
    return el('article', { class: `month${current ? ' current' : ''}` },
      el('header', {},
        el('h2', {}, name),
        plusButton(`Add event in ${name}`, current ? now : from, true)),
      eventList(foldRepeats(mine), now, true));
  }));
}

function renderWeekly() {
  const { who } = TABS[tab];
  const now = today();
  const shown = iso(year, month, 1).slice(0, 7);
  const byYear = {};
  const on = (date) => {
    const y = Number(date.slice(0, 4));
    byYear[y] ||= occurrences(data, y).filter((o) => belongsTo(o, who));
    return byYear[y].filter((o) => o.start <= date && o.end >= date);
  };
  $('#weeks').replaceChildren(...weeksOf(year, month).map((days) => el('div', { class: 'week' },
    ...days.map((date, i) => {
      const found = on(date);
      const other = !date.startsWith(shown);
      const day = el('article', {
        class: ['day', i > 4 && 'weekend', other && 'other', date === now && 'current', !found.length && 'free'].filter(Boolean).join(' '),
        'aria-label': `${WEEKDAYS[i]} ${longDate(date)}`,
      },
      el('header', {},
        el('h2', {}, el('small', {}, WEEKDAYS[i].slice(0, 3)), String(Number(date.slice(8))),
          other && el('small', { class: 'of' }, MONTHS[Number(date.slice(5, 7)) - 1].slice(0, 3))),
        plusButton(`Add event on ${longDate(date)}`, date, false)),
      found.length > 0 && eventList(found, now, false));
      return day;
    }))));
}

/** The year, or the month and year, between the two arrows. */
function renderPeriod() {
  const { view } = TABS[tab];
  const weekly = view === 'weekly';
  $('#period').hidden = view === 'lists';
  $('#period').classList.toggle('by-month', weekly);
  $('#period-label').textContent = weekly ? `${MONTHS[month - 1]} ${year}` : year;
  $('#earlier').setAttribute('aria-label', weekly ? 'Previous month' : 'Previous year');
  $('#later').setAttribute('aria-label', weekly ? 'Next month' : 'Next year');
}
function move(step) {
  if (TABS[tab].view === 'weekly') {
    month += step;
    if (month < 1) { month = 12; year--; } else if (month > 12) { month = 1; year++; }
  } else year += step;
  render();
}

/* ---------- lists ---------- */
function renderLists() {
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
      waiting.length ? el('ul', { class: 'items' }, ...waiting.map(itemRow)) : el('p', { class: 'empty' }, info.empty),
      finished.length > 0 && el('details', {
        open: openDone.has(key),
        ontoggle: (e) => (e.currentTarget.open ? openDone.add(key) : openDone.delete(key)),
      }, el('summary', {}, `${info.done} (${finished.length})`), el('ul', { class: 'items' }, ...finished.map(itemRow))));
  }));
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
      item.notes && el('p', {}, item.notes),
      item.files?.length > 0 && el('div', { class: 'item-files' }, ...item.files.map((f) => fileButton(f, openFile)))),
    el('button', { type: 'button', class: 'quiet', 'aria-label': `Edit ${item.title}`, onclick: () => openItem(item) }, 'Edit'));
}

function render() {
  const { view } = TABS[tab];
  for (const name of ['annual', 'weekly', 'lists']) $(`#view-${name}`).hidden = name !== view;
  drawnOn = today();
  renderPeriod();
  for (const a of $$('[data-tab]')) {
    if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  if (view === 'annual') renderAnnual();
  if (view === 'weekly') renderWeekly();
  renderLists();
}

/* ---------- saving ---------- */
let saving = 0;
async function save(apply, message) {
  saving++;
  status('Saving…', { keep: true });
  try {
    data = await store.change(apply, message);
    render();
    status(store.demo ? 'Sample data, not saved' : 'Saved');
  } catch (error) {
    status('Not saved', { error: true });
    throw error;
  } finally { saving--; }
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

const quickFiles = attachments($('#quick'));
$('#quick').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const { text: input, list: choice } = form.elements;
  const button = $('[type=submit]', form);
  const text = input.value.trim();
  const list = choice.value;
  if (button.disabled) return;
  if (!text && !quickFiles.pending) { input.focus(); return; }
  const link = cleanLink(text);
  // With files only, the first file gives the name: "ticket.pdf" → "ticket".
  const title = link ? nameFromLink(link) : (text || quickFiles.added[0].file.name.replace(/\.[^.]+$/, '')).slice(0, 200);
  const item = { id: crypto.randomUUID(), list, title, link, done: false, by: store.name };
  const withFiles = quickFiles.pending > 0;
  // Without files, clear the bar at once so the next item can be typed while this one is saved.
  const clear = () => { input.value = ''; choice.value = 'unsorted'; quickFiles.reset(); };
  if (withFiles) { for (const c of form.elements) c.disabled = true; } else { clear(); input.focus(); }
  try {
    if (withFiles) item.files = await quickFiles.upload((t) => status(t, { keep: true }));
    if (link) { status('Getting the title…', { keep: true }); item.title = await titleOf(link) || title; }
    activeList = list; // on a phone, show the list it went to
    await save((d) => { if (!d.items.some((i) => i.id === item.id)) d.items.unshift(item); }, `Add: ${item.title}`);
    if (withFiles) clear();
  } catch (error) {
    if (!withFiles && !input.value) { input.value = text; choice.value = list; }
    status(error.message, { error: true });
  } finally { for (const c of form.elements) c.disabled = false; }
});

/* ---------- add / edit windows ---------- */
function setUpDialog(dialog, { switchName, collect, collection, noun }) {
  const form = $('form', dialog);
  const errorLine = $('.error:not(.file-problem)', form);
  const deleteButton = $('[data-delete]', form);
  const submit = $('[type=submit]', form);
  const files = $('.attach', form) && attachments($('.attach', form)); // only list items have files
  let current = null;

  const showError = (text) => { errorLine.textContent = text; errorLine.hidden = !text; };
  const fit = () => {
    const chosen = form.elements[switchName]?.value;
    for (const part of $$('[data-for]', form)) part.hidden = !part.dataset.for.split(' ').includes(chosen);
  };
  const busy = (on) => { for (const b of $$('button, input[type=file]', form)) b.disabled = on; submit.textContent = on ? 'Saving…' : 'Save'; };
  const run = async (prepare, message, unused) => {
    busy(true); showError('');
    try {
      await save(await prepare(), message);
      if (unused.length) store.removeFiles(unused);
      files?.reset();
      dialog.close();
    } catch (error) { showError(error.message); } finally { busy(false); }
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
    const message = `${current ? 'Edit' : 'Add'}: ${record.title}`;
    if (!files) { run(async () => (d) => put(d[collection], record), message, []); return; }
    run(async () => {
      if (record.link && !values.title.trim()) record.title = await titleOf(record.link) || record.title;
      const added = await files.upload((text) => { submit.textContent = text; });
      submit.textContent = 'Saving…';
      const gone = files.removed.map((f) => f.id);
      return (d) => {
        // Start from the files saved now, in case the other person attached something in the meantime.
        const now = d[collection].find((r) => r.id === record.id)?.files || [];
        const fresh = added.filter((f) => !now.some((n) => n.id === f.id));
        put(d[collection], { ...record, files: [...now.filter((f) => !gone.includes(f.id)), ...fresh] });
      };
    }, message, files.removed);
  });
  deleteButton.addEventListener('click', () => {
    if (!deleteButton.dataset.sure) { deleteButton.dataset.sure = '1'; deleteButton.textContent = `${current.repeat ? 'Delete all repeats' : 'Really delete'}${current.involve ? ', for both' : ''}?`; return; }
    const { id, title, files: unused = [] } = current;
    run(async () => (d) => { d[collection] = d[collection].filter((r) => r.id !== id); }, `Delete: ${title}`, unused);
  });

  // Files that were uploaded but never saved with anything are removed again.
  if (files) dialog.addEventListener('close', () => {
    const stray = files.added.filter((a) => a.saved).map((a) => a.saved);
    if (stray.length) store?.removeFiles(stray);
    files.reset();
  });

  return (record, defaults) => {
    current = record;
    form.reset();
    files?.reset(record?.files);
    showError('');
    const values = { ...defaults, ...record };
    delete values.files;
    for (const [key, value] of Object.entries(values)) {
      const field = form.elements[key];
      if (!field) continue;
      if (field.type === 'checkbox') field.checked = Boolean(value); else field.value = value ?? '';
    }
    showDates(form);
    $('h2', form).textContent = `${record ? 'Edit' : 'New'} ${noun}`;
    deleteButton.hidden = !record;
    deleteButton.textContent = 'Delete';
    delete deleteButton.dataset.sure;
    const more = $('details', form);
    if (more) more.open = Boolean(record?.end);
    fit();
    dialog.showModal();
    form.elements.title.focus();
  };
}

const dayBoxes = $$('#event-dialog [name=days]');
const showEvent = setUpDialog($('#event-dialog'), {
  switchName: 'repeat', collection: 'events', noun: 'event',
  collect(v, form) {
    const title = v.title.trim();
    if (!title) return 'Give it a title.';
    if (!v.start) return 'Choose a date.';
    const { startTime, endTime, repeat } = v;
    for (const name of ['startTime', 'endTime']) if (form.elements[name].validity.badInput) return 'Finish typing the hour, or clear it.';
    if (endTime && !startTime) return 'Choose a start hour too.';
    // An end before the start means the next day. The event still shows only on the day it starts.
    const end = v.end === v.start ? '' : v.end;
    const length = end ? daysBetween(v.start, end) : 0;
    if (length < 0) return 'The last day is before the date.';
    if (end && startTime) return 'Hours are for one-day events. Clear the hours or the last day.';
    if (end && repeat && length >= { day: 1, week: 7, month: 28, year: 300 }[repeat]) return 'It’s too long to repeat that often.';
    const days = repeat === 'week' ? dayBoxes.filter((b) => b.checked).map((b) => Number(b.value)) : [];
    if (repeat === 'week' && !days.length) return 'Choose at least one day of the week.';
    if (end && days.length > 1) return 'For something longer than one day, choose only one day of the week.';
    const until = repeat ? v.until : '';
    if (until && until < v.start) return '“Repeat until” is before the date.';
    return { title, start: v.start, end, startTime, endTime, repeat, days, until, person: eventOwner, involve: form.elements.involve.checked, annual: form.elements.annual.checked, yearly: repeat === 'year' };
  },
});
let eventOwner = 'kyle';
const openEvent = (event, defaults) => {
  // A new event belongs to the calendar it is added in, whoever is logged in.
  eventOwner = event && isOwned(event) ? event.person : TABS[tab].who;
  endTouched = Boolean(event?.startTime);
  showEvent(event && { ...event, repeat: repeatOf(event), annual: event.annual !== false, involve: isOwned(event) ? event.involve : true }, defaults);
  $('#event-dialog h2').textContent = `${event ? 'Edit' : 'New'} event for ${PEOPLE[eventOwner]}`;
  $('#involve-who').textContent = `Involve ${PEOPLE[otherThan(eventOwner)]}`;
  $('#annual-choice').hidden = !event; // a new event goes by the calendar it was added in
  daysTouched = repeatOf(event || {}) === 'week';
  tickDays(weekDaysOf(event || defaults));
};

// Choosing a start hour suggests an end one hour later, until you set the end yourself.
let endTouched = false;
// The weekday of the date is ticked, and follows the date, until you choose the days yourself.
let daysTouched = false;
const tickDays = (days) => { for (const b of dayBoxes) b.checked = days.includes(Number(b.value)); };
{
  const { start, startTime, endTime } = $('#event-dialog form').elements;
  for (const b of dayBoxes) b.addEventListener('input', () => { daysTouched = true; });
  start.addEventListener('input', () => { if (!daysTouched && start.value) tickDays([weekdayOf(start.value)]); });
  endTime.addEventListener('input', () => { endTouched = true; });
  startTime.addEventListener('input', () => {
    if (endTouched) return;
    const [h, m] = startTime.value.split(':');
    endTime.value = startTime.value ? `${String((Number(h) + 1) % 24).padStart(2, '0')}:${m}` : '';
  });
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
const openItem = (item) => showItem(item);

/* ---------- start ---------- */
/** True while someone is typing or choosing files, so an update never throws that away. */
const busyNow = () => Boolean($('dialog[open]') || $('#quick [name=text]').value || $('#key input').value || quickFiles.pending || saving);

async function refresh() {
  if (store?.demo || document.hidden) return;
  updateIfNeeded(busyNow);
  if (!store?.person) return;
  try {
    const latest = await store.load();
    if (!store?.person) return; // logged out in the meantime
    if (drawnOn !== today() || JSON.stringify(latest) !== JSON.stringify(data)) { data = latest; render(); }
    if ($('#status').classList.contains('bad')) status('');
  } catch (error) {
    if (error.signedOut) { store?.forget(); store = null; for (const d of $$('dialog[open]')) d.close(); showSignIn(error.message); } else status(error.message, { error: true, keep: true });
  }
}

/** The log-in page. The access key is only asked for when this device doesn't have it yet. */
function showSignIn(message = '') {
  $('#app').hidden = true;
  $('#signin').hidden = false;
  $('#key').hidden = Boolean(store);
  $('#forget').hidden = !store || Boolean(store.demo);
  $('#see-demo').hidden = Boolean(store);
  $('#leave-demo').hidden = !store?.demo;
  const line = $('#signin .error');
  line.textContent = message;
  line.hidden = !message;
}

/** On a phone everything is stacked, so start at the current month or day. */
function goToNow() {
  scrollTo(0, 0);
  if (innerWidth > 820) return;
  const { view } = TABS[tab];
  const now = view === 'annual' ? $('.month.current') : view === 'weekly' ? $('.week:has(.current:not(.other))') : null;
  if (now?.previousElementSibling) now.scrollIntoView();
}

function showApp() {
  $('#signin').hidden = true;
  $('#app').hidden = false;
  $('#signout').textContent = `${store.name} · Log out`;
  tab = tabFromAddress();
  render();
  goToNow();
}

const setAddress = (hash) => { try { history.replaceState(null, '', hash || location.pathname + location.search); } catch { /* not possible in embedded previews */ } };

async function logIn(person) {
  const field = $('#key input');
  const buttons = $$('.people button');
  for (const b of buttons) b.disabled = true;
  try {
    if (!store) {
      if (!field.value.trim()) { showSignIn('Paste your access key first.'); field.focus(); return; }
      $('#signin .error').hidden = true;
      store = await GitHubStore.signIn(field.value.trim());
      field.value = '';
    }
    data = store.data || store.cached() || data;
    store.enter(person, PEOPLE[person]);
    setAddress(''); // open their own calendar, not the tab the last person had open
    showApp();
    refresh();
  } catch (error) { store = null; showSignIn(error.message); } finally { for (const b of buttons) b.disabled = false; }
}
for (const b of $$('.people button')) b.addEventListener('click', () => logIn(b.dataset.person));
$('#signin-form').addEventListener('submit', (e) => { e.preventDefault(); $('.people button').focus(); });
$('#signout').addEventListener('click', () => { store.leave(); showSignIn(); });
$('#forget').addEventListener('click', () => { store.forget(); store = null; data = { events: [], items: [] }; showSignIn(); });
$('#earlier').addEventListener('click', () => move(-1));
$('#later').addEventListener('click', () => move(1));
$('#weekdays').append(...WEEKDAYS.map((name) => el('span', {}, name)));
function showTab(name) {
  tab = name;
  if (store?.person) { render(); goToNow(); }
}
for (const a of $$('[data-tab]')) {
  a.addEventListener('click', (e) => {
    e.preventDefault();
    showTab(a.dataset.tab);
    setAddress(`#${tab}`); // so reloading or bookmarking keeps the tab
  });
}
addEventListener('hashchange', () => showTab(tabFromAddress()));
document.addEventListener('visibilitychange', refresh);
setInterval(refresh, 60_000);

if (new URLSearchParams(location.search).has('demo')) {
  store = new DemoStore();
  data = store.data;
  const person = new URLSearchParams(location.search).get('demo');
  if (PEOPLE[person]) { store.enter(person, PEOPLE[person]); showApp(); } else showSignIn();
} else {
  const session = GitHubStore.savedSession();
  if (session?.token) {
    store = new GitHubStore(session);
    data = store.cached() || data;
  }
  if (PEOPLE[store?.person]) { showApp(); refresh(); } else showSignIn();
}
