import { describe, expect, it } from 'vitest';
import { fieldsOf, merged, problemsOf } from './widget-settings.ts';

// What `z.toJSONSchema(…, { io: 'input' })` writes for a widget's configuration: `service` and `category` are not
// fields the form knows (they were a filter of the upstream project's domain widgets, DivPortal ADR-0002), so it leaves them to the widget.
const trends = {
  type: 'object',
  properties: {
    service: { anyOf: [{ type: 'string', format: 'uuid' }, { type: 'null' }] },
    range: { type: 'string', enum: ['3m', '6m', '1y', '2y', 'all'], default: '1y' },
    category: { type: 'string', maxLength: 100, default: 'all' },
    hidden: { type: 'array', maxItems: 20, items: { type: 'string', pattern: '^[0-9a-f]{12}$' } },
    showTable: { type: 'boolean', default: false },
    layout: { type: 'string', enum: ['compact', 'wide'] },
    limit: { type: 'integer', minimum: 1 },
  },
} as const;

describe('merged', () => {
  const fields = fieldsOf(trends);
  it('replaces the fields the form draws and keeps every other key exactly', () => {
    const config = { service: null, range: '1y', hidden: ['0123456789ab'], extra: { n: 1 } };
    expect(merged(config, { range: '3m', service: 'ignored' }, fields)).toEqual({
      service: null,
      range: '3m',
      hidden: ['0123456789ab'],
      extra: { n: 1 },
    });
  });
});

describe('problemsOf', () => {
  it.each<[string, Record<string, unknown>, string[]]>([
    ['a valid configuration', { service: null, range: '1y', category: 'all', hidden: [] }, []],
    ['a service that is an id', { service: 'c0ffee00-0000-4000-8000-000000000000' }, []],
    ['a range outside the values', { range: '5y' }, ['range']],
    ['a service that is a number', { service: 5 }, ['service']],
    ['a category that is too long', { category: 'x'.repeat(101) }, ['category']],
    ['a list that is too long', { hidden: Array(21).fill('0123456789ab') }, ['hidden']],
    ['a short id that is not hex', { hidden: ['zz'] }, ['hidden']],
  ])('%s', (_name, config, names) => {
    expect([...problemsOf(trends, config).keys()]).toEqual(names);
  });
});
