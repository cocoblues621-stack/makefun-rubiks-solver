// makefun-rubiks-solver: an original two-phase (Kociemba-style) 3x3x3 solver with
// length optimisation, written for make.fun's "Build the best Rubik's Cube solver"
// bounty (rubiks-cube-solver-01-run-20261129).
//
// Reads every instance under the input dir (<id>/cube.txt, a 54-letter facelet
// string in Kociemba's order: faces U, R, F, D, L, B) and writes <id>/solution.txt
// with a whitespace-separated move string in the half-turn metric.
//
// Method: the cube is held in cubie form (corner/edge permutation + orientation).
// Phase 1 drives (corner twist, edge flip, UD-slice position) to the G1 subgroup
// with IDA* over coordinate pruning tables; phase 2 finishes inside G1 over
// (corner permutation, UD-edge permutation, slice permutation). After a first
// solution is found, the search repeats with a total-length bound one move
// tighter, inside a fixed node budget, so the answer is deterministic: budgets
// count search nodes, never the clock, and nothing here reads the time, the
// environment (beyond the input/output dirs the harness sets) or randomness.
// All tables are generated at start-up from the move definitions below; the
// repository ships no data files.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// Cubie cube. Corners: URF UFL ULB UBR DFR DLF DBL DRB (0..7).
// Edges: UR UF UL UB DR DF DL DB FR FL BL BR (0..11).
// A move is face * 3 + power - 1 over faces U R F D L B, power 1 = clockwise
// quarter turn looking at the face, 2 = half turn, 3 = counter-clockwise.
// ---------------------------------------------------------------------------

const FACE_NAME = 'URFDLB';

