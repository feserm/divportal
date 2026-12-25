// A fixture set: what the mock serves (DivPortal ADR-0004, section 11). Plain BrAPI objects as JSON files, never SQL:
//
//   fixtures/<set>/serverinfo.json      the `result` of GET /serverinfo (its `calls` are what the mock can answer)
//   fixtures/<set>/<entity>.json        the objects of a list call (`germplasm.json`, `studies.json`)
//   fixtures/<set>/details/<a>__<b>.json  objects of a call below an entity, by the id of its parent
//                                        (`germplasm__mcpd.json` is `{ "<germplasmDbId>": { …mcpd… } }`)
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface ServerCall {
  service: string;
  methods: string[];
  versions?: string[];
  contentTypes?: string[];
  dataTypes?: string[];
}

export interface FixtureSet {
  name: string;
  serverinfo: { calls: ServerCall[]; [key: string]: unknown };
  /** Entity name → its objects. */
  entities: Record<string, unknown[]>;
  /** `germplasm/{germplasmDbId}/mcpd` → parent id → object. */
  details: Record<string, Record<string, unknown>>;
}

export const FIXTURES_DIR = join(import.meta.dirname, '..', 'fixtures');

/** The fixture sets in the repository: `minimal` (hand-made) and the recordings (`mira-0.6.0`, `brapi-test-server-2026-12`). */
export function fixtureSetNames(): string[] {
  return readdirSync(FIXTURES_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

const readJson = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));

export function loadFixtureSet(name: string): FixtureSet {
  const dir = join(FIXTURES_DIR, name);
  if (!/^[a-z0-9.-]+$/.test(name) || !existsSync(join(dir, 'serverinfo.json')))
    throw new Error(`brapi-mock: no fixture set "${name}"`);
  const entities: FixtureSet['entities'] = {};
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.json') || file === 'serverinfo.json') continue;
    entities[file.slice(0, -5)] = readJson(join(dir, file)) as unknown[];
  }
  const details: FixtureSet['details'] = {};
  const detailDir = join(dir, 'details');
  if (existsSync(detailDir)) {
    for (const file of readdirSync(detailDir)) {
      if (!file.endsWith('.json')) continue;
      details[file.slice(0, -5)] = readJson(join(detailDir, file)) as Record<string, unknown>;
    }
  }
  return {
    name,
    serverinfo: readJson(join(dir, 'serverinfo.json')) as FixtureSet['serverinfo'],
    entities,
    details,
  };
}
