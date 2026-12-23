// The germplasm page of brapi.germplasm (DivPortal ADR-0006, sections 3, 4 and 7): one germplasm with what the BrAPI
// server says about it, its MCPD passport, the studies it was observed in, and, for brapi.core's study page, the
// germplasm a study grew. Every read goes through `brapi.client`; the single-item call when offered, else the list
// filtered by the DbId. Strings stay the server's, to be rendered escaped; only `linkOf` makes links.
import { DomainError, NotFound, type Actor } from '@divportal/contracts';
import type { BrapiCall } from '@divportal/contracts/brapi';
import type { AuthzService } from '@divportal/core-authz/public';
import {
  asProblem,
  BrapiError,
  linkOf,
  pointOf,
  pointOfDecimals,
  readOne,
  type BrapiClient,
  type Point,
} from '@divportal/brapi-client/public';
import { z } from 'zod';
import { germplasmSchema, scientificName, text } from './rows.ts';
import { CALLS, PERMISSION_READ } from './search.ts';
import {
  germplasmOfUnits,
  studiesOfUnits,
  UNIT_PAGES,
  type GermplasmOfStudy,
  type StudyOfGermplasm,
} from './units.ts';

/** The problem type of a germplasm the BrAPI server does not have. */
export const GERMPLASM_NOT_FOUND = 'germplasm-not-found';

const UNIT_PAGE_SIZE = 1000;

const list = <T extends z.ZodType>(item: T) =>
  z
    .array(z.unknown())
    .nullish()
    .catch(null)
    .transform((items) =>
      (items ?? []).flatMap((raw) => {
        const parsed = item.safeParse(raw);
        return parsed.success ? [parsed.data] : [];
      }),
    );

const detailSchema = germplasmSchema.extend({
  speciesAuthority: text,
  subtaxaAuthority: text,
  instituteName: text,
  biologicalStatusOfAccessionCode: text,
  biologicalStatusOfAccessionDescription: text,
  acquisitionDate: text,
  pedigree: text,
  seedSource: text,
  seedSourceDescription: text,
  collection: text,
  breedingMethodName: text,
  documentationURL: text,
  synonyms: list(z.object({ synonym: text, type: text })),
  donors: list(z.object({ donorAccessionNumber: text, donorInstituteCode: text })),
  storageTypes: list(z.object({ code: text, description: text })),
  taxonIds: list(z.object({ sourceName: text, taxonId: text })),
  germplasmOrigin: list(z.object({ coordinates: z.unknown(), coordinateUncertainty: text })),
});

export interface OriginPoint extends Point {
  /** In metres, as the server gives it. */
  uncertainty: string | null;
}

export interface GermplasmPage {
  germplasmDbId: string;
  germplasmName: string | null;
  defaultDisplayName: string | null;
  germplasmPUI: string | null;
  /** The PUI as a link, only for an `http(s)` address or a DOI. */
  puiLink: string | null;
  accessionNumber: string | null;
  scientificName: string | null;
  speciesAuthority: string | null;
  subtaxaAuthority: string | null;
  commonCropName: string | null;
  instituteCode: string | null;
  instituteName: string | null;
  biologicalStatusCode: string | null;
  biologicalStatus: string | null;
  acquisitionDate: string | null;
  pedigree: string | null;
  seedSource: string | null;
  seedSourceDescription: string | null;
  collection: string | null;
  breedingMethodName: string | null;
  /** Only an `http(s)` address. */
  documentationURL: string | null;
  countryOfOriginCode: string | null;
  synonyms: { synonym: string; type: string | null }[];
  donors: { donorAccessionNumber: string | null; donorInstituteCode: string | null }[];
  storageTypes: { code: string | null; description: string | null }[];
  taxonIds: { sourceName: string | null; taxonId: string; link: string | null }[];
  origin: { points: OriginPoint[]; withoutCoordinates: number };
}

/** One line of the passport: a message key (`germplasm.mcpd.<key>`), the value as given, and a link where allowed. */
export interface PassportFact {
  key: string;
  value: string;
  link: string | null;
}

export interface Passport {
  facts: PassportFact[];
  /** The collecting site, when its decimal degrees are given and in range. */
  collectingSite: Point | null;
}

