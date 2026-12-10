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
