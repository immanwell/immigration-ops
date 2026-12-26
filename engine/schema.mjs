/** Checks data against the JSON Schemas in schema/, and says what is wrong in plain words. */

import { readFileSync } from 'node:fs';
import Ajv from 'ajv/dist/2020.js';
import { parseDate } from './facts.mjs';

const ajv = new Ajv({ allErrors: true, verbose: true, discriminator: true, strictTypes: false });
ajv.addFormat('iso-date', (text) => {
  try {
    return Boolean(parseDate(text, ''));
  } catch {
    return false;
  }
});
ajv.addFormat('country-code', /^[A-Z]{2}$/);
ajv.addFormat('currency-code', /^[A-Z]{3}$/);
for (const name of ['route', 'points', 'country', 'fixture', 'shared', 'draws', 'profile']) {
  ajv.addSchema(JSON.parse(readFileSync(new URL(`./schema/${name}.schema.json`, import.meta.url), 'utf8')));
}

const FORMATS = {
  'iso-date': 'a real date as YYYY-MM-DD',
  'country-code': 'a two-letter country code in capitals, such as CA',
  'currency-code': 'a three-letter currency code in capitals, such as CAD',
};

/**
 * One readable line per schema error.
 * @param {string} schema
 * @param {unknown} data
 * @param {string} file named at the start of each line
 * @returns {string[]}
 */
export function schemaErrors(schema, data, file) {
  const check = ajv.getSchema(schema);
  if (check(data)) return [];
  const lines = check.errors
    // An "exactly one of" failure also reports each option it tried. "if" repeats "then", and
    // "propertyNames" repeats what is wrong with the name.
    .filter((e) => !['if', 'propertyNames'].includes(e.keyword) && !/\/oneOf\/\d+\/required$/.test(e.schemaPath))
    .map(({ instancePath, keyword, message, params, data: value }) => {
      const where = instancePath.slice(1) || '(top level)';
      if (keyword === 'additionalProperties') return `${where} has an unknown field "${params.additionalProperty}"`;
      if (keyword === 'enum') return `${where} must be one of ${params.allowedValues.join(', ')}, got ${JSON.stringify(value)}`;
      if (keyword === 'format') return `${where} must be ${FORMATS[params.format]}`;
      if (keyword === 'discriminator') return `${where} has an unknown kind ${JSON.stringify(params.tagValue)}`;
      if (keyword === 'oneOf') return `${where} must have exactly one of ${oneOfOptions(instancePath)}`;
      if (keyword === 'not') return `${where} can have max or below, not both`;
      if (keyword === 'type') return `${where} ${message}, got ${JSON.stringify(value)}`;
      return `${where} ${message}`;
    });
  return [...new Set(lines)].map((line) => `${file}: ${line}`);
}

/** The places where a schema offers a choice of fields. */
function oneOfOptions(path) {
  if (/\/(rule|when|not|all\/\d+|any\/\d+)$/.test(path)) return 'all, any, not, fact with op, points with op';
  return /^\/levers\//.test(path) ? 'set, add, raise_to' : 'input, inputs';
}