export interface StudiesOfGermplasm {
  studies: StudyOfGermplasm[];
  /** Whether the studies link to brapi.core's study page (it is on). */
  linkable: boolean;
  /** All units of the germplasm (the server's total, else those read). */
  totalUnits: number;
  /** Whether every unit was read (at most `UNIT_PAGES` pages). */
  complete: boolean;
  /** Units that name no study. */
  outsideStudy: number;
}

export interface GermplasmInStudy {
  germplasm: GermplasmOfStudy[];
  totalUnits: number;
  complete: boolean;
  /** Units that name no germplasm. */
  withoutGermplasm: number;
}

export interface PageService {
  germplasm(actor: Actor, germplasmDbId: string): Promise<GermplasmPage>;
  /** `null` when the server has no passport for this germplasm; `NotFound` without the MCPD call. */
  passport(actor: Actor, germplasmDbId: string): Promise<Passport | null>;
  /** `NotFound` without `GET observationunits`. */
  studies(actor: Actor, germplasmDbId: string): Promise<StudiesOfGermplasm>;
  /** The germplasm of a study's units (brapi.core's study page); `NotFound` without `GET observationunits`. */
  inStudy(actor: Actor, studyDbId: string): Promise<GermplasmInStudy>;
}

const GERMPLASM = { one: CALLS.one, list: CALLS.germplasm, key: 'germplasmDbId' } as const;

const notFound = () =>
  new DomainError(
    404,
    'Not Found',
    'The BrAPI server has no germplasm with this identifier.',
    undefined,
    GERMPLASM_NOT_FOUND,
  );

export function pageOf(raw: unknown): GermplasmPage | undefined {
  const parsed = detailSchema.safeParse(raw);
  if (!parsed.success) return undefined;
  const g = parsed.data;
  const points: OriginPoint[] = [];
  let withoutCoordinates = 0;
  for (const origin of g.germplasmOrigin) {
    const point = pointOf(origin.coordinates);
    if (point) points.push({ ...point, uncertainty: origin.coordinateUncertainty });
    else withoutCoordinates += 1;
  }
  return {
    germplasmDbId: g.germplasmDbId,
    germplasmName: g.germplasmName,
    defaultDisplayName: g.defaultDisplayName,
    germplasmPUI: g.germplasmPUI,
    puiLink: linkOf(g.germplasmPUI),
    accessionNumber: g.accessionNumber,
    scientificName: scientificName(g.genus, g.species, g.subtaxa),
    speciesAuthority: g.speciesAuthority,
    subtaxaAuthority: g.subtaxaAuthority,
    commonCropName: g.commonCropName,
    instituteCode: g.instituteCode,
    instituteName: g.instituteName,
    biologicalStatusCode: g.biologicalStatusOfAccessionCode,
    biologicalStatus: g.biologicalStatusOfAccessionDescription,
    acquisitionDate: g.acquisitionDate,
    pedigree: g.pedigree,
    seedSource: g.seedSource,
    seedSourceDescription: g.seedSourceDescription,
    collection: g.collection,
    breedingMethodName: g.breedingMethodName,
    documentationURL: (() => {
      const link = linkOf(g.documentationURL);
      return link && /^https?:/.test(g.documentationURL ?? '') ? link : null;
    })(),
    countryOfOriginCode: g.countryOfOriginCode,
    synonyms: g.synonyms.flatMap((s) => (s.synonym ? [{ synonym: s.synonym, type: s.type }] : [])),
    donors: g.donors.filter((d) => d.donorAccessionNumber || d.donorInstituteCode),
    storageTypes: g.storageTypes.filter((s) => s.code || s.description),
    taxonIds: g.taxonIds.flatMap((taxon) =>
      taxon.taxonId
        ? [{ sourceName: taxon.sourceName, taxonId: taxon.taxonId, link: linkOf(taxon.taxonId) }]
        : [],
    ),
    origin: { points, withoutCoordinates },
  };
}

// ---- The passport (MCPD) ----

const instituteSchema = z.object({
  instituteCode: text,
  instituteName: text,
  instituteAddress: text,
});
type Institute = z.output<typeof instituteSchema>;
const instituteText = (i: Institute) =>
  i.instituteName && i.instituteCode
    ? `${i.instituteName} (${i.instituteCode})`
    : (i.instituteName ?? i.instituteCode ?? i.instituteAddress);

