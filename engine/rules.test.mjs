import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateRule } from './rules.mjs';

const facts = new Map([
  ['a', { value: 5, state: 'verified' }],
  ['b', { value: 7, state: 'assumed' }],
  ['p', { value: 7, state: 'planned' }],
  ['no', { value: false, state: 'verified' }],
  ['level', { value: 'master', state: 'verified' }],
  ['list', { value: ['ZZ'], state: 'verified' }],
]);
const ctx = { facts };
const run = (rule) => evaluateRule(rule, ctx);

// One rule for each outcome.
const MET = { fact: 'a', op: 'gte', value: 5 };
const NOT_MET = { fact: 'a', op: 'gte', value: 6 };
const UNKNOWN = { fact: 'c', op: 'gte', value: 1 };
const MET_ASSUMED = { fact: 'b', op: 'gte', value: 7 };
const NOT_MET_ASSUMED = { fact: 'b', op: 'gte', value: 8 };

test('a comparison is met, met on an assumption, or unknown', () => {
  assert.deepEqual(run(MET), { status: 'met', assumed: false, missing: [] });
  assert.deepEqual(run(MET_ASSUMED), { status: 'met', assumed: true, missing: [] });
  assert.deepEqual(run({ fact: 'p', op: 'gte', value: 7 }), { status: 'met', assumed: true, missing: [] });
  assert.deepEqual(run(UNKNOWN), { status: 'unknown', assumed: false, missing: ['c'] });
});

test('every operator compares as named', () => {
  const cases = [
    ['a', 'eq', 5, 'met'], ['a', 'eq', 6, 'not_met'],
    ['a', 'ne', 6, 'met'], ['a', 'ne', 5, 'not_met'],
    ['a', 'gt', 4, 'met'], ['a', 'gt', 5, 'not_met'],
    ['a', 'lt', 6, 'met'], ['a', 'lt', 5, 'not_met'],
    ['a', 'lte', 5, 'met'], ['a', 'lte', 4, 'not_met'],
    ['a', 'in', [1, 5], 'met'], ['a', 'in', [1, 2], 'not_met'],
    ['level', 'in', ['master', 'doctorate'], 'met'],
    ['no', 'eq', false, 'met'],
  ];
  for (const [fact, op, value, status] of cases) {
    assert.equal(run({ fact, op, value }).status, status, `${fact} ${op} ${value}`);
  }
});

test('exists answers for a missing fact instead of being unknown', () => {
  assert.deepEqual(run({ fact: 'c', op: 'exists' }), { status: 'not_met', assumed: false, missing: [] });
  assert.equal(run({ not: { fact: 'c', op: 'exists' } }).status, 'met');
  assert.equal(run({ fact: 'no', op: 'exists' }).status, 'met');
  assert.equal(run({ fact: 'b', op: 'exists' }).assumed, true);
});

test('all, any and not combine three values', () => {
  assert.equal(run({ all: [MET, MET] }).status, 'met');
  assert.equal(run({ all: [MET, UNKNOWN] }).status, 'unknown');
  assert.equal(run({ all: [NOT_MET, UNKNOWN] }).status, 'not_met');
  assert.equal(run({ any: [NOT_MET, UNKNOWN] }).status, 'unknown');
  assert.equal(run({ any: [MET, UNKNOWN] }).status, 'met');
  assert.equal(run({ any: [NOT_MET, NOT_MET] }).status, 'not_met');
  assert.equal(run({ not: MET }).status, 'not_met');
  assert.equal(run({ not: NOT_MET }).status, 'met');
  assert.deepEqual(run({ not: UNKNOWN }), { status: 'unknown', assumed: false, missing: ['c'] });
});

test('assumed is set only when the answer rests on an assumption', () => {
  assert.equal(run({ all: [MET, MET_ASSUMED] }).assumed, true);
  assert.equal(run({ any: [MET, MET_ASSUMED] }).assumed, false);
  assert.equal(run({ any: [NOT_MET, MET_ASSUMED] }).assumed, true);
  assert.equal(run({ all: [NOT_MET, MET_ASSUMED] }).assumed, false);
  assert.equal(run({ all: [NOT_MET, NOT_MET_ASSUMED] }).assumed, false);
  assert.equal(run({ any: [NOT_MET, NOT_MET_ASSUMED] }).assumed, true);
  assert.equal(run({ not: MET_ASSUMED }).assumed, true);
});

