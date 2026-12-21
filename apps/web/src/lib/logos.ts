// Which logo the header draws for each theme. DivPortal ships no logo of its own (CLAUDE.md rule 9): until an operator
// uploads one (a file in the blob store, named by its hash), the header shows the instance name alone. The dark logo
// falls back to the operator's light logo, so an instance that uploaded only one logo shows it in both themes.
export interface LogoSettings {
  light: string | null;
  dark: string | null;
}

export interface LogoSources {
  /** The address of the logo for light themes, or null while none is uploaded. */
  light: string | null;
  /** The address of the logo for dark themes, or null while none is uploaded. */
  dark: string | null;
  /** Whether the instance has uploaded any logo. */
  custom: boolean;
}

/**
 * @param logos the hashes from the branding settings (`null` where none is set)
 * @param file the address of an uploaded file, from its hash
 */
export function logoSources(logos: LogoSettings, file: (hash: string) => string): LogoSources {
  const light = logos.light ? file(logos.light) : null;
  return {
    light,
    dark: logos.dark ? file(logos.dark) : light,
    custom: Boolean(logos.light ?? logos.dark),
  };
}
