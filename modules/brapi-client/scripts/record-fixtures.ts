// `pnpm --filter @divportal/brapi-client record --url <base URL> [--set mira-0.6.0] [--study <id> …]`: records a fixture set for
// brapi-mock from a real BrAPI server (DivPortal ADR-0004, section 11). Never run in CI.
//
// - Like the module, it connects to a private address only when BRAPI_PRIVATE_HOSTS lists the host.
// - The token is read from standard input, never from an argument or the environment, and is never printed:
//     grep '^MIRA_TOKEN=' .env | cut -d= -f2- | pnpm --filter @divportal/brapi-client record --url <base URL>
// - Every request goes through brapi.client's own transport, request path and paging (BrAPI rule 1), with a rate far
//   under the server's limit.
// - It reads `/serverinfo` and a bounded sample: every program, trial, location, study type and variable, up to
//   `--studies` studies (or the studies named by `--study`, repeatable) with up to `--units` observation units each and
//   exactly their observations, the germplasm those
//   units name (with MCPD for a few), all through the calls the server offers.
// - It anonymises before anything is written (see `anonymise`), writes `packages/brapi-mock/fixtures/<set>/`, and prints
//   counts and sizes. A person reviews the set before it is committed.
import { createHash } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { BrapiCall } from '@divportal/contracts/brapi';
import { createLogger } from '@divportal/kernel';
import { parsePrivateHosts, systemResolve } from '../service/address-policy.ts';
import { createClient } from '../service/client.ts';
import { createRequests } from '../service/requests.ts';
import { createTransport } from '../service/transport.ts';
import { normaliseBaseUrl, settingsSchema } from '../settings-schema.ts';

const { values } = parseArgs({
  options: {
    url: { type: 'string' },
    set: { type: 'string', default: 'mira-0.6.0' },
    studies: { type: 'string', default: '3' },
    study: { type: 'string', multiple: true },
    units: { type: 'string', default: '8' },
    mcpd: { type: 'string', default: '5' },
  },
});
if (!values.url) {
  console.error(
    'Usage: … | pnpm --filter @divportal/brapi-client record --url <base URL ending in /brapi/v2>',
  );
  process.exit(2);
}
const baseUrl = normaliseBaseUrl(values.url.replace(/\/serverinfo\/?$/, ''));
const setName = values.set;
if (!/^[a-z0-9.-]+$/.test(setName))
  throw new Error('--set: lower-case letters, digits, dots and dashes');

const chunks: Buffer[] = [];
for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
const token = Buffer.concat(chunks).toString('utf8').trim().replace(/^"|"$/g, '');
if (!token) {
  console.error('No token on standard input.');
  process.exit(2);
}

// --- the client, as brapi.client builds it, without a database --------------------------------------------------------

const settings = settingsSchema.parse({
  baseUrl,
  pageSize: 1000,
  maxPages: 20,
  concurrency: 1,
  rate: { perMinute: 30, burst: 1 },
  timeoutSeconds: 60,
  maxWaitSeconds: 300,
  cacheTtlSeconds: { default: 0 },
});
let nextAt = 0;
const requests = createRequests({
  settings: () => Promise.resolve(settings),
  transport: createTransport({
    policy: parsePrivateHosts(process.env.BRAPI_PRIVATE_HOSTS),
    resolve: systemResolve,
    token: () => Promise.resolve(token),
    userAgent: 'divportal-fixture-recorder',
  }),
  // In memory: one process, 30 requests per minute; a 429 pauses it.
  budget: {
    take: () => {
      const now = Date.now();
      if (now >= nextAt) {
        nextAt = now + 2000;
        return Promise.resolve({ taken: true as const });
      }
      return Promise.resolve({ taken: false as const, waitMs: nextAt - now });
    },
    pause: (_url, seconds) => {
      nextAt = Math.max(nextAt, Date.now() + seconds * 1000);
      return Promise.resolve();
    },
  },
  cache: {
    get: () => Promise.resolve(undefined),
    put: () => Promise.resolve(false),
    purge: () => Promise.resolve(0),
    prune: () => Promise.resolve({ expired: 0, oversize: 0 }),
  },
  log: createLogger({ level: 'silent' }),
});

