import { getFact } from '../../../../facts.mjs';

/** Sets `zz.language.level` from the first language test, keeping the state of that entry. */
export default function resolve(facts) {
  const [first] = getFact(facts, 'profile.languages').value ?? [];
  if (first?.scores?.overall === undefined) return facts;
  return new Map(facts).set('zz.language.level', {
    value: first.scores.overall,
    state: first.state ?? 'verified',
  });
}
