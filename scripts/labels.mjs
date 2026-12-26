/**
 * Names facts in words a person understands. "ca.language.first.clb_min" means nothing to a reader.
 *
 * A country names its own facts under `fact_labels` in country.yml. These are the ones every
 * country shares. A label covers everything below it, so `ca.language.first` also names
 * `ca.language.first.clb.speaking`, and the longest match wins.
 */

export const FACT_LABELS = {
  'person.age': 'your date of birth',
  'person.citizenships': 'your citizenships',
  'person.residence': 'the country you live in',
  'person.marital_status': 'your marital status',
  'person.partner_accompanying': 'whether a partner is moving with you',
  'person.family_size': 'the size of your family',
  'person.authorised_to_work_in': 'the countries where you may work',
  education: 'your education',
  'experience.years': 'your years of work',
  funds: 'your savings',
  'partner.education': "your partner's education",
};

/**
 * @param {string} path
 * @param {Record<string, string>} labels
 * @returns {string|undefined}
 */
export function labelOf(path, labels) {
  const parts = path.split('.');
  while (parts.length) {
    const label = labels[parts.join('.')];
    if (label) return label;
    parts.pop();
  }
  return undefined;
}

/** Every fact the rules and grids of a route read. */
export function factsRead(node) {
  if (node === null || typeof node !== 'object') return [];
  const own = [node.fact, node.input, ...(Array.isArray(node.inputs) ? node.inputs : [])].filter((path) => typeof path === 'string');
  return [...new Set([...own, ...Object.values(node).flatMap(factsRead)])];
}
