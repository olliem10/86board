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

```bash
node server.js
```

Then open http://localhost:8686.

## Using the grid

- **Tap** a cell: toggle between in stock (blank) and out (X).
- **Long-press** a cell: mark last pair (/). Tap again to clear it.
- Hatched cells are sizes the style isn't made in and can't be changed.

## Search

- **Shoe** box: part of a code, any case: `992` shows every 992, `992tb` shows one. A model group works too (`990v4`).
- **UK size** box: `9`, `9.5` or `9½`. You can also type both in the shoe box: `992TB 9`.
- One style plus a size gives the answer: **in stock**, **out** (with nearby sizes and other colours that are in), or **not made**.
- Several styles plus a size lists which are out, last pair, in stock or not made. Tap one to see its answer.
- **×** clears the search.
