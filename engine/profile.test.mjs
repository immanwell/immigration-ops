import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { convert, prepareProfile, validateProfile } from './profile.mjs';

const template = () => parse(readFileSync(new URL('../templates/profile.example.yml', import.meta.url), 'utf8'));
const errorsAfter = (change) => {
  const profile = template();
  change(profile);
  return validateProfile(profile);
};
const onlyError = (change) => {
  const errors = errorsAfter(change);
  assert.equal(errors.length, 1, errors.join('\n'));
  return errors[0];
};

test('the template is a valid profile', () => {
  assert.deepEqual(validateProfile(template()), []);
});

test('a value of the wrong type is named with its field', () => {
  assert.match(onlyError((p) => { p.languages[0].scores.listening = '7'; }), /languages\/0\/scores\/listening.*"7"/);
  assert.match(onlyError((p) => { p.person.date_of_birth = 19940812; }), /person\/date_of_birth.*19940812/);
  assert.match(onlyError((p) => { p.person.date_of_birth = '1994-02-30'; }), /person\/date_of_birth.*real date/);
  assert.match(onlyError((p) => { p.experience[0].occupation.CA = 22220; }), /experience\/0\/occupation\/CA.*22220/);
  assert.match(onlyError((p) => { p.person.residence = 'Kenya'; }), /person\/residence.*two-letter/);
});

test('a misspelt field is caught, so it cannot be quietly ignored', () => {
  assert.match(onlyError((p) => { p.experience[0].self_employd = true; }), /experience\/0.*self_employd/);
  assert.match(onlyError((p) => { p.nomination = []; }), /nomination/);
});

test('an end date and a completion date have to be answered, with null for not yet', () => {
  assert.match(onlyError((p) => { delete p.experience[0].end; }), /experience\/0.*end/);
  assert.match(onlyError((p) => { delete p.education[0].completed; }), /education\/0.*completed/);
  assert.deepEqual(errorsAfter((p) => { p.education[0].completed = null; }), []);
});

test('an empty file is refused in words', () => {
  assert.deepEqual(validateProfile(null), ['profile: is empty']);
  assert.deepEqual(validateProfile({}), []);
});

test('amounts are converted with the rates in the profile', () => {
  const rates = { home_currency: 'KES', fx: { CAD: 100, EUR: 150 } };
  assert.equal(convert(990, 'CAD', 'KES', rates), 99000);
  assert.equal(convert(15000, 'KES', 'CAD', rates), 150);
  assert.equal(convert(300, 'CAD', 'EUR', rates), 200);
  assert.equal(convert(5, 'CAD', 'CAD'), 5);
  assert.equal(convert(5, 'USD', 'KES', rates), null);
  assert.equal(convert(5, 'CAD', 'KES'), null);
});

test('funds gain the currencies there is a rate for, and keep an amount already given', () => {
  const rates = { home_currency: 'KES', fx: { CAD: 100 } };
  const funds = { amount: 2000000, currency: 'KES' };
  assert.deepEqual(prepareProfile({ funds, preferences: rates }).funds.equivalents, { CAD: 20000 });
  assert.deepEqual(prepareProfile({ funds: { ...funds, equivalents: { CAD: 19000 } }, preferences: rates }).funds.equivalents, { CAD: 19000 });
  assert.equal(prepareProfile({ funds }).funds.equivalents, undefined);
  assert.equal(funds.equivalents, undefined);
});
