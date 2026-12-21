import assert from 'node:assert/strict';
import { computeStreaks } from './fetch.mjs';

const d = (counts) => counts.map((count, i) => ({ date: `2026-01-${String(i + 1).padStart(2, '0')}`, count }));

// a trailing empty day (today) must not break the current streak
let s = computeStreaks(d([0, 1, 1, 0, 2, 3, 0]));
assert.deepEqual(s.current, { days: 2, start: '2026-01-05', end: '2026-01-06' });
assert.deepEqual(s.longest, { days: 2, start: '2026-01-02', end: '2026-01-03' });

// an empty day before today does break it
s = computeStreaks(d([1, 1, 1, 0, 0, 4]));
assert.equal(s.current.days, 1);
assert.equal(s.longest.days, 3);

// no contributions at all
s = computeStreaks(d([0, 0, 0]));
assert.equal(s.current.days, 0);
assert.equal(s.current.start, null);
assert.equal(s.longest.start, null);
console.log('streak tests ok');
