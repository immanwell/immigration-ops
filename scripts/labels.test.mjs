import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FACT_LABELS, factsRead, labelOf } from './labels.mjs';

test('the closest label wins, and covers what is below it', () => {
  const labels = { 'zz.work': 'your work', 'zz.work.abroad': 'your work abroad' };
  assert.equal(labelOf('zz.work.years', labels), 'your work');
  assert.equal(labelOf('zz.work.abroad.years', labels), 'your work abroad');
  assert.equal(labelOf('zz.workshop', labels), undefined);
  assert.equal(labelOf('education.highest_level', FACT_LABELS), 'your education');
});

test('every fact in a rule or a grid is found, however deep', () => {
  const rule = { all: [{ fact: 'a.b' }, { not: { any: [{ fact: 'c.d' }, { points: 'grid' }] } }] };
  const grid = { factors: [{ input: 'e.f', factors: [{ rows: { input: 'g.h' }, cols: { inputs: ['a.b', 'k.l'] }, when: { fact: 'i.j' } }] }] };
  assert.deepEqual(factsRead([rule, grid]).sort(), ['a.b', 'c.d', 'e.f', 'g.h', 'i.j', 'k.l']);
});
