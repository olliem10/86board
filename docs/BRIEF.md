# 86 Board: website brief for Claude Code

> **Decisions made since this brief was written (2026-12-10)**
> - **Tap / long-press:** a tap toggles a cell between blank (in stock) and X (out), so clearing an X is one tap. A long-press sets "/" (last pair).
> - **Development:** a small Node.js dev server runs on the owner's laptop with **made-up data only** until James, Lauren and New Balance IT approve a shared store (section 8).
> - **Size ranges:** M… styles are not made in UK 3–5.5. Every other style is unisex and is made from UK 3. The top of each range is still a placeholder, so each style stays flagged `"unconfirmed": true` until it's checked against the shelf labels.
> - **Removed by the owner:** the "Only styles with an X" filter, and the banners at the top of the board (unconfirmed size ranges, made-up data). Unconfirmed ranges are still tagged in Settings.
> - **Order:** all the 990v4 styles sit together in one block, and so do all the 993s. Otherwise the order is as in section 3.

**What this is:** everything decided so far about the 86 Board, turned into a build brief. Give this whole file to Claude Code.
**Phase 1 scope:** the 30 Made in USA styles below, on the work iPads. **Every iPad must show the same board at all times.**

---

## Prompt to give Claude Code

> Build a simple, fast website called **86 Board** for a New Balance store stockroom and shop floor, following this brief. It runs in Safari on several work iPads (landscape first, portrait must work). **All iPads must show the same, live board: a change on one appears on all of them within a few seconds.** Keep all the style data in one editable file (`styles.json`). Follow the "Rules" and "Must not" sections exactly. Build in this order: data file → grid → search → shared live data → update tools → extras.

---

## 1. What the 86 Board does

- A grid of **one row per style code** and **one column per size**.
- **X = that size is out of stock.** Blank = in stock. Hatched = this style isn't made in that size.
- Colleagues check it **before** they write a request, so nobody walks to the back for a size we don't have.
- The name comes from restaurant kitchens, where "86" means "we've run out".

## 2. How it stays up to date (store routine, already agreed)

The board is updated during routines the store already does. Nobody marks anything while carrying boxes, because speed comes first.

| When | Who | What they do on the board |
|---|---|---|
| Morning delivery, before opening | Whoever puts stock away | Clear the X for every size that arrived |
| Replenishment run 1 | Stockroom (already checks the sales screen) | Mark an X for any size that sold to zero |
| Replenishment run 2 | Stockroom | Same again, and record the time |
| Before writing a request | Sales associates | Check the board first |
| Size is out | Sales associates | Offer another size, another colour, or Finder+ |

**Known limit:** a size that sells out between updates can still be requested once before the next run. That's no worse than today.

## 3. The 30 Made in USA styles (phase 1)

In the order given. The model group is used for "same model, other colour" suggestions (see rule 4).

