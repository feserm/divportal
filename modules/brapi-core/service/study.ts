// The study page of brapi.core (DivPortal ADR-0005, section 4): one study with its trial, program, location, seasons
// and contacts, and the data of brapi.core's own two sections (the variables observed, the units per level).
//
// Every entity is read by its single-item call when the module may use it (declared, and offered by the server),
// else by its list call filtered by the DbId (MIRA 0.6.0 has no single-item calls).
import { DomainError, NotFound, type Actor } from '@divportal/contracts';
import type { BrapiCall } from '@divportal/contracts/brapi';
import type { AuthzService } from '@divportal/core-authz/public';
import { BrapiError, type BrapiClient } from '@divportal/brapi-client/public';
import { z } from 'zod';
import { CALLS, PERMISSION_READ } from './lists.ts';
import { asProblem, type Reads } from './reads.ts';
import {
  locationSchema,
  parseSeasons,
  pointOf,
  programSchema,
  seasonLabel,
  studySchema,
  text,
  textList,
  trialSchema,
  type Point,
} from './rows.ts';

export const SINGLE = {
  study: { service: 'studies/{studyDbId}', method: 'GET' },
  trial: { service: 'trials/{trialDbId}', method: 'GET' },
  program: { service: 'programs/{programDbId}', method: 'GET' },
  location: { service: 'locations/{locationDbId}', method: 'GET' },
} as const satisfies Record<string, BrapiCall>;

/** The problem type of a study the BrAPI server does not have (ADR-0005, section 4). */
export const STUDY_NOT_FOUND = 'study-not-found';

export const SECTION_CALLS = {
  variables: { service: 'variables', method: 'GET' },
  units: { service: 'observationunits', method: 'GET' },
} as const satisfies Record<string, BrapiCall>;

/** How one entity is read: its single-item call, its list call, and the DbId's name in both. */
export interface Entity {
  one: BrapiCall;
  list: BrapiCall;
  key: string;
}

export const ENTITIES = {
  study: { one: SINGLE.study, list: CALLS.studies, key: 'studyDbId' },
  trial: { one: SINGLE.trial, list: CALLS.trials, key: 'trialDbId' },
  program: { one: SINGLE.program, list: CALLS.programs, key: 'programDbId' },
  location: { one: SINGLE.location, list: CALLS.locations, key: 'locationDbId' },
} as const satisfies Record<string, Entity>;

/**
 * One object by its DbId, or `undefined` when the server has none: the single-item call when the module may use it
 * (a `404` is "none"), else the list call filtered by the DbId. Two objects for one DbId are an `invalid-response`.
 */
export async function readOne(
  client: Pick<BrapiClient, 'may' | 'get' | 'list'>,
  entity: Entity,
  id: string,
): Promise<unknown> {
  if (await client.may(entity.one)) {
    try {
      return (await client.get(entity.one, { path: { [entity.key]: id } })).result;
    } catch (error) {
      if (error instanceof BrapiError && error.kind === 'http' && error.status === 404)
        return undefined;
      throw error;
    }
  }
  const found: unknown[] = [];
  for await (const item of client.list(entity.list, { query: { [entity.key]: id }, pageSize: 2 })) {
    found.push(item);
    if (found.length > 1) throw new BrapiError('invalid-response', { call: entity.list });
  }
  return found[0];
}

// ---- What the page shows ----

const described = z.object({ PUI: text, description: text }).nullish().catch(null);

const contactSchema = z.object({
  name: text,
  type: text,
  instituteName: text,
  email: text,
  orcid: text,
});

const studyDetailSchema = studySchema.extend({
  studyPUI: text,
  studyDescription: text,
  active: z.boolean().nullish().catch(null),
  license: text,
  documentationURL: text,
  culturalPractices: text,
  observationUnitsDescription: text,
  experimentalDesign: described,
  growthFacility: described,
  observationLevels: z
    .array(z.object({ levelName: text, levelOrder: z.number().nullish().catch(null) }))
    .nullish()
    .catch(null),
  contacts: z.array(z.unknown()).nullish().catch(null),
  observationVariableDbIds: textList,
});

/** An address a link may lead to: `http` or `https` only (ADR-0005, section 6). */
export function safeUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

