// The capability registry (DivPortal ADR-0003, sections 2 and 3): which BrAPI calls the server offers,
// as the latest answer of a capability source says. The kernel declares the registry
// `kernel.capabilitySource`; one module contributes the source (`brapi.client` from M2, a test fixture
// before that). Without a source, or before it has answered, no call is offered: gating fails closed.
import type { BrapiCall } from '@divportal/contracts/brapi';
import { z } from 'zod';
import type { Logger } from './logger.ts';

export const CAPABILITY_SOURCE_REGISTRY = 'kernel.capabilitySource';

/** One entry of `calls` in a `/serverinfo` answer, as the server wrote it. */
export interface ServerCall {
  service: string;
  methods: readonly string[];
  /** Absent or empty: the server does not say, and the call counts for any version. */
  versions?: readonly string[];
}

/** What a source answers: the calls of the server, when they were read and where from. */
export interface CapabilityAnswer {
  calls: readonly ServerCall[];
  /** When the server was asked. */
  takenAt: Date;
  /** For people: `static`, or the address of the server. Never a token. */
  source: string;
}

export interface CapabilitySource {
  /** The latest answer, or `undefined` while there is none. */
  read(): Promise<CapabilityAnswer | undefined>;
}

export const capabilitySourceEntrySchema = z.strictObject({
  read: z.custom<CapabilitySource['read']>(
    (value) => typeof value === 'function',
    'expected a function',
  ),
});

/** An answer of a source, with the calls it offers worked out. */
export interface CapabilitySnapshot extends CapabilityAnswer {
  /** Keys of the offered calls, normalised (see `normaliseService`). */
  readonly offered: ReadonlySet<string>;
}

/**
 * The server's spelling of a service, made comparable: slashes at either end and a `brapi/v2/` prefix
 * go, and every path parameter becomes `{}`, so only its position counts (`{studyDbId}` matches `{id}`).
 * The rest compares exactly. Nothing here looks at which server answered (BrAPI rule 3).
 */
export function normaliseService(service: string): string {
  return service
    .trim()
    .replace(/^\/+|\/+$/g, '')
    .replace(/^brapi\/v2\//, '')
    .replace(/\{[^/{}]*\}/g, '{}');
}

const keyOf = (method: string, service: string) =>
  `${method.toUpperCase()} ${normaliseService(service)}`;

/** A call counts for any `2.x` version, and when the server names no version at all (maintainer, 2026-12-21). */
const versionCounts = (versions: readonly string[] | undefined) =>
  versions === undefined ||
  versions.length === 0 ||
  versions.some((version) => /^v?2(\.|$)/.test(version.trim()));

/** The offered calls of a `/serverinfo` answer. Entries for the same service (one per version or method) merge. */
export function offeredCalls(calls: readonly ServerCall[]): Set<string> {
  const offered = new Set<string>();
  for (const call of calls) {
    if (typeof call.service !== 'string' || !Array.isArray(call.methods)) continue;
    if (!versionCounts(call.versions)) continue;
    for (const method of call.methods) {
      if (typeof method === 'string') offered.add(keyOf(method, call.service));
    }
  }
  return offered;
}

/** Whether a snapshot offers a call. No snapshot: nothing is offered. */
export function snapshotOffers(
  snapshot: Pick<CapabilitySnapshot, 'offered'> | undefined,
  call: BrapiCall,
): boolean {
  return snapshot !== undefined && snapshot.offered.has(keyOf(call.method, call.service));
}

/** The calls of `calls` that a snapshot does not offer, in their order. */
export function missingCalls(
  snapshot: Pick<CapabilitySnapshot, 'offered'> | undefined,
  calls: readonly BrapiCall[] | undefined,
): BrapiCall[] {
  return (calls ?? []).filter((call) => !snapshotOffers(snapshot, call));
}

/** What `ctx.capabilities` is. */
export interface CapabilitiesApi {
  /** The latest snapshot, or `undefined` while no source has answered. */
  snapshot(): Promise<CapabilitySnapshot | undefined>;
  offers(call: BrapiCall): Promise<boolean>;
  /** Forgets the cached snapshot of this process, so the next read asks the source. */
  refresh(): void;
}

/** How long one process trusts the snapshot it has read (the same as the settings cache). */
export const CAPABILITY_CACHE_TTL_MS = 5_000;

export interface CapabilityRegistryOptions {
  /** The source, once the module that provides it is loaded; `undefined` when no module provides one. */
  source: () => CapabilitySource | undefined;
  log: Logger;
  ttlMs?: number;
  now?: () => number;
}

/**
 * Reads the source at most once per `ttlMs` and keeps the result. A source that throws keeps the
 * snapshot it gave last, so a server that cannot be reached for a moment does not hide modules; a source that
 * answers `undefined` fails closed again (its server changed, for example).
 */
export function createCapabilityRegistry(options: CapabilityRegistryOptions): CapabilitiesApi {
  const ttl = options.ttlMs ?? CAPABILITY_CACHE_TTL_MS;
  const now = options.now ?? Date.now;
  let cached: { snapshot: CapabilitySnapshot | undefined; readAt: number } | undefined;
  let lastGood: CapabilitySnapshot | undefined;
  let pending: Promise<CapabilitySnapshot | undefined> | undefined;
  let generation = 0;

  async function load(): Promise<CapabilitySnapshot | undefined> {
    const source = options.source();
    if (!source) return undefined;
    try {
      const answer = await source.read();
      // `undefined` is an answer: "nothing known" (none yet, or the server changed). It fails closed (ADR-0003).
      if (!answer) {
        lastGood = undefined;
        return undefined;
      }
      lastGood = Object.freeze({ ...answer, offered: offeredCalls(answer.calls) });
      return lastGood;
    } catch (error) {
      options.log.warn(
        { err: error },
        'the capability source failed; the last known capabilities apply',
      );
      return lastGood;
    }
  }

  async function snapshot(): Promise<CapabilitySnapshot | undefined> {
    if (cached && now() - cached.readAt < ttl) return cached.snapshot;
    if (!pending) {
      const started = generation;
      pending = load().finally(() => {
        pending = undefined;
      });
      const result = await pending;
      if (started === generation) cached = { snapshot: result, readAt: now() };
      return result;
    }
    return pending;
  }

  return {
    snapshot,
    async offers(call) {
      return snapshotOffers(await snapshot(), call);
    },
    refresh() {
      generation += 1;
      cached = undefined;
    },
  };
}

/** A source for tests and development: the calls it was given, changeable while the server runs. */
export interface StaticCapabilitySource extends CapabilitySource {
  /** Replace the offered calls; `undefined`: the source has not answered (fail closed). */
  set(calls: readonly (BrapiCall | ServerCall)[] | undefined): void;
}

const asServerCall = (call: BrapiCall | ServerCall): ServerCall =>
  'methods' in call ? call : { service: call.service, methods: [call.method], versions: ['2.1'] };

export function createStaticCapabilitySource(
  calls?: readonly (BrapiCall | ServerCall)[],
): StaticCapabilitySource {
  let current: CapabilityAnswer | undefined;
  const set = (next: readonly (BrapiCall | ServerCall)[] | undefined) => {
    current =
      next === undefined
        ? undefined
        : { calls: next.map(asServerCall), takenAt: new Date(), source: 'static' };
  };
  set(calls);
  return {
    read: () => Promise.resolve(current),
    set,
  };
}
