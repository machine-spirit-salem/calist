// Attachments: picking files, showing them, opening them.
// The files themselves are kept in the private calist-data repository, in the "files" folder.

const MAX_MB = 20;
const IMAGES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif', 'image/heic', 'image/heif'];

const clip = () => document.getElementById('clip').content.firstElementChild.cloneNode(true);
const sizeText = (bytes) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : `${(bytes / 1e6).toFixed(1)} MB`);

/** A small paperclip, shown on events that have attachments. */
export function clipMark(files) {
  if (!files?.length) return null;
  const mark = clip();
  mark.classList.add('has-files');
  mark.setAttribute('role', 'img');
  mark.removeAttribute('aria-hidden');
  mark.setAttribute('aria-label', files.length === 1 ? '1 attachment' : `${files.length} attachments`);
  return mark;
}

/** A button with the file's name that opens it. */
export function fileButton(file, open) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'file';
  const name = document.createElement('span');
  name.textContent = file.name;
  button.append(clip(), name);
  button.title = `${file.name} (${sizeText(file.size)})`;
  button.addEventListener('click', () => open(file));
  return button;
}

/** The "Attach files" part of a window or of the add bar. */
export class Attachments {
  constructor(box, { open, getStore }) {
    this.input = box.querySelector('input[type=file]');
    this.list = box.querySelector('.files');
    this.problem = box.querySelector('.file-problem');
    this.open = open;
    this.getStore = getStore;
    this.reset();
    this.input.addEventListener('change', () => { this.pick([...this.input.files]); this.input.value = ''; });
  }

  reset(kept = []) {
    this.kept = [...kept];
    this.removed = [];
    this.added = []; // { file, saved } – "saved" is filled in once it is uploaded
    this.say('');
    this.draw();
  }

  get pending() { return this.added.length; }
  say(text) { this.problem.textContent = text; this.problem.hidden = !text; }

  pick(files) {
    const tooBig = files.filter((f) => f.size > MAX_MB * 1e6);
    for (const file of files) if (!tooBig.includes(file)) this.added.push({ file });
    this.say(tooBig.length ? `Too large (the limit is ${MAX_MB} MB): ${tooBig.map((f) => f.name).join(', ')}` : '');
    this.draw();
  }

  draw() {
    const row = (shown, remove) => {
      const li = document.createElement('li');
      const cross = document.createElement('button');
      cross.type = 'button';
      cross.className = 'quiet';
      cross.textContent = '×';
      cross.title = 'Remove';
      cross.setAttribute('aria-label', `Remove ${shown.textContent}`);
      cross.addEventListener('click', () => { remove(); this.draw(); });
      li.append(shown, cross);
      return li;
    };
    this.list.replaceChildren(
      ...this.kept.map((f) => row(fileButton(f, this.open), () => {
        this.kept = this.kept.filter((k) => k !== f);
        this.removed.push(f);
      })),
      ...this.added.map((a) => {
        const name = document.createElement('span');
        name.className = 'file';
        name.append(clip(), a.file.name);
        return row(name, () => {
          this.added = this.added.filter((k) => k !== a);
          if (a.saved) this.getStore().removeFiles([a.saved]);
        });
      }),
    );
    this.list.hidden = !this.list.children.length;
  }

  /** Uploads what was picked. After a failure, a new try skips the files that are already uploaded. */
  async upload(progress) {
    const added = [...this.added];
    for (const [i, entry] of added.entries()) {
      if (entry.saved) continue;
      progress(added.length > 1 ? `Uploading ${i + 1} of ${added.length}…` : 'Uploading…');
      entry.saved = await this.getStore().addFile(entry.file);
    }
    return added.map((a) => a.saved);
  }
}

/** Shows a picture, or offers to open or save another kind of file. */
export function setUpViewer(dialog, getStore) {
  const find = (s) => dialog.querySelector(s);
  const [title, image, note, openLink, saveLink, share] = ['h2', 'img', 'p', '[data-open]', '[data-save]', '[data-share]'].map(find);
  let url = '', shown = null;
  const clear = () => {
    shown = null;
    if (url) URL.revokeObjectURL(url);
    url = '';
    image.removeAttribute('src');
    for (const part of [image, openLink, saveLink, share]) part.hidden = true;
  };
  dialog.addEventListener('close', clear);
  find('[data-close]').addEventListener('click', () => dialog.close());
  image.addEventListener('error', () => { image.hidden = true; note.textContent = 'This picture can’t be shown here, but you can save it.'; });
  share.addEventListener('click', () => navigator.share({ files: [shown] }).catch(() => {}));

  return async (file) => {
    clear();
    const ticket = {};
    dialog.ticket = ticket;
    title.textContent = file.name;
    note.textContent = 'Opening…';
    dialog.showModal();
    try {
      // Only pictures and PDFs keep their type. Anything else can be saved, never run as a page.
      const type = IMAGES.includes(file.type) || file.type === 'application/pdf' ? file.type : 'application/octet-stream';
      const bytes = await getStore().readFile(file);
      if (dialog.ticket !== ticket || !dialog.open) return;
      shown = new File([bytes], file.name, { type });
      url = URL.createObjectURL(shown);
      note.textContent = '';
      if (IMAGES.includes(type)) { image.alt = file.name; image.src = url; image.hidden = false; }
      if (type === 'application/pdf') { openLink.href = url; openLink.hidden = false; }
      // On phones the share sheet is the reliable way to save or open a file.
      const canShare = matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [shown] });
      share.hidden = !canShare;
      saveLink.hidden = Boolean(canShare);
      saveLink.href = url;
      saveLink.download = file.name;
      if (type !== 'application/pdf' && !IMAGES.includes(type)) note.textContent = `Ready (${sizeText(file.size)}).`;
    } catch (error) {
      if (dialog.ticket === ticket) note.textContent = error.message;
    }
  };
}
