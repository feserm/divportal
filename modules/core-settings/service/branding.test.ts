import { describe, expect, it } from 'vitest';
import { useSettings } from '../test/harness.ts';

const harness = useSettings();
const HASH = 'a'.repeat(64);

async function setup(options: Parameters<typeof harness.start>[0] = {}) {
  const started = await harness.start(options);
  const admin = await started.actorOf('admin');
  /** Saves `branding` as the whole settings of core.settings (a save replaces the object). */
  const save = async (branding: Record<string, unknown>, version?: number) => {
    const current = await started.settings.settings.get(admin, 'core.settings');
    return started.settings.settings.update(admin, 'core.settings', {
      version: version ?? current.version,
      values: { ...(current.values as object), branding },
    });
  };
  return { ...started, admin, save };
}

describe('the effective branding', () => {
  it('shows what an administrator saved, and falls back where a value is not set', async () => {
    const { settings, save } = await setup();
    await save({
      productName: 'Registry',
      instanceName: 'Barley Explorer',
      mailFrom: 'registry@example.org',
      contactEmail: 'help@example.org',
      imprintUrl: 'https://example.org/imprint',
      logos: { light: HASH },
      legal: { terms: '# Terms', privacy: '   ', imprint: 'Us' },
    });
    expect(await settings.getBranding()).toEqual({
      productName: 'Registry',
      instanceName: 'Barley Explorer',
      mailFrom: 'registry@example.org',
      contactEmail: 'help@example.org',
      imprintUrl: 'https://example.org/imprint',
      logos: { light: HASH, dark: null },
      legalPages: ['terms', 'imprint'],
      colors: { light: {}, dark: {} },
      themeVersion: null,
    });
    await save({ productName: 'Registry' });
    expect(await settings.getBranding()).toMatchObject({
      instanceName: 'Registry',
      mailFrom: 'no-reply@localhost',
      legalPages: [],
    });
  });
});

describe('legal pages', () => {
  it('renders Markdown to sanitised HTML, and has nothing for a page without a text', async () => {
    const { branding, save } = await setup().then((s) => ({
      branding: s.settings.branding,
      save: s.save,
    }));
    expect(await branding.legal('terms')).toBeUndefined();
    await save({
      legal: {
        terms:
          '# Terms\n\nUse **at your own risk**, see [us](https://example.org).\n\n<script>alert(1)</script>\n\n[x](javascript:alert(1))',
        privacy: '   ',
      },
    });
    const document = await branding.legal('terms');
    expect(document).toMatchObject({ page: 'terms', title: 'Terms of use' });
    expect(document!.html).toContain('<h1>Terms</h1>');
    expect(document!.html).toContain('<strong>at your own risk</strong>');
    expect(document!.html).toContain('href="https://example.org"');
    expect(document!.html).not.toMatch(/<script|href="javascript/i);
    expect(await branding.legal('privacy')).toBeUndefined();
  });

  it('survives text that is hostile to a parser', async () => {
    const { settings, save } = await setup();
    const hostile = [
      '[',
      '](',
      '**',
      '`'.repeat(500),
      '*'.repeat(500),
      '[a](b'.repeat(200),
      '> '.repeat(300),
      '#'.repeat(40),
    ].join('\n');
    await save({ legal: { imprint: hostile } });
    const started = Date.now();
    const document = await settings.branding.legal('imprint');
    expect(document!.html).not.toMatch(/<script/i);
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});
