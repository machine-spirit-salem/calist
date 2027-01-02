// Keeps every device on the newest version of Calist.
// Phones hold on to old copies, especially when Calist is on the Home Screen.
// After each change to the app, run "sh release.sh": it raises the number everywhere.
export const VERSION = 18;

/** Fetches the newest version, if there is one, and reloads. "busy" says whether someone is in the middle of something. */
export async function updateIfNeeded(busy) {
  try {
    const { version } = await (await fetch('version.json', { cache: 'no-store' })).json();
    if (!(version > VERSION) || busy()) return;
    // Try each version at most once every ten minutes, so a slow website can't cause endless reloading.
    const tried = JSON.parse(sessionStorage.getItem('calist.update') || '{}');
    if (tried.version === version && Date.now() - tried.at < 600_000) return;
    sessionStorage.setItem('calist.update', JSON.stringify({ version, at: Date.now() }));
    await fetch(location.pathname, { cache: 'reload' }); // the page names its parts by version, so they follow
    if (!busy()) location.reload();
  } catch { /* offline or blocked: try again next time */ }
}