const texts = z
  .array(z.unknown())
  .nullish()
  .catch(null)
  .transform((items) =>
    (items ?? []).filter((item): item is string => typeof item === 'string' && item !== ''),
  );

const mcpdSchema = z.object({
  accessionNames: texts,
  alternateIDs: texts,
  acquisitionDate: text,
  acquisitionSourceCode: text,
  biologicalStatusOfAccessionCode: text,
  mlsStatus: text,
  countryOfOrigin: text,
  storageTypeCodes: texts,
  collectingInfo: z
    .object({
      collectingDate: text,
      collectingNumber: text,
      collectingMissionIdentifier: text,
      collectingInstitutes: list(instituteSchema),
      collectingSite: z
        .object({
          locationDescription: text,
          latitudeDecimal: z.unknown(),
          longitudeDecimal: z.unknown(),
          elevation: text,
          coordinateUncertainty: text,
          georeferencingMethod: text,
        })
        .nullish()
        .catch(null),
    })
    .nullish()
    .catch(null),
  donorInfo: z
    .object({
      donorAccessionNumber: text,
      donorAccessionPui: text,
      donorInstitute: instituteSchema.nullish().catch(null),
    })
    .nullish()
    .catch(null),
  breedingInstitutes: list(instituteSchema),
  safetyDuplicateInstitutes: list(instituteSchema),
  ancestralData: text,
  remarks: text,
});

/** The MCPD as lines of the passport, in MCPD's order; empty values are left out. */
export function passportOf(raw: unknown): Passport {
  const m = mcpdSchema.safeParse(raw ?? {}).data;
  if (!m) return { facts: [], collectingSite: null };
  const facts: PassportFact[] = [];
  const add = (key: string, value: string | null | undefined, link: string | null = null) => {
    if (value) facts.push({ key, value, link });
  };
  const collecting = m.collectingInfo;
  const site = collecting?.collectingSite;
  m.accessionNames.forEach((name) => add('accessionNames', name));
  m.alternateIDs.forEach((id) => add('alternateIDs', id));
  add('acquisitionDate', m.acquisitionDate);
  add('acquisitionSourceCode', m.acquisitionSourceCode);
  add('biologicalStatus', m.biologicalStatusOfAccessionCode);
  add('countryOfOrigin', m.countryOfOrigin);
  add('collectingDate', collecting?.collectingDate);
  add('collectingNumber', collecting?.collectingNumber);
  add('collectingMission', collecting?.collectingMissionIdentifier);
  collecting?.collectingInstitutes.forEach((i) => add('collectingInstitutes', instituteText(i)));
  add('collectingSite', site?.locationDescription);
  const collectingSite = pointOfDecimals(site?.latitudeDecimal, site?.longitudeDecimal);
  if (collectingSite) add('coordinates', `${collectingSite.latitude}, ${collectingSite.longitude}`);
  add('elevation', site?.elevation);
  add('coordinateUncertainty', site?.coordinateUncertainty);
  add('georeferencingMethod', site?.georeferencingMethod);
  if (m.donorInfo?.donorInstitute) add('donorInstitute', instituteText(m.donorInfo.donorInstitute));
  add('donorAccessionNumber', m.donorInfo?.donorAccessionNumber);
  add('donorAccessionPui', m.donorInfo?.donorAccessionPui, linkOf(m.donorInfo?.donorAccessionPui));
  m.breedingInstitutes.forEach((i) => add('breedingInstitutes', instituteText(i)));
  add('ancestralData', m.ancestralData);
  add('mlsStatus', m.mlsStatus);
  m.storageTypeCodes.forEach((code) => add('storageTypeCodes', code));
  m.safetyDuplicateInstitutes.forEach((i) => add('safetyDuplicateInstitutes', instituteText(i)));
  add('remarks', m.remarks);
  return { facts, collectingSite };
}

// ---- PUIs of many germplasm ----