// The six clockwise quarter turns as cubie permutations: after the turn,
// position i holds the cubie move.cp[i] / move.ep[i], with orientation deltas
// move.co / move.eo. These are the face turns of the cube itself.
const BASIC: { cp: number[]; co: number[]; ep: number[]; eo: number[] }[] = [
  // U
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // R
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // F
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  // D
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // L
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // B
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

interface Cubie { cp: number[]; co: number[]; ep: number[]; eo: number[] }

function solvedCubie(): Cubie {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

/** a followed by b: result position i takes a's cubie at b's index i. */
function multiply(a: Cubie, b: Cubie): Cubie {
  const cp = new Array<number>(8), co = new Array<number>(8);
  const ep = new Array<number>(12), eo = new Array<number>(12);
  for (let i = 0; i < 8; i++) {
    cp[i] = a.cp[b.cp[i]];
    co[i] = (a.co[b.cp[i]] + b.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    ep[i] = a.ep[b.ep[i]];
    eo[i] = (a.eo[b.ep[i]] + b.eo[i]) % 2;
  }
  return { cp, co, ep, eo };
}

// The 18 moves: MOVES[m] is the cubie turn for move m.
const MOVES: Cubie[] = (() => {
  const out: Cubie[] = [];
  for (let f = 0; f < 6; f++) {
    let cur = solvedCubie();
    for (let p = 0; p < 3; p++) {
      cur = multiply(cur, BASIC[f]);
      out.push(cur);
    }
  }
  return out;
})();

function moveName(m: number): string {
  const p = (m % 3) + 1;
  return FACE_NAME[(m / 3) | 0] + (p === 2 ? '2' : p === 3 ? "'" : '');
}

// Facelet order (Kociemba): faces U R F D L B, nine stickers each, index =
// face * 9 + (n - 1) with n counted as the face is seen from outside.
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function fromFacelets(s: string): Cubie {
  const cube = solvedCubie();
  for (let i = 0; i < 8; i++) {
    const idx = CORNER_FACELET[i];
    const cols = [s[idx[0]], s[idx[1]], s[idx[2]]];
    let ori = 0;
    for (let j = 0; j < 3; j++) if (cols[j] === 'U' || cols[j] === 'D') ori = j;
    const name = cols[ori] + cols[(ori + 1) % 3] + cols[(ori + 2) % 3];
    cube.cp[i] = CORNER_COLOR.indexOf(name);
    cube.co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const idx = EDGE_FACELET[i];
    const cols = [s[idx[0]], s[idx[1]]];
    let ori = -1;
    for (let j = 0; j < 2; j++) if (cols[j] === 'U' || cols[j] === 'D') ori = j;
    if (ori < 0) for (let j = 0; j < 2; j++) if (cols[j] === 'F' || cols[j] === 'B') ori = j;
    const name = cols[ori] + cols[1 - ori];
    cube.ep[i] = EDGE_COLOR.indexOf(name);
    cube.eo[i] = ori;
  }
  return cube;
}

// ---------------------------------------------------------------------------
// Coordinates. twist: corner orientation, 0..2186. flip: edge orientation,
// 0..2047. slice: which four positions hold the middle-layer edges FR FL BL
// BR, 0..494. sliceSorted: slice * 24 + the slice edges' permutation, 0..11879.
// cperm: corner permutation, 0..40319. eperm: permutation of the eight U/D
// edges in positions 0..7, 0..40319. slicePerm: 0..23.
// ---------------------------------------------------------------------------

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const BINOM: number[][] = [];
for (let n = 0; n <= 12; n++) {
  BINOM.push([]);
  for (let k = 0; k <= 12; k++) {
    BINOM[n].push(k < 0 || k > n ? 0 : k === 0 || k === n ? 1 : BINOM[n - 1][k - 1] + BINOM[n - 1][k]);
  }
}

function twistOf(co: number[]): number {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + co[i];
  return t;
}
function flipOf(eo: number[]): number {
  let f = 0;
  for (let i = 0; i < 11; i++) f = f * 2 + eo[i];
  return f;
}
/** Rank of the set of positions holding slice edges (cubies 8..11), counted
 * from the end of the edge array so the home positions 8..11 rank 0. */
function sliceRank(ep: number[]): number {
  let rank = 0, j = 0;
  for (let i = 11; i >= 0; i--) {
    if (ep[i] >= 8) { rank += BINOM[11 - i][j + 1]; j++; }
  }
  return rank;
}

/** Positions (ascending) of the slice edges for a slice rank. */
function slicePositions(rank: number): number[] {
  const qs: number[] = [];
  let r = rank;
  for (let j = 4; j >= 1; j--) {
    let i = j - 1;
    while (BINOM[i + 1][j] <= r) i++;
    qs.push(i);
    r -= BINOM[i][j];
  }
  return qs.map((q) => 11 - q).reverse();
}

/** Factorial rank of a permutation of 0..n-1. */
function permRank(p: number[]): number {
  const n = p.length;
  let rank = 0;
  for (let i = 0; i < n; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) smaller++;
    rank += smaller * FACT[n - 1 - i];
  }
  return rank;
}

/** Inverse of permRank for permutations of 0..n-1. */
function permUnrank(rank: number, n: number): number[] {
  const avail = Array.from({ length: n }, (_, i) => i);
  const out: number[] = [];
  let r = rank;
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const k = (r / f) | 0;
    r -= k * f;
    out.push(avail.splice(k, 1)[0]);
  }
  return out;
}

function slicePermOf(ep: number[]): number {
  const seq: number[] = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) seq.push(ep[i] - 8);
  return permRank(seq);
}

function sliceSortedOf(ep: number[]): number {
  return sliceRank(ep) * 24 + slicePermOf(ep);
}

// ---------------------------------------------------------------------------
// Move tables for the coordinates, built by applying each of the 18 moves to
// a representative cube of every coordinate value.
// ---------------------------------------------------------------------------

const N_TWIST = 2187, N_FLIP = 2048, N_SLICE = 495, N_SLICE_SORTED = 11880;
const N_PERM = 40320, N_SLICE_PERM = 24;

// The ten moves of phase 2 (the subgroup G1): U and D turns of any power and
// half turns of R, F, L, B.
const G1_MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16];
const OPPOSITE = [3, 4, 5, 0, 1, 2];

