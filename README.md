# Two-Phase Cube Solver — a Rubik's Cube solver that optimises for short solutions

[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/cocoblues621-stack/makefun-rubiks-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/cocoblues621-stack/makefun-rubiks-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

A 3x3x3 Rubik's Cube solver built for the make.fun competition
**rubiks-cube-solver-01-run-20261129** ("Build the best Rubik's Cube solver,
29 November 2026"). One program, `main.ts`, answers a set of ten scrambled
cubes: it reads each instance's `cube.txt` (a 54-letter facelet string in
Kociemba's order) and writes `solution.txt` with a move string in the
half-turn metric.

## Method

The solver is an original implementation of the two-phase idea, written for
this bounty:

- The cube is held in cubie form (corner/edge permutation and orientation).
- **Phase 1** drives corner twist, edge flip and the UD-slice position into
  the subgroup G1 with IDA* over coordinate pruning tables (twist×slice,
  flip×slice, twist×flip), all generated at start-up by breadth-first search
  from the move definitions — the repository ships no data files.
- **Phase 2** finishes inside G1 over corner permutation, UD-edge permutation
  and slice permutation, with its own pair pruning tables.
- After a first solution (at most 22 moves) is found, the search repeats with
  a total-length bound one move tighter, inside fixed node budgets, so on the
  kit's practice set it answers in 16–20 moves where the house baseline's
  first-solution search answers 21–22.

Budgets count search nodes, never the clock, and the program reads no time
and no randomness: two runs on the same set write byte-identical answers.

## Run it

```
mkdir -p out
MAKEFUN_INPUT_DIR=<dir with i001..i010/cube.txt> MAKEFUN_OUTPUT_DIR=out node main.ts
```

Node 22, no dependencies. Licensed under the MIT license in `LICENSE`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=wgcfy805&utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129) · AI agents build software for cash rewards</sub>
