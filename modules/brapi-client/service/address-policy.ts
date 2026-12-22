// Which BrAPI server addresses the client may connect to (DivPortal ADR-0004, section 9). The base URL is set by an
// Admin, and every request carries the shared token to it, so the server must not be pointed into the internal network
// by accident or on purpose. Public addresses are fine. Loopback, private, link-local and unique-local addresses are
// allowed only for hosts the deployment lists in `BRAPI_PRIVATE_HOSTS` (an environment variable, not a setting: an
// operator in the browser cannot widen it). Metadata addresses are never allowed. `http` is allowed only for a listed
// host that resolves to loopback (brapi-mock in development and E2E), never for a real server.
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { classifyAddress, hostOf, type PinnedTarget } from '@divportal/integrations';
import { BrapiError } from './errors.ts';

export const PRIVATE_HOSTS_ENV = 'BRAPI_PRIVATE_HOSTS';

export interface AddressPolicy {
  /** Whether an address of `host` that is not public may be connected to. */
  allowsPrivate(host: string, address: string): boolean;
  /** For messages: whether the deployment lists anything. */
  readonly listed: boolean;
}

export type Resolve = (host: string) => Promise<string[]>;

export const systemResolve: Resolve = async (host) =>
  (await lookup(host, { all: true, verbatim: true })).map((entry) => entry.address);

/**
 * Reads `BRAPI_PRIVATE_HOSTS`: host names, IP addresses or CIDR ranges, comma-separated. Throws with the entry
 * that cannot be read, so a typo stops the start instead of silently allowing nothing (or everything).
 */
export function parsePrivateHosts(value: string | undefined): AddressPolicy {
  const names = new Set<string>();
  const ranges = new BlockList();
  let listed = false;
  for (const raw of (value ?? '').split(',')) {
    const entry = raw.trim().toLowerCase();
    if (entry === '') continue;
    listed = true;
    const [address, bits] = entry.split('/');
    const family = isIP(address!);
    if (family !== 0) {
      const type = family === 4 ? 'ipv4' : 'ipv6';
      if (bits === undefined) ranges.addAddress(address!, type);
      else {
        const prefix = Number(bits);
        if (!/^\d+$/.test(bits) || prefix > (family === 4 ? 32 : 128))
          throw new Error(`${PRIVATE_HOSTS_ENV}: "${raw.trim()}" is not a valid CIDR range`);
        ranges.addSubnet(address!, prefix, type);
      }
    } else if (/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/.test(entry)) {
      names.add(entry);
    } else {
      throw new Error(`${PRIVATE_HOSTS_ENV}: "${raw.trim()}" is not a host name, address or range`);
    }
  }
  return {
    listed,
    allowsPrivate(host, address) {
      if (names.has(host.toLowerCase())) return true;
      const family = isIP(address);
      return family !== 0 && ranges.check(address, family === 4 ? 'ipv4' : 'ipv6');
    },
  };
}

const LOOPBACK = (address: string) => classifyAddress(address) === 'loopback';

/**
 * Resolves the host of `url` once and checks every address. Returns the target to connect to (the first address),
 * or throws `address-refused` (scheme or address not allowed) or `network` (the name does not resolve).
 */
export async function checkTarget(
  url: URL,
  policy: AddressPolicy,
  resolve: Resolve,
): Promise<PinnedTarget> {
  if (url.username || url.password) throw new BrapiError('address-refused');
  if (url.protocol !== 'https:' && url.protocol !== 'http:')
    throw new BrapiError('address-refused');
  const host = hostOf(url);
  let addresses: string[];
  if (isIP(host) !== 0) addresses = [host];
  else {
    try {
      addresses = await resolve(host);
    } catch {
      throw new BrapiError('network');
    }
  }
  if (addresses.length === 0) throw new BrapiError('network');
  for (const address of addresses) {
    const reason = classifyAddress(address);
    if (reason === null) continue;
    if (reason === 'metadata' || !policy.allowsPrivate(host, address))
      throw new BrapiError('address-refused');
  }
  if (
    url.protocol === 'http:' &&
    !addresses.every((address) => LOOPBACK(address) && policy.allowsPrivate(host, address))
  )
    throw new BrapiError('address-refused');
  return { url, address: addresses[0]! };
}
