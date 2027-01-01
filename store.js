// Loads and saves the calendar and lists.
// Everything lives in one file, data.json, in a PRIVATE GitHub repository.
// This (public) repository only holds the app itself, never any of your data.

export const DATA_REPO = 'machine-spirit-salem/calist-data';
const API = `https://api.github.com/repos/${DATA_REPO}`;
const FILE = `${API}/contents/data.json`;

const SESSION_KEY = 'calist.session';
const CACHE_KEY = 'calist.cache';

const emptyData = () => ({ version: 1, events: [], items: [] });

export class StoreError extends Error {
  constructor(message, { signedOut = false } = {}) {
    super(message);
    this.signedOut = signedOut;
  }
}

/* ---------- small storage helpers (storage can be blocked) ---------- */
const read = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ } };
const drop = (key) => { try { localStorage.removeItem(key); } catch { /* ignore */ } };

/* ---------- text <-> base64, safe for Cyrillic ---------- */
function encode(text) {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}
function decode(base64) {
  const binary = atob(base64.replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

export class GitHubStore {
  constructor(session) {
    this.session = session;
    this.sha = null;
    this.data = null;
    this.queue = Promise.resolve();
  }

  static savedSession() { return read(SESSION_KEY); }

  /** Checks the key, creates data.json the first time, and remembers the sign-in. */
  static async signIn(name, token) {
    const store = new GitHubStore({ name, token });
    const repo = await store.request(API);
    if (repo.status === 404) {
      throw new StoreError('This key works, but it can’t open the private calist-data repository. Check that the repository exists and that the key includes it.');
    }
    await store.expectOk(repo);
    if (!(await repo.json()).private) {
      throw new StoreError('The calist-data repository is public, so anyone could read your data. Make it private on GitHub, then sign in again.');
    }
    await store.load();
    if (!store.sha) await store.change(() => {}, 'Start Calist');
    write(SESSION_KEY, store.session);
    return store;
  }

  signOut() { drop(SESSION_KEY); drop(CACHE_KEY); }

  get name() { return this.session.name; }

  /** Last copy seen on this device, so the page opens instantly. */
  cached() { return read(CACHE_KEY); }

  async request(url, options = {}) {
    try {
      return await fetch(url, {
        cache: 'no-store',
        ...options,
        headers: {
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          Authorization: `Bearer ${this.session.token}`,
        },
      });
    } catch {
      throw new StoreError('No connection to GitHub. Check the internet and try again.');
    }
  }

  async expectOk(response) {
    if (response.ok) return;
    if (response.status === 401) {
      throw new StoreError('GitHub doesn’t accept this access key. It may be mistyped, expired or deleted.', { signedOut: true });
    }
    if (response.status === 403 || response.status === 429) {
      const limited = response.headers.get('x-ratelimit-remaining') === '0' || response.status === 429;
      throw new StoreError(limited
        ? 'GitHub is asking us to slow down. Try again in a few minutes.'
        : 'This access key can’t save. It needs “Contents: Read and write”.');
    }
    throw new StoreError(`GitHub answered with an error (${response.status}). Try again in a moment.`);
  }

  async fetchLatest() {
    const response = await this.request(FILE);
    if (response.status === 404) {
      // Either nothing was ever saved, or the key lost access. Never mistake the second for the first.
      if (this.sha || this.cached()) throw new StoreError('Can’t open the private calist-data repository with this key any more.');
      this.data = emptyData();
      return;
    }
    await this.expectOk(response);
    const file = await response.json();
    if (file.encoding !== 'base64') throw new StoreError('The data file is too large to open.');
    let data;
    try { data = JSON.parse(decode(file.content)); } catch { /* handled below */ }
    if (!data || !Array.isArray(data.events) || !Array.isArray(data.items)) {
      throw new StoreError('The data file looks damaged. Nothing was changed; an earlier version can be restored on GitHub.');
    }
    this.data = data;
    this.sha = file.sha;
    write(CACHE_KEY, data);
  }

  enqueue(job) {
    const result = this.queue.then(job);
    this.queue = result.catch(() => {});
    return result;
  }

  load() {
    return this.enqueue(async () => { await this.fetchLatest(); return this.data; });
  }

  /**
   * Applies a change and saves it. If the other person saved in the meantime,
   * GitHub refuses (409); we then fetch their version and apply the change on top of it.
   */
  change(apply, message) {
    return this.enqueue(async () => {
      if (!this.data) await this.fetchLatest();
      for (let attempt = 0; attempt < 5; attempt++) {
        const next = structuredClone(this.data);
        apply(next);
        const response = await this.request(FILE, {
          method: 'PUT',
          body: JSON.stringify({
            message: `${message} (${this.name})`,
            content: encode(JSON.stringify(next, null, 2) + '\n'),
            ...(this.sha && { sha: this.sha }),
          }),
        });
        if (response.status === 409 || response.status === 422) {
          await new Promise((done) => setTimeout(done, 300 * attempt));
          await this.fetchLatest();
          continue;
        }
        if (response.status === 404) throw new StoreError('This access key can’t save. It needs “Contents: Read and write” for calist-data.');
        await this.expectOk(response);
        this.sha = (await response.json()).content.sha;
        this.data = next;
        write(CACHE_KEY, next);
        return next;
      }
      throw new StoreError('Couldn’t save because the list kept changing. Try again.');
    });
  }
}

/** Sample data for looking around. Nothing is saved. */
export class DemoStore {
  constructor() {
    const y = new Date().getFullYear();
    this.name = 'You';
    this.demo = true;
    let n = 0;
    const id = () => `demo-${n++}`;
    const event = (title, start, end = '', yearly = false, more = {}) =>
      ({ id: id(), title, start: `${y}-${start}`, end: end && `${y}-${end}`, yearly, ...more });
    const item = (list, title, more = {}) => ({ id: id(), list, title, done: false, by: 'You', ...more });
    this.data = {
      version: 1,
      events: [
        event('Ski weekend, Bansko', '01-22', '01-24'),
        event('Мария’s birthday', '02-11', '', true),
        event('Dentist', '03-09', '', false, { startTime: '10:30', endTime: '11:15', person: 'kyle' }),
        event('Yoga', '01-05', '', false, { startTime: '18:30', endTime: '19:30', repeat: 'week', days: [1, 3], annual: false, person: 'ralitza' }),
        event('Dinner with friends', '01-08', '', false, { startTime: '20:00', endTime: '22:30', annual: false, person: 'kyle' }),
        event('Gym', '01-04', '', false, { startTime: '07:30', endTime: '08:30', repeat: 'week', days: [0, 1, 4], annual: false, person: 'kyle' }),
        event('Pay rent', '01-15', '', false, { repeat: 'month' }),
        event('Dad’s birthday', '04-27', '', true),
        event('Lisbon', '05-14', '05-20'),
        event('Our anniversary', '06-18', '', true),
        event('Ivan’s birthday', '07-09', '', true),
        event('Greece by car', '07-27', '08-06'),
        event('Wedding, Elena and Petar', '09-12'),
        event('Car insurance', '10-05', '', true),
        event('Grandma’s birthday', '11-03', '', true),
        event('New Year in Vienna', '12-29', '12-31'),
      ],
      items: [
        item('unsorted', 'Small restaurant near the park', { link: 'https://example.com/restaurant' }),
        item('unsorted', 'Gift idea: pottery class'),
        item('todo', 'Renew passport', { notes: 'Needs a new photo' }),
        item('todo', 'Fix the balcony door'),
        item('buy', 'Desk lamp', { link: 'https://example.com/desk-lamp', price: '89 €' }),
        item('buy', 'Walking shoes', { link: 'https://example.com/shoes', notes: 'Size 43, wait for the spring sale' }),
        item('buy', 'Coffee grinder', { done: true }),
        item('attend', 'Jazz festival', { link: 'https://example.com/jazz', date: `${y}-08-14` }),
        item('attend', 'Photography exhibition', { date: `${y}-03-20`, notes: 'Free on Sundays' }),
        item('watch', 'Stalker', { link: 'https://example.com/film' }),
        item('watch', 'Paris, Texas'),
        item('watch', 'Козият рог'),
      ],
    };
  }
  cached() { return this.data; }
  async load() { return this.data; }
  async change(apply) { const next = structuredClone(this.data); apply(next); this.data = next; return next; }
  signOut() {}
}
