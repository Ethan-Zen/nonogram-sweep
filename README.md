# Nonogram solver

A solver for the nonogram (paint-by-numbers) sets of make.fun's
[Build the best nonogram solver](https://make.fun/bounty/nonogram-solver-01-run-20261202) bounty:
`main.ts` reads every instance under `/input/<id>/puzzle.txt` and writes
`/output/<id>/solution.txt`, one line a row, `#` for a filled cell and `.` for an empty one.

## How it solves

- **Exact line solving.** Each row and each column is decided by two dynamic-programming
  passes over its blocks: one forward (`gap` / `end`, which also enforces the empty cell
  between two blocks) and one backward (`suf`). A cell is filled only when every valid
  arrangement of that line fills it, and empty only when none does, so the propagation
  never guesses.
- **Queue propagation.** Only the lines whose cells changed are solved again, so a
  contradiction is found as soon as it appears.
- **Probing.** Every cell the propagation leaves open is assumed filled and then empty; an
  assumption that contradicts the clues settles the cell the other way. This repeats until
  nothing more follows.
- **Search.** What probing cannot settle is branched on, one cell at a time, with the same
  propagation under each branch.

Work is counted in **nodes and probes, never in wall time** — the probe budget of the whole
set is fixed at 260 000 — so the two executions the grader runs produce byte-identical
output. Every instance gets a grid in the stated format whatever happens, so the entry is
never left with an unanswered instance.

## Run it

```sh
node main.ts                       # reads /input, writes /output
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Node 22.18 or later, no dependencies.

## Result on the practice set

600 000 of 1 000 000 (the six puzzles up to 49×40 are answered exactly; the four 60×70
random-noise puzzles are beyond the probe budget this entry spends, which is deliberately
kept at a quarter of the 60 s wall).

MIT licensed.
