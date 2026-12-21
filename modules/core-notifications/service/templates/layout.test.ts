import { describe, expect, it } from 'vitest';
import { BRANDING } from '../../test/template-fixtures.ts';
import { renderLayout } from './layout.ts';

describe('renderLayout', () => {
  it('shows no link for an address that is not http, https or mailto', () => {
    const { text, html } = renderLayout(
      { subject: 's', blocks: [{ kind: 'action', label: 'Go', url: 'javascript:alert(1)' }] },
      { ...BRANDING, imprintUrl: 'javascript:alert(2)', logoUrl: 'data:image/png;base64,AAAA' },
      'en',
    );
    expect(html).not.toMatch(/javascript:|data:image/);
    expect(text).not.toMatch(/javascript:|data:image/);
    expect(html).not.toContain('<img');
  });

  it('cleans a hostile instance name and subject: one line, no bidi mark, no markup', () => {
    const hostile = '<script>x</script>\r\nBcc: a@example.org\u202E';
    const { subject, text, html } = renderLayout(
      { subject: hostile, blocks: [{ kind: 'text', text: 'hi' }] },
      { ...BRANDING, instanceName: hostile, logoUrl: null },
      'en',
    );
    expect(subject).not.toMatch(/[\r\n\u202E]/);
    expect(text).not.toContain('\u202E');
    expect(html).not.toContain('<script');
    expect(html).toContain('&lt;script&gt;');
  });
});
