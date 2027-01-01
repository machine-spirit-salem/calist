// Date helpers. Dates are plain 'YYYY-MM-DD' texts, so time zones can't shift them.

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];

const pad = (n) => String(n).padStart(2, '0');
export const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
export const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export function addDays(date, days) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
/** 0 = Monday … 6 = Sunday */
export const weekdayOf = (date) => (new Date(`${date}T00:00Z`).getUTCDay() + 6) % 7;
/** The full weeks (Monday to Sunday) that cover a month, each a list of seven dates. */
export function weeksOf(year, month) {
  const first = iso(year, month, 1), last = iso(year, month, daysIn(year, month));
  const weeks = [];
  for (let day = addDays(first, -weekdayOf(first)); day <= last; day = addDays(day, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(day, i)));
  }
  return weeks;
}
export const today = () => { const t = new Date(); return iso(t.getFullYear(), t.getMonth() + 1, t.getDate()); };

/** Same day in another year; 29 February becomes 28 in shorter years. */
function moveToYear(date, year) {
  const [, m, d] = date.split('-').map(Number);
  return iso(year, m, Math.min(d, daysIn(year, m)));
}

/** How an event repeats: '', 'day', 'week', 'month' or 'year'. Older events only had "yearly". */
export const repeatOf = (ev) => ev.repeat ?? (ev.yearly ? 'year' : '');

/** The days a weekly event falls on; 0 = Monday. */
export const weekDaysOf = (ev) => (ev.days?.length ? ev.days : [weekdayOf(ev.start)]);

/** "Every Tue", "Every Mon, Wed, Fri", "Mon–Fri" or "Every day". */
export function weekDaysText(days) {
  if (days.length === 7) return 'Every day';
  const short = (d) => WEEKDAYS[d].slice(0, 3);
  const sorted = [...days].sort();
  const inARow = sorted.length > 2 && sorted.at(-1) - sorted[0] === sorted.length - 1;
  return inARow ? `${short(sorted[0])}–${short(sorted.at(-1))}` : `Every ${sorted.map(short).join(', ')}`;
}

/** "18:00–19:30", "18:00", or '' for an event without hours. */
export const hoursOf = (ev) => (ev.startTime ? ev.startTime + (ev.endTime ? `–${ev.endTime}` : '') : '');

/** How long an event lasts, such as "1h" or "1.5h". An end before the start is on the next day. */
export function lengthOf(ev) {
  if (!ev.startTime || !ev.endTime) return '';
  const minutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const length = (minutes(ev.endTime) - minutes(ev.startTime) + 1440) % 1440 || 1440;
  return `${Math.round(length / 60 * 100) / 100}h`;
}

export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

/** Every start date of an event that could matter for the given year. */
function* startsOf(ev, year, length) {
  const repeat = repeatOf(ev);
  const last = iso(year, 12, 31);
  if (!repeat) { yield ev.start; return; }
  if (repeat === 'year') {
    for (let y = year - 1; y <= year; y++) yield moveToYear(ev.start, y);
    return;
  }
  const from = addDays(iso(year, 1, 1), -length);
  if (repeat === 'month') {
    const day = Number(ev.start.slice(8));
    for (let i = -1; i < 12; i++) {
      const y = i < 0 ? year - 1 : year, m = i < 0 ? 12 : i + 1;
      const date = iso(y, m, Math.min(day, daysIn(y, m))); // the 31st becomes the last day of shorter months
      if (date >= ev.start) yield date;
    }
    return;
  }
  const days = repeat === 'week' ? weekDaysOf(ev) : [0, 1, 2, 3, 4, 5, 6];
  for (let date = ev.start > from ? ev.start : from; date <= last; date = addDays(date, 1)) {
    if (days.includes(weekdayOf(date))) yield date;
  }
}

/** Everything that touches the given year, sorted by date and hour. */
export function occurrences(data, year) {
  const first = iso(year, 1, 1), last = iso(year, 12, 31);
  const found = [];
  for (const ev of data.events) {
    const length = ev.end ? daysBetween(ev.start, ev.end) : 0;
    for (const start of startsOf(ev, year, length)) {
      if (ev.until && repeatOf(ev) && start > ev.until) continue;
      const end = length ? addDays(start, length) : start;
      if (start <= last && end >= first) found.push({ source: ev, type: 'event', start, end });
    }
  }
  for (const item of data.items) {
    if (item.list === 'attend' && item.date >= first && item.date <= last) {
      found.push({ source: item, type: 'item', start: item.date, end: item.date });
    }
  }
  return found.sort((a, b) => a.start.localeCompare(b.start)
    || (a.source.startTime || '').localeCompare(b.source.startTime || '')
    || a.source.title.localeCompare(b.source.title));
}

/** Short text such as "14", "3–10", "27 Jul – 6 Aug". */
export function spanText(start, end) {
  const [, m1, d1] = start.split('-').map(Number);
  const [, m2, d2] = end.split('-').map(Number);
  if (start === end) return `${d1}`;
  if (start.slice(0, 7) === end.slice(0, 7)) return `${d1}–${d2}`;
  return `${d1} ${MONTHS[m1 - 1].slice(0, 3)} – ${d2} ${MONTHS[m2 - 1].slice(0, 3)}`;
}

export function longDate(date) {
  const [y, m, d] = date.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}
