// A nonogram solver. Every line is decided exactly: a forward and a backward pass
// over its blocks tell, for each cell, whether some arrangement of that line fills
// it and whether some arrangement leaves it empty. Rows and columns are propagated
// to a fixpoint through a queue, then every undecided cell is probed (fill it, and
// if that contradicts the clues, empty it) until nothing more follows; only what
// probing cannot settle is branched on. Work is counted in nodes and probes, never
// in wall time, so two runs on one set answer identically, and every instance of
// the set gets a grid in the stated format whatever happens.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const IN = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const EMPTY = 2;
const FILLED = 1;
const MAXL = 96;
const KS = 64;

const okF = new Uint8Array(MAXL);
const okE = new Uint8Array(MAXL);
const pf = new Int32Array(MAXL + 1);
const gap = new Uint8Array((MAXL + 1) * KS);
const end = new Uint8Array((MAXL + 1) * KS);
const suf = new Uint8Array((MAXL + 2) * KS);
const diff = new Int32Array(MAXL + 1);
const chgBuf = new Int32Array(MAXL);
const inQ = new Uint8Array(512);
const queue = new Int32Array(256);

interface Ctx {
  w: number;
  h: number;
  rows: Int32Array[];
  cols: Int32Array[];
  rc: number[][];
  cc: number[][];
}

function clueOf(line: string): number[] {
  const t = line.trim();
  return t === '' || t === '0' ? [] : t.split(' ').map(Number);
}

/** Solves one line in place: -1 contradiction, else the number of cells changed. */
function solveLine(cells: Uint8Array, idx: Int32Array, blocks: number[]): number {
  const L = idx.length;
  const k = blocks.length;
  if (k === 0) {
    let n = 0;
    for (let i = 0; i < L; i++) {
      const p = idx[i];
      if (cells[p] === FILLED) return -1;
      if (cells[p] !== EMPTY) {
        cells[p] = EMPTY;
        chgBuf[n++] = p;
      }
    }
    return n;
  }
  let need = k - 1;
  for (let j = 0; j < k; j++) need += blocks[j];
  if (need > L) return -1;

  pf[0] = 0;
  for (let i = 0; i < L; i++) {
    const v = cells[idx[i]];
    okF[i] = v !== EMPTY ? 1 : 0;
    okE[i] = v !== FILLED ? 1 : 0;
    pf[i + 1] = pf[i] + (okF[i] ? 0 : 1);
  }

  // gap[i][j]: blocks 0..j-1 validly occupy cells 0..i-1 and cell i-1 is empty, so
  // block j may start at cell i (no block is ever adjacent to the one before it).
  // end[i][j]: the same, with block j-1 ending exactly at cell i-1.
  for (let j = 0; j <= k; j++) {
    gap[j] = 0;
    end[j] = 0;
  }
  gap[0] = 1;
  for (let i = 1; i <= L; i++) {
    const row = i * KS;
    const prev = row - KS;
    for (let j = 0; j <= k; j++) {
      let e = 0;
      if (j > 0) {
        const b = blocks[j - 1];
        const s = i - b;
        if (s >= 0 && pf[i] === pf[s]) {
          if (s === 0) e = j === 1 ? 1 : 0;
          else e = gap[s * KS + j - 1];
        }
      }
      end[row + j] = e;
      gap[row + j] = okE[i - 1] && (gap[prev + j] || end[prev + j]) ? 1 : 0;
    }
  }

  // suf[p][j]: blocks j..k-1 can be placed in cells p..L-1.
  for (let j = 0; j <= k; j++) suf[L * KS + j] = j === k ? 1 : 0;
  for (let p = L - 1; p >= 0; p--) {
    const row = p * KS;
    const next = row + KS;
    for (let j = k; j >= 0; j--) {
      let v = okE[p] && suf[next + j] ? 1 : 0;
      if (!v && j < k) {
        const b = blocks[j];
        const e = p + b;
        if (e <= L && pf[e] === pf[p]) {
          if (e === L) v = j + 1 === k ? 1 : 0;
          else if (okE[e] && suf[(e + 1) * KS + j + 1]) v = 1;
        }
      }
      suf[row + j] = v;
    }
  }

  for (let i = 0; i <= L; i++) diff[i] = 0;
  let any = 0;
  for (let j = 0; j < k; j++) {
    const b = blocks[j];
    for (let s = 0; s + b <= L; s++) {
      if (s === 0 ? j !== 0 : !gap[s * KS + j]) continue;
      if (pf[s + b] !== pf[s]) continue;
      const e = s + b;
      if (e === L) {
        if (j + 1 !== k) continue;
      } else if (!okE[e] || !suf[(e + 1) * KS + j + 1]) continue;
      diff[s]++;
      diff[e]--;
      any = 1;
    }
  }
  if (!any) return -1;

  let n = 0;
  let cover = 0;
  for (let i = 0; i < L; i++) {
    cover += diff[i];
    const p = idx[i];
    let blank = 0;
    if (okE[i]) {
      for (let j = 0; j <= k; j++) {
        if ((gap[i * KS + j] || end[i * KS + j]) && suf[(i + 1) * KS + j]) {
          blank = 1;
          break;
        }
      }
    }
    if (!cover && !blank) return -1;
    const want = blank ? (cover ? 0 : EMPTY) : FILLED;
    if (want && cells[p] !== want) {
      cells[p] = want;
      chgBuf[n++] = p;
    }
  }
  return n;
}