test('missing lists what would settle an unknown answer, once each', () => {
  const d = { fact: 'd', op: 'eq', value: 1 };
  assert.deepEqual(run({ all: [UNKNOWN, { any: [UNKNOWN, d] }] }).missing, ['c', 'd']);
  assert.deepEqual(run({ any: [MET, UNKNOWN] }).missing, []);
  assert.deepEqual(run({ all: [NOT_MET, UNKNOWN] }).missing, []);
});

test('a number known only as a minimum can meet a rule but never fail one', () => {
  const some = { facts: new Map([['y', { value: 2, state: 'verified', at_least: true }]]) };
  const check = (op, value) => evaluateRule({ fact: 'y', op, value }, some);
  assert.deepEqual(check('gte', 2), { status: 'met', assumed: false, missing: [] });
  assert.deepEqual(check('gte', 3), { status: 'unknown', assumed: false, missing: ['y'] });
  assert.equal(check('lte', 1).status, 'not_met');
  assert.equal(check('lte', 5).status, 'unknown');
  assert.equal(check('eq', 2).status, 'unknown');
});

test('a points rule compares the grid total', () => {
  const grid = (total, lines = [], assumed = false) =>
    ({ facts, scoreGrid: (id) => ({ id, total, max: 100, assumed, lines }) });
  const rule = { points: 'g', op: 'gte', value: 50 };
  const gap = [{ id: 'x', missing: ['c'] }, { id: 'y', missing: ['d', 'c'] }];

  assert.deepEqual(evaluateRule(rule, grid(60, [], true)), { status: 'met', assumed: true, missing: [] });
  assert.deepEqual(evaluateRule(rule, grid(40)), { status: 'not_met', assumed: false, missing: [] });
  // More points might still arrive, so below the mark is not yet a no.
  assert.deepEqual(evaluateRule(rule, grid(40, gap)), { status: 'unknown', assumed: false, missing: ['c', 'd'] });
  assert.deepEqual(evaluateRule(rule, grid(60, gap)), { status: 'met', assumed: false, missing: [] });
  // The same reasoning the other way round for an upper limit.
  const limit = { points: 'g', op: 'lte', value: 50 };
  assert.equal(evaluateRule(limit, grid(40, gap)).status, 'unknown');
  assert.equal(evaluateRule(limit, grid(60, gap)).status, 'not_met');
});

test('a rule the engine does not understand throws and is named', () => {
  assert.throws(() => run({ fact: 'a', op: 'approx', value: 5 }), /approx/);
  assert.throws(() => run({ fact: 'c', op: 'approx', value: 5 }), /approx/);
  assert.throws(() => run({ some: [MET] }), /some/);
  assert.throws(() => run({ all: [MET], any: [MET] }), /all.*any/);
  assert.throws(() => run({ all: [] }), /all/);
  assert.throws(() => run({ fact: 'a', op: 'eq' }), /value/);
  assert.throws(() => run({ fact: 'a', op: 'in', value: 5 }), /in.*list/);
  assert.throws(() => run({ points: 'g', op: 'exists' }), /exists/);
  assert.throws(() => run({ points: 'g', op: 'gte', value: 1 }), /scoreGrid/);
});

test('values that cannot be compared throw instead of quietly failing', () => {
  // As text "master" sorts after "doctorate", so ordering levels must not be allowed to pass.
  assert.throws(() => run({ fact: 'level', op: 'gte', value: 'doctorate' }), /level.*number/);
  assert.throws(() => run({ fact: 'a', op: 'gte', value: '5' }), /a.*number/);
  assert.throws(() => run({ fact: 'list', op: 'eq', value: 'ZZ' }), /list.*single value/);
});
