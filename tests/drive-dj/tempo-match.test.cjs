const test = require('node:test');
const assert = require('node:assert/strict');
const { context, plain } = require('./source.cjs');
const { matchCandidateTempo } = context(['matchCandidateTempo']);
const within = (bpm, mode, min = 145, max = 155, reference = 150) =>
  plain(matchCandidateTempo(bpm, min, max, reference, mode));

test('normal, double-time, and combined DJ tempo filters', () => {
  assert.equal(within(75, 'normal'), null);
  assert.deepEqual(within(75, 'double'), { bpm: 150, doubled: true });
  assert.deepEqual(within(75, 'both'), { bpm: 150, doubled: true });
  assert.deepEqual(within(150, 'both'), { bpm: 150, doubled: false });
  assert.equal(within(150, 'double'), null);
});

test('overlapping candidates resolve to one tempo, preferring normal on a tie', () => {
  assert.deepEqual(within(80, 'both', 60, 180, 140), { bpm: 160, doubled: true });
  assert.deepEqual(within(80, 'both', 60, 180, 120), { bpm: 80, doubled: false });
});

test('invalid BPM and out-of-range doubled BPM cannot match', () => {
  assert.equal(within(0, 'both', 0, 300), null);
  assert.equal(within(NaN, 'both'), null);
  assert.equal(within(160, 'double', 300, 400, 320), null);
  assert.deepEqual(within(150, 'double', 300, 300, 300), { bpm: 300, doubled: true });
});

