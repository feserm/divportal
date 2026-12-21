import { describe, expect, it } from 'vitest';
import { withLegend } from './chart-image.ts';

describe('withLegend', () => {
  const entries = [
    { name: 'Visits <all>', color: '#2a78d6', marker: 'circle' as const, line: 'solid' as const },
    { name: 'Users', color: '#eb6834', marker: 'rect' as const, line: 'dashed' as const },
  ];

  it('puts the legend under the chart, escaped, and grows the picture by its height', () => {
    const out = withLegend('<svg viewBox="0 0 10 5"><g/></svg>', 300, 150, '#fff', '#111', entries);
    expect(out.height).toBeGreaterThan(150);
    expect(out.svg).toContain(`height="${out.height}"`);
    expect(out.svg).toContain('Visits &#60;all&#62;');
    expect(out.svg).not.toContain('<all>');
    expect(out.svg).toContain('stroke-dasharray="5 3"');
    expect(out.svg.match(/xmlns=/g)?.length).toBe(2);
  });
});