const serverinfo = (
  await requests.request({ service: 'serverinfo', method: 'GET' }, { noCache: true })
).envelope.result as { calls: { service: string; methods: string[] }[]; [key: string]: unknown };
const offered: BrapiCall[] = serverinfo.calls.flatMap((call) =>
  call.methods.map((method) => ({
    service: call.service.replace(/^\/+|\/+$/g, '').replace(/^brapi\/v2\//, ''),
    method: method.toUpperCase() as BrapiCall['method'],
  })),
);
const offers = (method: string, service: string) =>
  offered.some((call) => call.method === method && call.service === service);
const client = createClient(
  {
    requests,
    settings: () => Promise.resolve(settings),
    capabilities: {
      offers: (call) => Promise.resolve(offers(call.method, call.service)),
      snapshot: () => Promise.resolve(undefined),
      refresh: () => {},
    },
  },
  { id: 'fixture-recorder', brapi: { requires: offered } },
);

const collect = async <T>(iterator: AsyncIterable<T>, limit = Infinity) => {
  const out: T[] = [];
  for await (const item of iterator) {
    out.push(item);
    if (out.length >= limit) break;
  }
  return out;
};
type Item = Record<string, unknown>;
const list = (service: string, query: Record<string, string> = {}, limit = Infinity) =>
  offers('GET', service)
    ? collect(client.list<Item>({ service, method: 'GET' }, { query }), limit)
    : Promise.resolve([] as Item[]);

// --- the sample --------------------------------------------------------------------------------------------------------

const entities: Record<string, unknown[]> = {};
for (const service of ['programs', 'trials', 'locations', 'studytypes', 'variables'])
  if (offers('GET', service)) entities[service] = await list(service);

const named = values.study ?? [];
const allStudies = await list('studies');
const studies =
  named.length > 0
    ? named.map((id) => {
        const study = allStudies.find((item) => item.studyDbId === id);
        if (!study) throw new Error(`--study ${id}: the server has no such study`);
        return study;
      })
    : allStudies.slice(0, Number(values.studies));
entities.studies = studies;
const units: Item[] = [];
const observations: Item[] = [];
for (const study of studies) {
  const studyDbId = String(study.studyDbId);
  const studyUnits = await list('observationunits', { studyDbId }, Number(values.units));
  units.push(...studyUnits);
  // The observations of exactly these units, so the set stays consistent.
  const unitIds = studyUnits.map((unit) => String(unit.observationUnitDbId));
  if (unitIds.length > 0 && offers('POST', 'search/observations')) {
    observations.push(
      ...(await collect(client.search<Item>('observations', { observationUnitDbIds: unitIds }))),
    );
  } else {
    const wanted = new Set(unitIds);
    observations.push(
      ...(await list('observations', { studyDbId })).filter((item) =>
        wanted.has(String(item.observationUnitDbId)),
      ),
    );
  }
}
if (offers('GET', 'observationunits')) entities.observationunits = units;
if (offers('GET', 'observations')) entities.observations = observations;

const germplasmIds = [
  ...new Set(
    [...units, ...observations]
      .map((item) => item.germplasmDbId)
      .filter((id): id is string => typeof id === 'string'),
  ),
];
const germplasm: Item[] = [];
if (germplasmIds.length > 0 && offers('POST', 'search/germplasm')) {
  germplasm.push(
    ...(await collect(client.search<Item>('germplasm', { germplasmDbIds: germplasmIds }))),
  );
} else if (offers('GET', 'germplasm')) {
  const wanted = new Set(germplasmIds);
  germplasm.push(
    ...(await list('germplasm')).filter((item) => wanted.has(String(item.germplasmDbId))),
  );
}
entities.germplasm = germplasm;

const details: Record<string, Record<string, unknown>> = {};
if (offers('GET', 'germplasm/{germplasmDbId}/mcpd')) {
  details.germplasm__mcpd = {};
  for (const item of germplasm.slice(0, Number(values.mcpd))) {
    const id = String(item.germplasmDbId);
    const { result } = await client.get(
      { service: 'germplasm/{germplasmDbId}/mcpd', method: 'GET' },
      { path: { germplasmDbId: id } },
    );
    details.germplasm__mcpd[id] = result;
  }
}

// --- anonymisation ------------------------------------------------------------------------------------------------------
//
// Replaced deterministically, so references stay consistent: person names, e-mails and ORCIDs; the ARC path; every URL
// that points at the server's host or at PLANTdataHUB (`example.org`). Dropped: `additionalInfo`, which the script cannot
// classify. Kept: the scientific content (germplasm passports, variables, values, dates, locations, DbIds).

const server = new URL(baseUrl);
const arc = server.pathname.replace(/\/brapi\/v2$/, '').replace(/^\/+/, '');
const short = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 6);
const PERSON_KEYS = new Set([
  'name',
  'leadPersonName',
  'collector',
  'uploadedBy',
  'firstName',
  'lastName',
  'middleName',
  'personName',
]);
const people = new Map<string, string>();
const person = (text: string) => {
  if (!people.has(text)) people.set(text, `Person ${people.size + 1}`);
  return people.get(text)!;
};
const hosts = [server.hostname, 'plantdatahub', 'git.nfdi4plants.org'];

