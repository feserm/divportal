// Quirk flags: documented deviations of one BrAPI server from BrAPI 2.1, handled here and nowhere else (CLAUDE.md,
// BrAPI rule 3; DivPortal ADR-0004, section 10). Each flag is a setting `quirks.<name>`, off by default, listed in the
// README with the server and version it was seen on, and has a test that fails without it. Code asks
// `quirksOf(settings).enabled(name)`; nothing reads the server's name.
//
// M2 ships none: MIRA 0.6.0 keeps to the specification for the calls it offers. Add one only with the maintainer's
// approval, in this form:
//
//   {
//     name: 'serverinfoDataTypes',
//     description: 'Reads `dataTypes` of /serverinfo as `contentTypes` (seen on <server> <version>; BrAPI 2.1 says contentTypes).',
//   },

export interface Quirk {
  /** camelCase; the key under `quirks` in the settings. */
  name: string;
  /** The deviation, the server and version it was seen on, and the BrAPI 2.1 behaviour it replaces. */
  description: string;
}

export const QUIRKS: readonly Quirk[] = [];

export type QuirkName = (typeof QUIRKS)[number]['name'];

export function quirksOf(settings: { quirks: Record<string, boolean> }) {
  return {
    enabled: (name: QuirkName): boolean => settings.quirks[name] === true,
  };
}
