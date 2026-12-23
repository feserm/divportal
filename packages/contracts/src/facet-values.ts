// Facet values in the address (DivPortal ADR-0005, section 2; shared since ADR-0009 by brapi.core and
// brapi.phenotyping). `Facets` of ui-kit accepts only
// `[A-Za-z0-9._:@/+-]{1,100}`, and BrAPI DbIds and study types are free strings (`plant phenotyping protocol`). A value
// that fits is written as it is; any other as `b64:` plus its base64url form. Runs on the server and in the browser
// (the pages build links with it), so no `Buffer`.

const PLAIN_VALUE = /^[A-Za-z0-9._:@/+-]{1,100}$/;
const B64 = 'b64:';

function toBase64url(raw: string): string {
  let binary = '';
  for (const byte of new TextEncoder().encode(raw)) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function fromBase64url(body: string): string | undefined {
  try {
    const binary = atob(body.replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
}

/**
 * A raw value as it goes into the address: as it is when it fits, else `b64:` plus its base64url form. `undefined`
 * when even that is longer than 100 characters: such a value cannot be selected.
 */
export function encodeValue(raw: string): string | undefined {
  if (PLAIN_VALUE.test(raw) && !raw.startsWith(B64)) return raw;
  const encoded = B64 + toBase64url(raw);
  return encoded.length <= 100 ? encoded : undefined;
}

/** The raw value of an address value, or `undefined` when it is not one `encodeValue` could have written. */
export function decodeValue(value: string): string | undefined {
  if (!value.startsWith(B64)) return PLAIN_VALUE.test(value) ? value : undefined;
  const body = value.slice(B64.length);
  if (!/^[A-Za-z0-9_-]+$/.test(body)) return undefined;
  const raw = fromBase64url(body);
  return raw !== undefined && encodeValue(raw) === value ? raw : undefined;
}

/** The address of a list filtered by one facet value (`/studies?f.location=…`), or the bare list when it cannot be. */
export function filteredPath(path: string, facet: string, raw: string): string {
  const value = encodeValue(raw);
  return value === undefined
    ? path
    : `${path}?${new URLSearchParams({ [`f.${facet}`]: value }).toString()}`;
}
