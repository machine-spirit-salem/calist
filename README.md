# Calist

A private year calendar and shared lists for two people.

- **Two people, two calendars each:** Kyle Annual, Ra Annual, Kyle Weekly, Ra Weekly. An event belongs to the calendar it is added in. With "Involve", it also shows in the other person's calendar, in yellow.
- **Annual:** 12 month boxes on one page. These events also show in that person's weekly calendar.
- **Weekly:** one month at a time, one row per week. Events added here stay out of the annual calendar unless you choose otherwise when editing them.
- **Lists:** Unsorted, To do, To get, To attend, To watch. New items go to Unsorted unless a list is chosen. Dated "To attend" items also show in the calendar.

## How it works

| | Repository | Who can see it |
|---|---|---|
| The app (this one) | `calist` | Public. Contains no personal data. |
| Your events and lists | `calist-data` | **Private.** One file, `data.json`. |

The site runs on GitHub Pages. Each device signs in once with a GitHub access key that can open only `calist-data`. Without a key, a visitor sees only the sign-in page.

Every save is a commit in `calist-data`, so its history is also the backup: any earlier version of `data.json` can be restored there.

## Setup

1. Create a **private** repository named `calist-data`.
2. In `calist`: Settings → Pages → Deploy from a branch → `main`, `/ (root)`.
3. Create a fine-grained access key per person: only `calist-data`, **Contents: Read and write**.
4. Open the site, paste the key and choose who you are. Logging in has no password; the key is what keeps the data private.

To cut off a lost device, delete its key in GitHub → Settings → Developer settings.

Never put a key or any personal data in this repository.

## Files

- `index.html`, `style.css`: the page and its look
- `app.js`: calendar, lists and the add/edit windows
- `dates.js`: date calculations
- `theme.js`: light and dark theme
- `titles.js`: looks up the titles of YouTube, Vimeo and SoundCloud links
- `picker.js`: the date picker, with weeks starting on Monday
- `files.js`: attachments on list items (kept in the `files` folder of `calist-data`, up to 20 MB each)
- `update.js`, `version.json`: make open copies update themselves
- `release.sh`: run it after each change; it raises the version number everywhere
- `store.js`: sign-in, loading and saving (the data repository's name is at the top)

There is no build step. Add `?demo` to the address to look around with sample data.

Font: Onest (SIL Open Font License, see `fonts/LICENSE`).