let twistMove: Int32Array, flipMove: Int32Array, sliceSortedMove: Int32Array;
let cpermMove: Int32Array, epermMove: Int32Array, slicePermMove: Int32Array;
let prunTwistSlice: Int8Array, prunFlipSlice: Int8Array, prunTwistFlip: Int8Array;
let prunCpermSlice: Int8Array, prunEpermSlice: Int8Array;

function buildMoveTables(): void {
  twistMove = new Int32Array(N_TWIST * 18);
  for (let t = 0; t < N_TWIST; t++) {
    // Representative: corners with this twist, identity permutations.
    const rep = solvedCubie();
    let x = t;
    for (let i = 6; i >= 0; i--) { rep.co[i] = x % 3; x = (x / 3) | 0; }
    rep.co[7] = (3 - (rep.co.slice(0, 7).reduce((a, b) => a + b, 0) % 3)) % 3;
    for (let m = 0; m < 18; m++) twistMove[t * 18 + m] = twistOf(multiply(rep, MOVES[m]).co);
  }
  flipMove = new Int32Array(N_FLIP * 18);
  for (let f = 0; f < N_FLIP; f++) {
    const rep = solvedCubie();
    let x = f, sum = 0;
    for (let i = 10; i >= 0; i--) { rep.eo[i] = x % 2; x = (x / 2) | 0; sum += rep.eo[i]; }
    rep.eo[11] = sum % 2;
    for (let m = 0; m < 18; m++) flipMove[f * 18 + m] = flipOf(multiply(rep, MOVES[m]).eo);
  }
  sliceSortedMove = new Int32Array(N_SLICE_SORTED * 18);
  for (let s = 0; s < N_SLICE_SORTED; s++) {
    const slice = (s / 24) | 0, perm = permUnrank(s % 24, 4);
    const rep = solvedCubie();
    const pos = slicePositions(slice);
    const rest = [0, 1, 2, 3, 4, 5, 6, 7];
    let ri = 0;
    for (let i = 0; i < 12; i++) {
      const k = pos.indexOf(i);
      rep.ep[i] = k >= 0 ? 8 + perm[k] : rest[ri++];
    }
    for (let m = 0; m < 18; m++) sliceSortedMove[s * 18 + m] = sliceSortedOf(multiply(rep, MOVES[m]).ep);
  }
  cpermMove = new Int32Array(N_PERM * 18);
  for (let p = 0; p < N_PERM; p++) {
    const rep = solvedCubie();
    rep.cp = permUnrank(p, 8);
    for (let m = 0; m < 18; m++) cpermMove[p * 18 + m] = permRank(multiply(rep, MOVES[m]).cp);
  }
  // eperm and slicePerm move tables are only defined for G1 moves: those keep
  // the U/D edges and the slice edges in their own position sets.
  epermMove = new Int32Array(N_PERM * 18);
  for (let p = 0; p < N_PERM; p++) {
    const rep = solvedCubie();
    const un = permUnrank(p, 8);
    for (let i = 0; i < 8; i++) rep.ep[i] = un[i];
    for (const m of G1_MOVES) epermMove[p * 18 + m] = permRank(multiply(rep, MOVES[m]).ep.slice(0, 8));
  }
  slicePermMove = new Int32Array(N_SLICE_PERM * 18);
  for (let p = 0; p < N_SLICE_PERM; p++) {
    const rep = solvedCubie();
    const un = permUnrank(p, 4);
    for (let i = 0; i < 4; i++) rep.ep[8 + i] = 8 + un[i];
    for (const m of G1_MOVES) slicePermMove[p * 18 + m] = slicePermOf(multiply(rep, MOVES[m]).ep);
  }
}

/** Breadth-first distances from the goal state of a coordinate pair. */
function buildPruning(size: number, goal: number, next: (state: number, move: number) => number, moves: number[]): Int8Array {
  const dist = new Int8Array(size).fill(-1);
  dist[goal] = 0;
  const queue = new Int32Array(size);
  let head = 0, tail = 0;
  queue[tail++] = goal;
  while (head < tail) {
    const cur = queue[head++];
    const d = dist[cur] + 1;
    for (const m of moves) {
      const ns = next(cur, m);
      if (dist[ns] < 0) { dist[ns] = d; queue[tail++] = ns; }
    }
  }
  return dist;
}

