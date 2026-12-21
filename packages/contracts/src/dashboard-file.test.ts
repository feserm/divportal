import { describe, expect, it } from 'vitest';
import {
  DASHBOARD_FILE_FORMAT,
  dashboardFile,
  MAX_DASHBOARD_FILE_BYTES,
  readDashboardFile,
} from './dashboard-file.ts';

const item = {
  id: 'abcd',
  widget: 'analysis.gwas.trends',
  x: 4,
  y: 3,
  w: 8,
  h: 5,
  config: { range: '1y', category: 'all' },
};

describe('dashboardFile', () => {
  it('writes the format, the version and the known keys of each tile only, in a fixed order', () => {
    const extra = { ...item, secret: 'not exported' } as typeof item;
    const file = dashboardFile([extra]);
    expect(file).toEqual({ format: DASHBOARD_FILE_FORMAT, version: 1, items: [item] });
    expect(JSON.stringify(file)).not.toContain('not exported');
    expect(Object.keys(file.items[0]!)).toEqual(['id', 'widget', 'x', 'y', 'w', 'h', 'config']);
  });

  it('is read back as the same file', () => {
    const file = dashboardFile([item]);
    expect(readDashboardFile(JSON.stringify(file))).toEqual({ ok: true, file });
  });
});

describe('readDashboardFile', () => {
  const good = { format: DASHBOARD_FILE_FORMAT, version: 1, items: [] };
  it.each([
    ['not JSON', '{nope', 'not-json'],
    ['another format', JSON.stringify({ ...good, format: 'other' }), 'not-dashboard'],
    ['a newer version', JSON.stringify({ ...good, version: 2 }), 'newer-version'],
    ['too large', ' '.repeat(MAX_DASHBOARD_FILE_BYTES + 1), 'too-large'],
  ])('refuses %s', (_name, text, reason) => {
    expect(readDashboardFile(text)).toEqual({ ok: false, reason });
  });
});