const EMAIL = /^[^\s@<>()"]+@[^\s@<>()"]+\.[^\s@<>()"]+$/;
const ORCID = /^(?:https?:\/\/orcid\.org\/)?(\d{4}-\d{4}-\d{4}-\d{3}[\dX])$/;

export interface Contact {
  name: string | null;
  type: string | null;
  instituteName: string | null;
  email: string | null;
  /** `mailto:` only for something that looks like an address. */
  emailLink: string | null;
  orcid: string | null;
  /** `https://orcid.org/<id>` only for an ORCID iD. */
  orcidLink: string | null;
}

/** What the server gives for a contact, and nothing more; links only where the value has the right form. */
export function contactOf(raw: unknown): Contact | undefined {
  const parsed = contactSchema.safeParse(raw);
  if (!parsed.success) return undefined;
  const { name, type, instituteName, email, orcid } = parsed.data;
  const orcidId = orcid ? ORCID.exec(orcid.trim())?.[1] : undefined;
  return {
    name: name ?? null,
    type: type ?? null,
    instituteName: instituteName ?? null,
    email: email ?? null,
    emailLink: email && EMAIL.test(email.trim()) ? `mailto:${email.trim()}` : null,
    orcid: orcid ?? null,
    orcidLink: orcidId ? `https://orcid.org/${orcidId}` : null,
  };
}

export interface StudyPage {
  studyDbId: string;
  studyName: string | null;
  studyCode: string | null;
  studyPUI: string | null;
  studyDescription: string | null;
  studyType: string | null;
  startDate: string | null;
  endDate: string | null;
  active: boolean | null;
  commonCropName: string | null;
  license: string | null;
  documentationURL: string | null;
  culturalPractices: string | null;
  observationUnitsDescription: string | null;
  experimentalDesign: string | null;
  growthFacility: string | null;
  observationLevels: string[];
  trial: { trialDbId: string; trialName: string | null } | null;
  program: { programDbId: string; programName: string | null } | null;
  location: {
    locationDbId: string;
    locationName: string | null;
    countryName: string | null;
    instituteName: string | null;
    coordinates: Point | null;
  } | null;
  seasons: { seasonDbId: string; label: string }[];
  contacts: Contact[];
}

// ---- The two sections of brapi.core ----

const variableSchema = z.object({
  observationVariableDbId: z.string().min(1),
  observationVariableName: text,
  observationVariablePUI: text,
  trait: z.object({ traitName: text, traitDescription: text }).nullish().catch(null),
  method: z.object({ methodName: text }).nullish().catch(null),
  scale: z.object({ scaleName: text, dataType: text }).nullish().catch(null),
});

export interface VariableRow {
  observationVariableDbId: string;
  name: string | null;
  pui: string | null;
  trait: string | null;
  method: string | null;
  scale: string | null;
  dataType: string | null;
}

/** The units counted in the section "Observation units": at most this many pages of 1,000. */
export const UNIT_PAGES = 10;

export interface LevelCount {
  /** As the server writes it (`Plant` and `plant` are two levels); `null` for units without a level. */
  level: string | null;
  count: number;
}

export interface UnitCounts {
  /** All units of the study, from the server's `totalCount` (or the units read, when it gives none). */
  total: number;
  /** Per level, when every unit was read; `null` above `UNIT_PAGES` pages. */
  levels: LevelCount[] | null;
}

const levelOf = (unit: unknown): string | null => {
  const level = (
    unit as { observationUnitPosition?: { observationLevel?: { levelName?: unknown } } }
  )?.observationUnitPosition?.observationLevel?.levelName;
  return typeof level === 'string' && level !== '' ? level : null;
};

/** The units per level, by count (most first), then by name; units without a level last. */
export function countLevels(units: readonly unknown[]): LevelCount[] {
  const counts = new Map<string | null, number>();
  for (const unit of units) {
    const level = levelOf(unit);
    counts.set(level, (counts.get(level) ?? 0) + 1);
  }
  return [...counts]
    .map(([level, count]) => ({ level, count }))
    .sort((a, b) =>
      a.level === null
        ? 1
        : b.level === null
          ? -1
          : b.count - a.count || a.level.localeCompare(b.level),
    );
}

export interface StudyService {
  study(actor: Actor, studyDbId: string): Promise<StudyPage>;
  /** `NotFound` when the server does not offer `GET variables` (the section is hidden then anyway). */
  variables(actor: Actor, studyDbId: string): Promise<VariableRow[]>;
  /** `NotFound` when the server does not offer `GET observationunits`. */
  units(actor: Actor, studyDbId: string): Promise<UnitCounts>;
}

export function createStudyService(deps: {
  authz: AuthzService;
  client: () => BrapiClient;
  reads: Reads;
}): StudyService {
  const { authz } = deps;

  async function optional(call: BrapiCall) {
    if (!(await deps.client().may(call))) throw new NotFound();
  }

  return {
    async study(actor, studyDbId) {
      await authz.require(actor, PERMISSION_READ);
      return asProblem(async () => {
        const client = deps.client();
        const parsed = studyDetailSchema.safeParse(
          await readOne(client, ENTITIES.study, studyDbId),
        );
        if (!parsed.success || parsed.data.studyDbId !== studyDbId)
          throw new DomainError(
            404,
            'Not Found',
            'The BrAPI server has no study with this identifier.',
            undefined,
            STUDY_NOT_FOUND,
          );
        const study = parsed.data;

        const [trialRaw, locationRaw, seasonsRaw] = await Promise.all([
          study.trialDbId ? readOne(client, ENTITIES.trial, study.trialDbId) : undefined,
          study.locationDbId ? readOne(client, ENTITIES.location, study.locationDbId) : undefined,
          (study.seasons?.length ?? 0) > 0 && (await client.may(CALLS.seasons))
            ? deps.reads.all(CALLS.seasons, 'seasons')
            : undefined,
        ]);
        const trial = trialSchema.safeParse(trialRaw).data;
        const location = locationSchema.safeParse(locationRaw).data;

        // The program comes through the trial; its name from the trial, else from the program itself.
        let program: StudyPage['program'] = null;
        if (trial?.programDbId) {
          let programName = trial.programName ?? null;
          if (!programName) {
            const raw = await readOne(client, ENTITIES.program, trial.programDbId);
            programName = programSchema.safeParse(raw).data?.programName ?? null;
          }
          program = { programDbId: trial.programDbId, programName };
        }

        const seasonNames = new Map(
          parseSeasons(seasonsRaw ?? []).map((season) => [season.seasonDbId, seasonLabel(season)]),
        );
        return {
          studyDbId: study.studyDbId,
          studyName: study.studyName ?? null,
          studyCode: study.studyCode ?? null,
          studyPUI: study.studyPUI ?? null,
          studyDescription: study.studyDescription ?? null,
          studyType: study.studyType ?? null,
          startDate: study.startDate ?? null,
          endDate: study.endDate ?? null,
          active: study.active ?? null,
          commonCropName: study.commonCropName ?? null,
          license: study.license ?? null,
          documentationURL: safeUrl(study.documentationURL),
          culturalPractices: study.culturalPractices ?? null,
          observationUnitsDescription: study.observationUnitsDescription ?? null,
          experimentalDesign: study.experimentalDesign?.description ?? null,
          growthFacility: study.growthFacility?.description ?? null,
          observationLevels: (study.observationLevels ?? [])
            .map((level) => level.levelName)
            .filter((name): name is string => !!name),
          trial: study.trialDbId
            ? {
                trialDbId: study.trialDbId,
                trialName: trial?.trialName ?? study.trialName ?? null,
              }
            : null,
          program,
          location: study.locationDbId
            ? {
                locationDbId: study.locationDbId,
                locationName: location?.locationName ?? study.locationName ?? null,
                countryName: location?.countryName ?? location?.countryCode ?? null,
                instituteName: location?.instituteName ?? null,
                coordinates: pointOf(location?.coordinates),
              }
            : null,
          seasons: (study.seasons ?? []).map((id) => ({
            seasonDbId: id,
            label: seasonNames.get(id) ?? id,
          })),
          contacts: (study.contacts ?? [])
            .map(contactOf)
            .filter((contact): contact is Contact => contact !== undefined),
        };
      });
    },

    async variables(actor, studyDbId) {
      await authz.require(actor, PERMISSION_READ);
      await optional(SECTION_CALLS.variables);
      return asProblem(async () => {
        const rows: VariableRow[] = [];
        for await (const raw of deps.client().list(SECTION_CALLS.variables, {
          query: { studyDbId },
        })) {
          const parsed = variableSchema.safeParse(raw);
          if (!parsed.success) continue;
          const v = parsed.data;
          rows.push({
            observationVariableDbId: v.observationVariableDbId,
            name: v.observationVariableName ?? null,
            pui: v.observationVariablePUI ?? null,
            trait: v.trait?.traitName ?? null,
            method: v.method?.methodName ?? null,
            scale: v.scale?.scaleName ?? null,
            dataType: v.scale?.dataType ?? null,
          });
        }
        return rows;
      });
    },

    async units(actor, studyDbId) {
      await authz.require(actor, PERMISSION_READ);
      await optional(SECTION_CALLS.units);
      return asProblem(async () => {
        const units: unknown[] = [];
        let total: number | undefined;
        let complete = true;
        let pages = 0;
        for await (const page of deps.client().pages(SECTION_CALLS.units, {
          query: { studyDbId },
          pageSize: 1000,
        })) {
          total ??= page.pagination?.totalCount ?? undefined;
          units.push(...page.data);
          pages += 1;
          if (pages === UNIT_PAGES) {
            // Stop without asking for another page: more units than the section reads, unless the server says
            // this was all (its total, or a short last page).
            const all = total !== undefined ? total <= units.length : page.data.length < 1000;
            complete = all;
            break;
          }
        }
        return {
          total: total ?? units.length,
          levels: complete ? countLevels(units) : null,
        };
      });
    },
  };
}
