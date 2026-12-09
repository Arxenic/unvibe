import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanFunctions, functionAt, lineLabel } from '../web/lessonview.js';

const fn = (o) => ({ name: 'f', startLine: 1, endLine: 5, purpose: 'Does a thing.', inputs: [], returns: '', sideEffects: '', calledBy: [], ...o });

test('cleanFunctions: old lessons without functions give []', () => {
  assert.deepEqual(cleanFunctions(undefined, 1, 10), []);
  assert.deepEqual(cleanFunctions('nope', 1, 10), []);
});

test('cleanFunctions: clamps ranges to the lesson and drops ones outside it', () => {
  const out = cleanFunctions([fn({ name: 'a', startLine: 0, endLine: 99 }), fn({ name: 'b', startLine: 50, endLine: 60 })], 10, 20);
  assert.equal(out.length, 1);
  assert.deepEqual([out[0].startLine, out[0].endLine], [10, 20]);
});

test('cleanFunctions: drops entries with no name, no purpose or bad lines; trims text', () => {
  const out = cleanFunctions([fn({ name: '' }), fn({ purpose: '  ' }), fn({ startLine: 'x' }), null, fn({ name: '  ok  ', inputs: ['  a  ', '', 5] })], 1, 10);
  assert.equal(out.length, 1);
  assert.equal(out[0].name, 'ok');
  assert.deepEqual(out[0].inputs, ['a']);
});

test('cleanFunctions: caps the list at 40', () => {
  const many = Array.from({ length: 60 }, (_, i) => fn({ name: 'f' + i, startLine: 1, endLine: 2 }));
  assert.equal(cleanFunctions(many, 1, 10).length, 40);
});

test('functionAt: picks the innermost function, null outside', () => {
  const fns = [fn({ name: 'outer', startLine: 1, endLine: 30 }), fn({ name: 'inner', startLine: 10, endLine: 15 })];
  assert.equal(functionAt(fns, 12).name, 'inner');
  assert.equal(functionAt(fns, 20).name, 'outer');
  assert.equal(functionAt(fns, 31), null);
  assert.equal(functionAt(undefined, 3), null);
});

test('lineLabel', () => {
  assert.equal(lineLabel(4, 4), 'line 4');
  assert.equal(lineLabel(4, 9), 'lines 4–9');
});