| # | Style code | Model group |
|---|---|---|
| 1 | 990OV4 | 990v4 |
| 2 | 990LV4 | 990v4 |
| 3 | 990BB6 | 990v6 |
| 4 | M990NV6 | 990v6 (men's) |
| 5 | M990GL6 | 990v6 (men's) |
| 6 | W990GL6 | 990v6 (women's) |
| 7 | W990NV6 | 990v6 (women's) |
| 8 | W990BK6 | 990v6 (women's) |
| 9 | 993GL | 993 |
| 10 | 1500PBK | 1500 |
| 11 | 1500PGL | 1500 |
| 12 | 1500PNV | 1500 |
| 13 | 1300SS | 1300 |
| 14 | 990IC4 | 990v4 |
| 15 | 990GR4 | 990v4 |
| 16 | 990BG4 | 990v4 |
| 17 | 990BR4 | 990v4 |
| 18 | 992GP | 992 |
| 19 | 992TB | 992 |
| 20 | 992BK | 992 |
| 21 | 992PK | 992 |
| 22 | 992GY | 992 |
| 23 | 992NY | 992 |
| 24 | 992NC | 992 |
| 25 | 992TA | 992 |
| 26 | 992BB | 992 |
| 27 | 992LB | 992 |
| 28 | 993MO | 993 |
| 29 | 993BC | 993 |
| 30 | 993BU | 993 |

**To check before go-live:** the model groups above are worked out from the codes. Confirm them, and confirm whether the order should match how the stockroom shelves them (grouping by model makes the grid faster to scan).

## 4. Sizes

- Default columns: **UK 3, 3.5, 4 … 12 (half sizes), then 12.5, 13.5, 14.5**, which is 22 columns. (Was 13 and 14 until 12 Dec 2026.)
- **Every style has its own size range** in the data file. Sizes outside it show as hatched ("not made"), never blank, so a blank always means "in stock".
- **Size ranges are not confirmed.** Men's (M…) and women's (W…) styles in particular will have different runs. Fill in the real range for each style from the shelf labels before go-live. Don't guess.

## 5. Data

`styles.json`, the style list (rarely changes), example shape:

```json
{
  "sizes": ["3","3.5","4","4.5","5","5.5","6","6.5","7","7.5","8","8.5","9","9.5","10","10.5","11","11.5","12","13","14"],
  "styles": [
    { "code": "990OV4", "group": "990v4", "sizes": ["6.5","7","7.5","8","8.5","9","9.5","10","10.5","11","11.5","12","13"] },
    { "code": "W990GL6", "group": "990v6 (women's)", "sizes": ["3","3.5","4","4.5","5","5.5","6","6.5","7","7.5","8"] }
  ]
}
```

(The size lists above are placeholders to show the shape, not real ranges.)

Board state (changes all day), **stored in the shared database, not on the iPad**:

```json
{
  "status": { "992TB": { "9": "out" }, "990OV4": { "6.5": "out" } },
  "lastChecked": { "at": "2026-12-10T13:05:00", "by": "OL" },
  "log": [ { "at": "2026-12-10T13:04:00", "code": "992TB", "size": "9", "change": "out", "by": "OL" } ]
}
```

- Status values: `out` (X), and `last` (last pair, shown as "/").
- Keep **initials only**, never full names. No customer information anywhere, ever.

## 6. Screens

### 6.1 Grid (main screen)
- Rows = style codes, columns = sizes. The header row and the code column stay fixed while scrolling.
- **Tap a cell to change it.** Hatched cells can't be tapped.
- Touch targets **at least 44px**. iPad landscape first.
- X in **red with a visible "X" symbol**, not colour alone, so it reads for everyone.
- A heavier line between model groups.
- Top bar: **"Last checked: 13:05 by OL"**, plus a "Mark as checked" button that asks for initials.
- A small **sync indicator**: "Live" when connected; "Offline: changes will sync" when not.

### 6.2 Search bar (top of the screen)
- One box for the **shoe** and one for the **size**, or one box that understands `992TB 9`.
- Shoe search is partial and case-insensitive: `992` shows the 10 rows for 992; `992tb` shows one.
- When a size is entered, highlight that column and show a big answer card:
  - **"992TB · UK 9 · IN STOCK"** (green tick), or
  - **"992TB · UK 9 · OUT (X)"**, plus the suggestions in rule 4, or
  - **"992TB · UK 3 · Not made in this size"**.
- A clear (×) button resets the search to the full grid.

### 6.3 Update tools
- **Delivery mode:** pick a style, tap the sizes that arrived, and their Xs clear. Then "Done".
- **Undo** the last change, for mis-taps.
- **Filter: "Only styles with an X"**, for a quick review during replenishment.

## 7. Rules

1. Blank always means in stock. Never leave a not-made size blank.
2. An X goes on only when a size has actually sold to zero, normally at a replenishment run. A delivery clears it.
3. Every change records the time and the initials of whoever made it.
4. **When a size is out, suggest what's in**, using the board's own data only:
   - the same style in the nearest half size up or down, if in stock
   - the same model group in the same size, in another colour (e.g. 992TB UK 9 out → 992GY UK 9 in)
   - a reminder line: "Or order it with Finder+" (text only, no link to any system)
5. **Every iPad shows the same board.** A change on one iPad appears on every other iPad within a few seconds, without anyone refreshing.

## 8. Keeping every iPad in sync (crucial)

All iPads must show the same live board, so the board state **can't** be saved only on each iPad. It needs one shared database that every iPad reads from and writes to.

**How it should work:**
- **One shared store** for the board state (section 5). The style list can stay in `styles.json`.
- **Live updates:** each iPad listens for changes and updates within seconds, with no manual refresh.
- **Offline-safe:** if Wi-Fi drops, the iPad keeps working, queues its changes, and sends them when it reconnects. The sync indicator shows the state.
- **Two people at once:** if two iPads change the same box at nearly the same time, the latest change wins, and both changes go in the log, so nothing is lost silently.
- **Staff only:** editing needs a 6-digit store PIN, so the board can't be changed by anyone outside the team.
  - The PIN is **never written in the code, the repo or this brief.** It's set as a private setting (an environment variable, e.g. `EDIT_PIN`) by the owner.
  - The PIN is **checked on the server**, not in the browser, because anything in the browser's code can be read by anyone.
  - After a correct PIN, the iPad stays unlocked for the shift (e.g. 12 hours), then asks again.
  - The whole board, viewing as well as editing, sits behind the PIN, because store stock information shouldn't be public to anyone who finds the link.
- **Daily backup:** export the log once a day (CSV), so there's a record if anything goes wrong.

**Choosing the shared store needs approval first.** Stock status will be stored outside the iPads, so ask New Balance IT before building it:
1. Does New Balance already have an approved tool or platform we should use?
2. If not, may we use an outside service, and which one?

**Possible approaches to discuss with IT:**

| Approach | What it is | Notes |
|---|---|---|
| A company-approved platform | Whatever New Balance IT already uses and allows | Easiest to approve. IT decides |
| A hosted real-time database | A ready-made service with live sync built in | Quick to build. Needs IT's OK because data is held outside the store |
| A small server run by the store | A simple server and database the store controls | Most control. More to set up and maintain |

Until approval comes through, build and test with **made-up data only**, and don't put it on the work iPads.

## 9. Must not

- **No customer data.** No names, emails or phone numbers.
- **No connection to New Balance systems** (stock, sales, till or Finder+). Everything is entered by hand from what the team already sees.
- **Nothing goes on the work iPads, and no hosting or shared database, without approval** from James and Lauren and New Balance IT.
- No New Balance logo or other brand assets unless approved (colours: see section 10).
- Don't put store stock information into personal accounts or unapproved services.

## 10. Look: New Balance colours

- **Use the official New Balance brand colours:** NB red, black, white and greys. Get the **exact colour codes and font from New Balance's brand guidelines** (ask management or marketing).
- Until you have them, use these clearly marked placeholders in one CSS file, so they're easy to swap:

```css
:root {
  --nb-red: #CF0A2C;     /* placeholder: replace with the official NB red */
  --nb-black: #111111;   /* placeholder */
  --nb-white: #FFFFFF;
  --nb-grey-light: #F2F2F2; /* placeholder */
  --nb-grey: #767676;    /* placeholder */
}
```

- Font: the New Balance brand font if provided; otherwise the iPad's system font.
- Red is for the Xs and warnings, black and white for everything else. Keep it high contrast, so it's readable at a glance from arm's length.

## 11. Make it work like an app

- **Add to Home Screen** on the iPad (web app manifest + icon), so it opens full screen.
- **Works offline** (service worker), with changes syncing when back online (section 8).
- Loads in under a second. No heavy libraries.

## 12. Ideas to improve it (in priority order)

1. **"Same model, other colour" suggestions** when a size is out (rule 4). The biggest win: it turns a "no" into another option.
2. **History log + CSV export:** every X with its time. This is the evidence for the pitch: how often sizes run out, which ones, and how quickly the board was updated.
3. **"Stale" warning:** if the board hasn't been checked for more than a set number of hours, the "Last checked" bar turns amber.
4. **Last pair "/"** as a third state, so the team sees what's about to run out.
5. **Most-requested tally (later):** a counter per style and size each time someone searches for it. Over time this becomes the Demand Diary, using the 86 Board's own data.
6. **Settings screen** to add or remove styles and edit size ranges without touching the code.

## 13. Done when

- [ ] All 30 styles show with the correct size ranges (confirmed from shelf labels)
- [ ] Tapping a size changes it, and Undo works
- [ ] Search finds a style by part of its code and answers for a size in one step
- [ ] Out-of-stock answers suggest in-stock alternatives
- [ ] "Last checked" shows the time and initials
- [ ] **A change on one iPad shows on every other iPad within a few seconds**
- [ ] Works offline and syncs changes when back online
- [ ] Opens from the iPad home screen
- [ ] Uses the New Balance colours (official codes once provided)
- [ ] No customer data, no connection to company systems
- [ ] Approved by management and IT before it goes on the work iPads
