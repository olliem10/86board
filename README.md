# 86 Board

A live out-of-stock board for the store's Made in USA styles: one row per style, one column per UK size.
**X** = out of stock, **/** = last pair, blank = in stock, hatched = not made in that size.

The full brief and rules are in [docs/BRIEF.md](docs/BRIEF.md).

> **Development only.** Made-up data, run on a laptop. Nothing goes on the work iPads and no shared
> database or hosting is used until James, Lauren and New Balance IT approve it.

## Files

| File | What it is |
|---|---|
| `styles.json` | The style list and each style's size range. **Size ranges are placeholders** (`"unconfirmed": true`): replace them from the shelf labels. |
| `public/` | The web page (HTML, CSS, JS). Colours are placeholders in `public/colours.css`. |
| `server.js` | Dev server (Node.js, no packages to install). |
| `.env` | Private settings, including `EDIT_PIN`. Git-ignored: copy `.env.example` to `.env`. |

## Run it

Needs Node.js 20 or newer.

1. **Set the store PIN (once).** Copy `.env.example` to `.env`, then put the 6-digit PIN after `EDIT_PIN=`.
   `.env` is git-ignored, so the PIN never goes into the repo. The server won't start without it.
   Changing the PIN signs every iPad out.
2. Start the server:

   ```bash
   node server.js
   ```

3. Open http://localhost:8686, enter the PIN and your initials.

The shared board and its log are saved in `data/`, and a CSV of each day's log is written to
`exports/` the next day. Both folders are git-ignored. The full log can also be downloaded from
http://localhost:8686/api/log.csv while unlocked. To start again from the made-up demo data, stop
the server and delete `data/`.

To try it from a phone or second computer on your own Wi-Fi, start it with `HOST=0.0.0.0 node server.js`
and open `http://<this laptop's address>:8686`. Not on the work iPads until approved.

## How the sync works

- Every device shows the same board. A change on one appears on the others within a second or two.
- Changes made while the Wi-Fi is down are kept on the device and sent when it reconnects. The
  top bar shows **Live**, **Syncing**, or **Offline: changes will sync**.
- If two devices change the same cell, the change made latest wins. Both changes go in the log.
- The PIN is checked on the server. A correct PIN unlocks that device for 12 hours.
  Five wrong PINs in 5 minutes blocks that device for 5 minutes.

## Using the grid

- **Tap** a cell: toggle between in stock (blank) and out (X).
- **Long-press** a cell: mark last pair (/). Tap again to clear it.
- Hatched cells are sizes the style isn't made in and can't be changed.

## Tools (bottom bar)

- **Undo** puts back the last change made on this device, one at a time. It won't undo a cell that
  someone has changed since, for example from another iPad.
- **Only styles with an X** hides every row without an X, for the replenishment review. Tap again to show all.
- **Delivery**: pick a style that came in, then tap each size that arrived. Its X (or /) clears
  straight away, and tapping it again puts it back. **Done** closes it.

- **History** lists every change with its time, initials and how it was made, plus today's totals
  (X marked, X cleared, times checked). **Download CSV** saves the whole log.

- **Settings** manages the style list without touching code (see below).

The log records how each change was made: tap, long-press, delivery, undo or settings.

## Settings

- **Add a style:** type the code (saved in capitals; duplicates refused) and pick or type its model
  group. It goes at the end of that group with every size on, then opens so you can set its range.
- **Edit a style:** change the model group, tap sizes on or off (off = hatched "not made"), and tick
  **Size range confirmed from shelf label**. The yellow banner goes once every style is confirmed.
  Turning off a size that has an X or / asks first, and removes that mark.
- **Remove a style:** asks "Are you sure?" and lists any X or / it has. Its history stays in the log.
- **Reorder:** the ↑ and ↓ buttons move a style one row up or down the grid.
- Changes save straight into `styles.json` on the server, appear on every iPad straight away, and
  go in History with time and initials. They need a live connection: offline, Settings says so
  and won't save. Same PIN session as the board.

## Last checked

The top bar shows when the board was last checked and by whom. If that was more than
`staleAfterHours` ago (in `styles.json`, currently 4), or it has never been checked, the bar turns
amber with a ⚠ sign.

## Home screen app and offline

- On the iPad in Safari: **Share → Add to Home Screen**. It opens full screen with the 86 icon.
- Once opened online, the page also opens with no Wi-Fi and shows the last board it saw, if that
  iPad was unlocked within the last 12 hours. Changes made offline sync when it reconnects.
- Offline opening needs the page to be served over **HTTPS** (or `localhost` while testing).
  Any real deployment must use HTTPS anyway.
- The icon is a plain "86", not a New Balance logo. `node tools/make-icons.mjs` redraws it.

## Search

- **Shoe** box: part of a code, any case: `992` shows every 992, `992tb` shows one. A model group works too (`990v4`).
- **UK size** box: `9`, `9.5` or `9½`. You can also type both in the shoe box: `992TB 9`.
- One style plus a size gives the answer: **in stock**, **out** (with nearby sizes and other colours that are in), or **not made**.
- Several styles plus a size lists which are out, last pair, in stock or not made. Tap one to see its answer.
- **×** clears the search.
