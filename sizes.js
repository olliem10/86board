// 86 Board: the size columns, and the one-off change from the old ones.
//
// Old columns: UK 3–12 in half sizes, then 13 and 14.
// New columns: UK 3–12 in half sizes, then 12.5, 13.5 and 14.5.
//
// The change (runs once, when the server starts with the old columns):
// - UK 3–12 cells are left exactly as they are: every X, every /, every blank
//   and every hatched "not made" cell. This is checked before anything is saved.
// - Any X or / in UK 13 or 14 is cleared, and each one is written to History.
// - A style whose range went past UK 12 (it had 13 or 14) gets 12.5, 13.5 and
//   14.5 as "made" (blank); every other style has them hatched.
// - History entries keep the sizes they were recorded with.

export const OLD_TOP = ['13', '14'];
export const NEW_TOP = ['12.5', '13.5', '14.5'];
export const SIZES = ['3', '3.5', '4', '4.5', '5', '5.5', '6', '6.5', '7', '7.5', '8', '8.5',
  '9', '9.5', '10', '10.5', '11', '11.5', '12', ...NEW_TOP];
export const KEPT = SIZES.filter((z) => !NEW_TOP.includes(z)); // UK 3–12, never changed

export const needsSizeChange = (styles) => styles.sizes.some((z) => OLD_TOP.includes(z));

// What a cell shows: 'out' (X), 'last' (/), 'in' (blank) or 'na' (hatched, not made).
export function cellView(styles, board, code, size) {
  const style = styles.styles.find((s) => s.code === code);
  if (!style || !style.sizes.includes(size)) return 'na';
  return board.status[code]?.[size] || 'in';
}

// Every UK 3–12 cell that differs between two versions of the board.
export function compareKept(before, after) {
  const diffs = [];
  const codes = new Set([...before.styles.styles, ...after.styles.styles].map((s) => s.code));
  for (const code of codes) {
    for (const size of KEPT) {
      const a = cellView(before.styles, before.board, code, size);
      const b = cellView(after.styles, after.board, code, size);
      if (a !== b) diffs.push({ code, size, before: a, after: b });
    }
  }
  return { cells: codes.size * KEPT.length, diffs };
}

// Returns the changed copies plus the History lines, or throws if UK 3–12 would change.
export function changeSizes(styles, board, { now, by, newId }) {
  const nextStyles = structuredClone(styles);
  const nextBoard = structuredClone(board);
  const log = [];
  const cleared = [];

  for (const code of Object.keys(nextBoard.status)) {
    for (const size of OLD_TOP) {
      const state = nextBoard.status[code][size];
      if (!state) continue;
      cleared.push(`${code} UK ${size}`);
      log.push({ id: newId(), type: 'cell', source: 'sizes', at: now, receivedAt: now,
        code, size, from: state, to: 'in', by, applied: true });
      delete nextBoard.status[code][size];
    }
    if (!Object.keys(nextBoard.status[code]).length) delete nextBoard.status[code];
  }
  for (const code of Object.keys(nextBoard.meta || {})) {
    for (const size of OLD_TOP) delete nextBoard.meta[code][size];
    if (!Object.keys(nextBoard.meta[code]).length) delete nextBoard.meta[code];
  }

  let longer = 0;
  nextStyles.sizes = [...SIZES];
  for (const s of nextStyles.styles) {
    const wentPast12 = s.sizes.some((z) => OLD_TOP.includes(z));
    if (wentPast12) longer++;
    const made = new Set([...s.sizes.filter((z) => !OLD_TOP.includes(z)), ...(wentPast12 ? NEW_TOP : [])]);
    s.sizes = SIZES.filter((z) => made.has(z));
  }

  const check = compareKept({ styles, board }, { styles: nextStyles, board: nextBoard });
  if (check.diffs.length) {
    throw new Error(`Size change stopped: ${check.diffs.length} UK 3–12 cells would change `
      + `(${check.diffs.slice(0, 5).map((d) => `${d.code} UK ${d.size}`).join(', ')}).`);
  }

  log.push({ id: newId(), type: 'style', action: 'sizes', at: now, receivedAt: now, code: '', by, applied: true,
    details: `size columns: removed UK 13 and 14, added UK 12.5, 13.5 and 14.5 (made for ${longer} styles); `
      + `${cleared.length} X or / cleared from UK 13/14; UK 3–12 unchanged (${check.cells} cells checked)` });

  return { styles: nextStyles, board: nextBoard, log, cleared, checked: check.cells };
}