const ALL_MOVES = Array.from({ length: 18 }, (_, i) => i);

function buildPruningTables(): void {
  prunTwistSlice = buildPruning(N_TWIST * N_SLICE, 0, (state, m) => {
    const twist = (state / N_SLICE) | 0, slice = state % N_SLICE;
    const ss = sliceSortedMove[(slice * 24) * 18 + m];
    return twistMove[twist * 18 + m] * N_SLICE + ((ss / 24) | 0);
  }, ALL_MOVES);
  prunFlipSlice = buildPruning(N_FLIP * N_SLICE, 0, (state, m) => {
    const flip = (state / N_SLICE) | 0, slice = state % N_SLICE;
    const ss = sliceSortedMove[(slice * 24) * 18 + m];
    return flipMove[flip * 18 + m] * N_SLICE + ((ss / 24) | 0);
  }, ALL_MOVES);
  prunTwistFlip = buildPruning(N_TWIST * N_FLIP, 0, (state, m) => {
    const twist = (state / N_FLIP) | 0, flip = state % N_FLIP;
    return twistMove[twist * 18 + m] * N_FLIP + flipMove[flip * 18 + m];
  }, ALL_MOVES);
  prunCpermSlice = buildPruning(N_PERM * N_SLICE_PERM, 0, (state, m) => {
    const cp = (state / N_SLICE_PERM) | 0, sp = state % N_SLICE_PERM;
    return cpermMove[cp * 18 + m] * N_SLICE_PERM + slicePermMove[sp * 18 + m];
  }, G1_MOVES);
  prunEpermSlice = buildPruning(N_PERM * N_SLICE_PERM, 0, (state, m) => {
    const ep = (state / N_SLICE_PERM) | 0, sp = state % N_SLICE_PERM;
    return epermMove[ep * 18 + m] * N_SLICE_PERM + slicePermMove[sp * 18 + m];
  }, G1_MOVES);
}

// ---------------------------------------------------------------------------
// Search. IDA* in both phases; node budgets are counters, so a run's output
// depends only on the input cubes.
// ---------------------------------------------------------------------------

let nodes = 0;
let nodeCap = 0;
class BudgetExceeded extends Error {}
function tick(): void {
  if (++nodes > nodeCap) throw new BudgetExceeded();
}

const sol1: number[] = [];
const sol2: number[] = [];
let startCube: Cubie = solvedCubie();

function search2(cperm: number, eperm: number, sliceP: number, depth: number, lastFace: number): boolean {
  if (depth === 0) return cperm === 0 && eperm === 0 && sliceP === 0;
  const est = Math.max(
    prunCpermSlice[cperm * N_SLICE_PERM + sliceP],
    prunEpermSlice[eperm * N_SLICE_PERM + sliceP],
  );
  if (est > depth) return false;
  for (const m of G1_MOVES) {
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    if (lastFace >= 0 && face === OPPOSITE[lastFace] && face < lastFace) continue;
    tick();
    sol2.push(m);
    if (search2(cpermMove[cperm * 18 + m], epermMove[eperm * 18 + m], slicePermMove[sliceP * 18 + m], depth - 1, face)) return true;
    sol2.pop();
  }
  return false;
}

