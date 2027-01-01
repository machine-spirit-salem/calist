// Date helpers. Dates are plain 'YYYY-MM-DD' texts, so time zones can't shift them.

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];

const pad = (n) => String(n).padStart(2, '0');
export const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
export const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
/** 0 = Monday … 6 = Sunday */
export const weekday = (y, m, d) => (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
export const today = () => { const t = new Date(); return iso(t.getFullYear(), t.getMonth() + 1, t.getDate()); };

/** Same day in another year; 29 February becomes 28 in shorter years. */
function moveToYear(date, year) {
  const [, m, d] = date.split('-').map(Number);
  return iso(year, m, Math.min(d, daysIn(year, m)));
}

/** Everything that touches the given year, sorted by date. */
export function occurrences(data, year) {
  const first = iso(year, 1, 1), last = iso(year, 12, 31);
  const found = [];
  const add = (source, type, kind, start, end, label) => {
    if (start <= last && end >= first) found.push({ source, type, kind, start, end, label });
  };
  for (const ev of data.events) {
    const end = ev.end || ev.start;
    if (!ev.yearly) { add(ev, 'event', ev.kind, ev.start, end, ev.title); continue; }
    const span = Number(end.slice(0, 4)) - Number(ev.start.slice(0, 4));
    for (const y of span ? [year - 1, year] : [year]) {
      if (ev.birthYear && y < ev.birthYear) continue;
      const age = ev.birthYear ? y - ev.birthYear : 0;
      add(ev, 'event', ev.kind, moveToYear(ev.start, y), moveToYear(end, y + span), age ? `${ev.title} (${age})` : ev.title);
    }
  }
  for (const item of data.items) {
    if (item.list === 'attend' && item.date) add(item, 'item', 'attend', item.date, item.date, item.title);
  }
  return found.sort((a, b) => a.start.localeCompare(b.start) || a.label.localeCompare(b.label));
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
