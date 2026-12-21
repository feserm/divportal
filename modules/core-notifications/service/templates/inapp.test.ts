// The inbox form of a template's content: the same blocks as the mail, as plain text, cleaned and capped.
import { describe, expect, it } from 'vitest';
import { inAppFromContent } from './layout.ts';

describe('inAppFromContent', () => {
  it('cleans hostile text: no line break in the title, no bidi mark, no control character', () => {
    const item = inAppFromContent({
      subject: 's',
      heading: 'Evil\r\nTitle‮gnp.exe\u0000',
      blocks: [{ kind: 'text', text: 'ab‮cd\u0007ef\nline two' }],
    });
    expect(item.title).toBe('Evil Titlegnp.exe');
    expect(item.text).toBe('abcdef\nline two');
  });

  it.each(['javascript:alert(1)', 'data:text/html,hi', 'ftp://example.org/x', 'not a url', ''])(
    'drops the link %j',
    (url) => {
      expect(
        inAppFromContent({ subject: 's', blocks: [{ kind: 'action', label: 'Go', url }] }).link,
      ).toBeNull();
    },
  );
});
