// Calist's own date picker. The browser's picker starts the week by the browser's language; this one always on Monday.
import { MONTHS, WEEKDAYS, addDays, longDate, today, weekdayOf, weeksOf } from './dates.js?v=19';

const shortDate = (date) => `${WEEKDAYS[weekdayOf(date)].slice(0, 3)}, ${Number(date.slice(8))} ${MONTHS[Number(date.slice(5, 7)) - 1].slice(0, 3)} ${date.slice(0, 4)}`;

/** Shows the chosen dates on the date buttons of a form. Call it after filling the form in. */
export function showDates(form) {
  for (const button of form.querySelectorAll('[data-pick]')) {
    const { value } = button.previousElementSibling;
    button.textContent = value ? shortDate(value) : 'Not set';
    button.classList.toggle('unset', !value);
    button.setAttribute('aria-label', `${button.dataset.pick}: ${value ? longDate(value) : 'not set'}`);
  }
}

export function setUpPicker(dialog) {
  const find = (s) => dialog.querySelector(s);
  const grid = find('.pick-days');
  let input = null, year = 0, month = 0;

  const go = (months) => {
    const total = year * 12 + month - 1 + months;
    year = Math.floor(total / 12);
    month = total % 12 + 1;
    draw();
  };
  const choose = (date) => {
    input.value = date;
    showDates(input.form);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    dialog.close();
  };
  function draw(focus) {
    find('strong').textContent = `${MONTHS[month - 1]} ${year}`;
    grid.replaceChildren(...weeksOf(year, month).flat().map((date) => {
      const day = document.createElement('button');
      day.type = 'button';
      day.textContent = Number(date.slice(8));
      day.dataset.date = date;
      day.setAttribute('aria-label', `${WEEKDAYS[weekdayOf(date)]} ${longDate(date)}`);
      if (weekdayOf(date) > 4) day.classList.add('weekend');
      if (Number(date.slice(5, 7)) !== month) day.classList.add('other');
      if (date === today()) day.classList.add('today');
      if (date === input.value) { day.classList.add('chosen'); day.setAttribute('aria-pressed', 'true'); }
      day.addEventListener('click', () => choose(date));
      return day;
    }));
    if (focus) grid.querySelector(`[data-date="${focus}"]`)?.focus();
  }

  find('.pick-names').append(...WEEKDAYS.map((name) => {
    const span = document.createElement('span');
    span.textContent = name.slice(0, 2);
    return span;
  }));
  for (const button of dialog.querySelectorAll('[data-go]')) button.addEventListener('click', () => go(Number(button.dataset.go)));
  find('[data-none]').addEventListener('click', () => choose(''));
  find('[data-today]').addEventListener('click', () => choose(today()));
  find('[data-close]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); }); // beside the window
  grid.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    const from = e.target.dataset.date;
    if (!step || !from) return;
    e.preventDefault();
    const to = addDays(from, step);
    [year, month] = to.split('-').map(Number);
    draw(to);
  });

  document.addEventListener('click', (e) => {
    const button = e.target.closest('[data-pick]');
    if (!button) return;
    input = button.previousElementSibling;
    const at = input.value || input.form.elements.start?.value || today();
    [year, month] = at.split('-').map(Number);
    find('h2').textContent = button.dataset.pick;
    find('[data-none]').hidden = !('optional' in button.dataset);
    dialog.showModal();
    draw(at);
  });
}