/** Propagates every line whose cells changed, to a fixpoint. */
function propagate(ctx: Ctx, cells: Uint8Array, sy = -1, sx = -1): boolean {
  const h = ctx.h;
  const total = h + ctx.cols.length;
  inQ.fill(0);
  let head = 0;
  let tail = 0;
  if (sy < 0) {
    for (let i = 0; i < total; i++) {
      inQ[i] = 1;
      queue[tail++ & 255] = i;
    }
  } else {
    inQ[sy] = 1;
    queue[tail++ & 255] = sy;
    inQ[h + sx] = 1;
    queue[tail++ & 255] = h + sx;
  }
  while (head < tail) {
    const id = queue[head++ & 255];
    inQ[id] = 0;
    const isRow = id < h;
    const y = isRow ? id : id - h;
    const n = solveLine(cells, isRow ? ctx.rows[y] : ctx.cols[y], isRow ? ctx.rc[y] : ctx.cc[y]);
    if (n < 0) return false;
    for (let i = 0; i < n; i++) {
      const p = chgBuf[i];
      const cross = isRow ? h + (p % ctx.w) : (p / ctx.w) | 0;
      if (!inQ[cross]) {
        inQ[cross] = 1;
        queue[tail++ & 255] = cross;
      }
    }
  }
  return true;
}

/** The cells of this instance the propagation left undecided. */
function undecided(cells: Uint8Array, from: number): number {
  for (let p = from; p < cells.length; p++) if (cells[p] === 0) return p;
  return -1;
}

// Work budget, counted in probes over the whole set, never in wall time: a probe is
// one assumption propagated, and the budget is set so a slow grader stays well
// inside the 60 s wall.
const PROBES = 260000;
let probeLimit = PROBES;
let probes = 0;

function solve(ctx: Ctx, cells: Uint8Array, limit: number): Uint8Array | null {
  let nodes = 0;
  const walk = (st: Uint8Array): Uint8Array | null => {
    if (++nodes > limit) return null;
    for (;;) {
      if (!propagate(ctx, st)) return null;
      let cut = -1;
      let cutWant = 0;
      for (let p = undecided(st, 0); p >= 0 && cut < 0; p = undecided(st, p + 1)) {
        if (++probes > probeLimit) break;
        const t = Uint8Array.from(st);
        t[p] = FILLED;
        if (!propagate(ctx, t, (p / ctx.w) | 0, p % ctx.w)) {
          cut = p;
          cutWant = EMPTY;
          continue;
        }
        const u = Uint8Array.from(st);
        u[p] = EMPTY;
        if (!propagate(ctx, u, (p / ctx.w) | 0, p % ctx.w)) {
          cut = p;
          cutWant = FILLED;
        }
      }
      if (cut < 0) break;
      st[cut] = cutWant;
    }
    const p = undecided(st, 0);
    if (p < 0) return st;
    for (const want of [FILLED, EMPTY]) {
      const t = Uint8Array.from(st);
      t[p] = want;
      const done = walk(t);
      if (done) return done;
    }
    return null;
  };
  return walk(cells);
}

function gridText(cells: Uint8Array, w: number, h: number): string {
  const out: string[] = [];
  for (let y = 0; y < h; y++) {
    let line = '';
    for (let x = 0; x < w; x++) line += cells[y * w + x] === FILLED ? '#' : '.';
    out.push(line);
  }
  return out.join('\n') + '\n';
}

for (const id of readdirSync(IN).sort()) {
  const text = readFileSync(join(IN, id, 'puzzle.txt'), 'utf8').trim().split('\n');
  const [w, h] = text[0].split(' ').map(Number);
  const rc = text.slice(1, 1 + h).map(clueOf);
  const cc = text.slice(1 + h, 1 + h + w).map(clueOf);
  const rows: Int32Array[] = [];
  const cols: Int32Array[] = [];
  for (let y = 0; y < h; y++) {
    const line = new Int32Array(w);
    for (let x = 0; x < w; x++) line[x] = y * w + x;
    rows.push(line);
  }
  for (let x = 0; x < w; x++) {
    const line = new Int32Array(h);
    for (let y = 0; y < h; y++) line[y] = y * w + x;
    cols.push(line);
  }
  const ctx: Ctx = { w, h, rows, cols, rc, cc };
  const grid = new Uint8Array(w * h);
  if (!propagate(ctx, grid)) grid.fill(0);
  probeLimit = Math.min(probes + 220000, PROBES);
  const done = probes > PROBES ? null : solve(ctx, grid, 200);
  mkdirSync(join(OUT, id), { recursive: true });
  writeFileSync(join(OUT, id, 'solution.txt'), gridText(done ?? grid, w, h));
}