function cleanString(text: string): string {
  let out = text.replace(
    /[\w.+-]+@[\w-]+(\.[\w-]+)+/g,
    (mail) => `person-${short(mail)}@example.org`,
  );
  out = out.replace(/\b\d{4}-\d{4}-\d{4}-\d{3}[\dX]\b/g, '0000-0000-0000-0000');
  out = out.replace(/https?:\/\/[^\s"'<>]+/g, (url) =>
    hosts.some((host) => url.toLowerCase().includes(host.toLowerCase()))
      ? `https://example.org/${short(url)}`
      : url,
  );
  if (arc) out = out.split(arc).join('example-arc');
  return out;
}

function anonymise(value: unknown, key?: string, parent?: string): unknown {
  if (Array.isArray(value)) return value.map((item) => anonymise(item, key, parent));
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [name, item] of Object.entries(value)) {
      if (name === 'additionalInfo') continue;
      out[name] = anonymise(item, name, key);
    }
    return out;
  }
  if (typeof value !== 'string') return value;
  const isPerson =
    (key !== undefined && PERSON_KEYS.has(key) && key !== 'name') ||
    (key === 'name' && parent === 'contacts');
  if (isPerson && value.trim() !== '') return person(value);
  return cleanString(value);
}

// --- write -------------------------------------------------------------------------------------------------------------

const root = resolve(import.meta.dirname, '../../../packages/brapi-mock/fixtures', setName);
rmSync(root, { recursive: true, force: true });
mkdirSync(join(root, 'details'), { recursive: true });
const write = (file: string, value: unknown) => {
  const text = `${JSON.stringify(anonymise(value), null, 2)}\n`;
  writeFileSync(join(root, file), text);
  return text.length;
};
let total = write('serverinfo.json', serverinfo);
console.log(`serverinfo: ${serverinfo.calls.length} calls`);
for (const [name, items] of Object.entries(entities)) {
  const bytes = write(`${name}.json`, items);
  total += bytes;
  console.log(`${name}: ${items.length} (${Math.round(bytes / 1024)} KiB)`);
}
for (const [name, byId] of Object.entries(details)) {
  const bytes = write(`details/${name}.json`, byId);
  total += bytes;
  console.log(`details/${name}: ${Object.keys(byId).length} (${Math.round(bytes / 1024)} KiB)`);
}
console.log(
  `wrote packages/brapi-mock/fixtures/${setName}: ${Math.round(total / 1024)} KiB, ${people.size} people replaced`,
);
