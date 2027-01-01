// Looks up the real title of a link. Only asks the site the link belongs to, so links aren't sent to anyone else.
const SITES = [
  { hosts: ['youtube.com', 'youtu.be'], ask: 'https://www.youtube.com/oembed?format=json&url=' },
  { hosts: ['vimeo.com'], ask: 'https://vimeo.com/api/oembed.json?url=' },
  { hosts: ['soundcloud.com'], ask: 'https://soundcloud.com/oembed?format=json&url=' },
];

/** Returns the title, or '' if the site doesn't offer it or doesn't answer within a few seconds. */
export async function titleOf(link) {
  const url = new URL(link);
  const host = url.hostname.replace(/^(www|m|music)\./, '');
  const site = SITES.find((s) => s.hosts.includes(host));
  if (!site) return '';
  if (host === 'youtube.com') url.hostname = 'www.youtube.com';
  try {
    const response = await fetch(site.ask + encodeURIComponent(url.href), { signal: AbortSignal.timeout(4000), credentials: 'omit' });
    const { title } = await response.json();
    return typeof title === 'string' ? title.trim().slice(0, 200) : '';
  } catch { return ''; }
}