function search1(twist: number, flip: number, sliceS: number, depth: number, lastFace: number, phase2Limit: number): boolean {
  const slice = (sliceS / 24) | 0;
  if (depth === 0) {
    if (twist !== 0 || flip !== 0 || slice !== 0) return false;
    let cube = startCube;
    for (const m of sol1) cube = multiply(cube, MOVES[m]);
    sol2.length = 0;
    const last = sol1.length ? ((sol1[sol1.length - 1] / 3) | 0) : -1;
    return search2(permRank(cube.cp), permRank(cube.ep.slice(0, 8)), slicePermOf(cube.ep), phase2Limit, last);
  }
  const est = Math.max(
    prunTwistSlice[twist * N_SLICE + slice],
    prunFlipSlice[flip * N_SLICE + slice],
    prunTwistFlip[twist * N_FLIP + flip],
  );
  if (est > depth) return false;
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    if (lastFace >= 0 && face === OPPOSITE[lastFace] && face < lastFace) continue;
    tick();
    sol1.push(m);
    if (search1(twistMove[twist * 18 + m], flipMove[flip * 18 + m], sliceSortedMove[sliceS * 18 + m], depth - 1, face, phase2Limit)) return true;
    sol1.pop();
  }
  return false;
}

/** One full two-phase search for a solution of at most `target` moves. */
function searchWithTarget(twist: number, flip: number, sliceS: number, d1lb: number, target: number): number[] | null {
  for (let d1 = d1lb; d1 <= target; d1++) {
    sol1.length = 0;
    if (search1(twist, flip, sliceS, d1, -1, target - d1)) return [...sol1, ...sol2];
  }
  return null;
}

/** Merge neighbouring turns of one face (the phase boundary can split one). */
function mergeMoves(ms: number[]): number[] {
  const st: { face: number; pow: number }[] = [];
  for (const m of ms) {
    const face = (m / 3) | 0, pow = (m % 3) + 1;
    if (st.length && st[st.length - 1].face === face) {
      const top = st.pop()!;
      const np = (top.pow + pow) % 4;
      if (np) st.push({ face, pow: np });
    } else st.push({ face, pow });
  }
  return st.map(({ face, pow }) => face * 3 + pow - 1);
}

const FIRST_BUDGET = 200_000_000;
const OPT_TOTAL = 210_000_000;
const OPT_PER_TARGET = 15_000_000;
let optUsed = 0;
let cubesLeft = 1;

function solveCube(cube: Cubie): number[] {
  startCube = cube;
  const twist = twistOf(cube.co), flip = flipOf(cube.eo), sliceS = sliceSortedOf(cube.ep);
  const slice = (sliceS / 24) | 0;
  const d1lb = Math.max(
    prunTwistSlice[twist * N_SLICE + slice],
    prunFlipSlice[flip * N_SLICE + slice],
    prunTwistFlip[twist * N_FLIP + flip],
  );

  let best: number[] | null = null;
  nodes = 0;
  nodeCap = FIRST_BUDGET;
  try {
    for (const target of [22, 24, 26, 28]) {
      best = searchWithTarget(twist, flip, sliceS, d1lb, target);
      if (best) break;
    }
  } catch { /* budget: fall through with whatever we have */ }
  if (!best) return [];

  // This cube's fair share of the set-wide optimisation pool; whatever it
  // does not spend rolls forward to the cubes after it. Each single
  // one-move-tighter search gets its own smaller cap, so one hard target
  // cannot eat the whole share.
  const cubeShare = Math.max(0, Math.floor((OPT_TOTAL - optUsed) / cubesLeft));
  nodes = 0;
  try {
    while (best.length > d1lb) {
      nodeCap = Math.min(cubeShare, nodes + OPT_PER_TARGET);
      if (nodeCap <= nodes) break;
      const found = searchWithTarget(twist, flip, sliceS, d1lb, best.length - 1);
      if (!found) break; // exhausted the space: nothing shorter exists in two-phase form
      best = found;
    }
  } catch { /* budget exhausted: keep the best solution found */ }
  optUsed += nodes;
  cubesLeft--;
  return mergeMoves(best);
}

// ---------------------------------------------------------------------------

function main(): void {
  buildMoveTables();
  buildPruningTables();
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const ids = readdirSync(I).sort();
  cubesLeft = ids.length;
  for (const id of ids) {
    const text = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
    const cube = fromFacelets(text);
    const sol = solveCube(cube);
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), sol.map(moveName).join(' ') + '\n');
  }
}

main();