/**
 * The PUIs of `germplasmDbIds`, in batches of 1,000 DbIds through `POST search/germplasm`: one call per batch, never
 * one per germplasm. A germplasm the server does not return, or one without a PUI, maps to `null`. `undefined` when
 * the server does not offer `POST search/germplasm` (a filtered `GET` takes one DbId, which would be a loop).
 */
export async function puisOf(
  client: BrapiClient,
  germplasmDbIds: readonly string[],
): Promise<Map<string, string | null> | undefined> {
  if (!(await client.may(CALLS.search))) return undefined;
  const ids = [...new Set(germplasmDbIds)];
  const puis = new Map<string, string | null>(ids.map((id) => [id, null]));
  for (let from = 0; from < ids.length; from += UNIT_PAGE_SIZE) {
    const page = await client.searchPage(
      'germplasm',
      { germplasmDbIds: ids.slice(from, from + UNIT_PAGE_SIZE) },
      { page: 0, pageSize: UNIT_PAGE_SIZE },
    );
    for (const raw of page.data) {
      const found = germplasmSchema.safeParse(raw).data;
      if (found && puis.has(found.germplasmDbId)) puis.set(found.germplasmDbId, found.germplasmPUI);
    }
  }
  return puis;
}

// ---- The service ----

export function createPageService(deps: {
  authz: AuthzService;
  client: () => BrapiClient;
  /** Whether brapi.core is on, so studies can link to its study page. */
  coreOn: () => Promise<boolean>;
}): PageService {
  const { authz } = deps;

  async function optional(call: BrapiCall) {
    if (!(await deps.client().may(call))) throw new NotFound();
  }

  /** The units matching `query`, at most `UNIT_PAGES` pages, with the total and whether all were read. */
  async function units(query: Record<string, string>) {
    const read: unknown[] = [];
    let total: number | undefined;
    let complete = true;
    let pages = 0;
    for await (const page of deps
      .client()
      .pages(CALLS.units, { query, pageSize: UNIT_PAGE_SIZE })) {
      total ??= page.pagination?.totalCount ?? undefined;
      read.push(...page.data);
      pages += 1;
      if (pages === UNIT_PAGES) {
        complete = total !== undefined ? total <= read.length : page.data.length < UNIT_PAGE_SIZE;
        break;
      }
    }
    return { read, total: Math.max(total ?? read.length, read.length), complete };
  }

  return {
    async germplasm(actor, germplasmDbId) {
      await authz.require(actor, PERMISSION_READ);
      return asProblem(async () => {
        const page = pageOf(await readOne(deps.client(), GERMPLASM, germplasmDbId));
        if (!page || page.germplasmDbId !== germplasmDbId) throw notFound();
        return page;
      });
    },

    async passport(actor, germplasmDbId) {
      await authz.require(actor, PERMISSION_READ);
      await optional(CALLS.mcpd);
      return asProblem(async () => {
        try {
          const { result } = await deps.client().get(CALLS.mcpd, { path: { germplasmDbId } });
          return passportOf(result);
        } catch (error) {
          // A 404 of the MCPD call: this germplasm has no passport, which is not an error.
          if (error instanceof BrapiError && error.kind === 'http' && error.status === 404)
            return null;
          throw error;
        }
      });
    },

    async studies(actor, germplasmDbId) {
      await authz.require(actor, PERMISSION_READ);
      await optional(CALLS.units);
      return asProblem(async () => {
        const { read, total, complete } = await units({ germplasmDbId });
        const { rows, without } = studiesOfUnits(read);
        return {
          studies: rows,
          linkable: await deps.coreOn(),
          totalUnits: total,
          complete,
          outsideStudy: without,
        };
      });
    },

    async inStudy(actor, studyDbId) {
      await authz.require(actor, PERMISSION_READ);
      await optional(CALLS.units);
      return asProblem(async () => {
        const client = deps.client();
        const { read, total, complete } = await units({ studyDbId });
        const { rows, without } = germplasmOfUnits(read);
        const puis = await puisOf(
          client,
          rows.map((row) => row.germplasmDbId),
        );
        if (puis) for (const row of rows) row.germplasmPUI = puis.get(row.germplasmDbId) ?? null;
        return { germplasm: rows, totalUnits: total, complete, withoutGermplasm: without };
      });
    },
  };
}
