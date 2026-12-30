"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const M = require("../math.js");
const f = M.fieldFor(-19n);
const seed = M.defaultSeed(f);

test("the TikZ moves reproduce the exact points and division remainders", () => {
  const game = new M.Game(f, seed);
  assert.deepEqual([game.a, game.b], [M.element(1n, 1n), M.element(2n)]);
  assert.equal(game.seedPosition, "gap");
  const first = game.play(M.element(1n, 1n), false);
  assert.deepEqual(first.remainder, game.a);
  assert.deepEqual(first.after, M.element(4n, -2n, 7n));
  const second = game.play(M.element(-2n, 1n), false);
  assert.deepEqual(second.remainder, M.element(-9n));
  assert.deepEqual(second.after, M.element(-1n, -1n, 9n));
  assert.equal(M.format(second.after, f, "cartesian"), "−1/6 − i√19/18");
});

test("an exceptional move can escape, and undo restores the same division", () => {
  const game = new M.Game(f, seed);
  const first = game.play(M.element(1n, 1n), false);
  for (const q of [-1n, 0n, 1n]) assert.throws(() => game.play(M.element(q), false));
  assert.throws(() => game.play(M.element(0n, 1n, 2n), true));
  assert.equal(game.moves.length, 1);
  const escaped = game.play(M.element(0n), true);
  assert.deepEqual(escaped.after, M.element(-1n, -1n, 2n));
  assert.equal(M.diskPosition(f, escaped.after), "outside");
  game.undo();
  assert.deepEqual(game.point, first.after);
  assert.deepEqual(game.play(M.element(-2n, 1n), false).remainder, M.element(-9n));
});

test("landing on a Gaussian integer wins immediately and undo reopens the run", () => {
  const field = M.fieldFor(-1n);
  const game = new M.Game(field, M.defaultSeed(field));
  assert.deepEqual(game.play(M.element(0n, 1n)).after, M.element(-1n, -1n));
  assert.ok(game.finished);
  assert.equal(game.moves.length, 1);
  assert.throws(() => game.play(game.point), /terminated/);
  game.undo();
  assert.equal(game.finished, false);
  assert.deepEqual(game.point, game.seed);
});

test("integral seeds are complete and exceptional quotients are allowed by default", () => {
  for (const z of [M.element(0n), M.element(1n), M.element(-2n, 3n)]) {
    const game = new M.Game(f, z);
    assert.ok(game.finished);
    assert.throws(() => game.play(M.element(2n)), /terminated/);
    assert.equal(game.moves.length, 0);
  }
  for (const u of [-1n, 0n, 1n]) {
    const game = new M.Game(f, M.element(2n * u - 1n, 0n, 2n));
    assert.deepEqual(game.play(M.element(u)).after, M.element(2n));
    assert.ok(game.finished);
  }
  const d = 10n ** 100n;
  assert.equal(new M.Game(f, M.element(d + 1n, 0n, d)).finished, false);
});

test("rational inputs, lattice tests and boundary decisions stay exact", () => {
  assert.deepEqual(M.parseCoordinates("−1.2", " 3 / 4 "), M.element(-24n, 15n, 20n));
  assert.deepEqual(M.parseCoordinates(".5", "+1.0"), M.element(1n, 2n, 2n));
  assert.throws(() => M.parseFraction("1/0"));
  assert.throws(() => M.parseFraction("1 + i"));
  const thin = M.fieldFor(-15n);
  assert.equal(M.coverPosition(thin, M.defaultSeed(thin)), "gap");
  assert.equal(M.coverPosition(thin, seed), "boundary");
  assert.equal(M.coverPosition(thin, M.element(-1n, -1n, 2n)), "boundary");
  // This point is on the unit circle and strictly inside the disk at 1.
  const gaussian = M.fieldFor(-1n);
  const shared = M.element(3n, 4n, 5n);
  assert.equal(M.diskPosition(gaussian, shared), "boundary");
  assert.equal(M.coverPosition(gaussian, shared), "inside");
  const d = 10n ** 400n;
  assert.equal(M.diskPosition(f, M.element(d + 1n, 0n, d)), "outside");
  assert.equal(M.diskPosition(f, M.element(d - 1n, 0n, d)), "inside");
  assert.equal(M.cartesian(f, M.element(d + 1n, 0n, d)).x, 1);
});

test("custom negative squarefree fields use the correct ring basis", async () => {
  for (const m of [-1n, -3n, -5n, -6n, -15n, -19n, -23n]) {
    assert.equal(await M.isNegativeSquarefree(m), true);
  }
  for (const m of [0n, 2n, -4n, -12n, -27n, -98n]) {
    assert.equal(await M.isNegativeSquarefree(m), false);
  }
  assert.deepEqual([M.fieldFor(-5n).trace, M.fieldFor(-5n).norm], [0n, 5n]);
  assert.deepEqual([f.trace, f.norm], [1n, 5n]);
  for (const m of [-5n, -6n, -10n, -13n, -15n, -19n, -43n, -163n]) {
    const field = M.fieldFor(m);
    assert.equal(M.coverPosition(field, M.defaultSeed(field)), "gap");
    for (const [u, v] of [[-2n, 0n], [0n, 1n], [1n, -1n]]) {
      const game = new M.Game(field, M.defaultSeed(field));
      for (let i = 0; i < 12; i++) {
        assert.equal(M.diskPosition(field, game.play(M.element(u, v), false).after), "inside");
      }
    }
  }
});

test("preview computes the exact next point without playing a move", () => {
  const game = new M.Game(f, seed);
  const q = M.element(1n, 1n);
  const preview = game.preview(q);
  assert.deepEqual(preview.after, M.element(4n, -2n, 7n));
  assert.throws(() => game.preview(M.element(0n), false));
  assert.equal(game.moves.length, 0);
  assert.deepEqual(game.point, seed);
  assert.deepEqual(game.play(q), preview);
  const next = game.preview(M.element(0n));
  assert.equal(game.moves.length, 1);
  assert.deepEqual(next, game.play(M.element(0n)));
  game.undo();
  assert.deepEqual(game.point, preview.after);
});

test("A pair sent by Beyond Euclid retains its exact numerator and denominator", () => {
  const a = M.element(-39n,6n), b = M.element(2n,14n);
  const g = new M.Game(f,M.divide(f,a,b),{a,b});
  assert.deepEqual(g.seed,M.element(-102n,279n,506n));
  const move = g.play(M.element(0n,1n));
  assert.deepEqual(move.dividend,a);
  assert.deepEqual(move.divisor,b);
  assert.deepEqual(move.remainder,M.subtract(M.multiply(f,b,move.q),a));
});
