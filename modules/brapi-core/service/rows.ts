// The rows of the four lists, made from BrAPI objects, and each list's facets, text fields and sort keys (DivPortal
// ADR-0005, section 2). `brapi.client` validates only the envelope, so the few fields used here are read with a
// tolerant schema: a field of the wrong type counts as missing, and an object without its DbId is left out.
import { z } from 'zod';
import type { ListSpec } from './catalogue.ts';

/** A string field: anything else (missing, `null`, a number) counts as missing. */
export const text = z.string().nullish().catch(null);
export const textList = z.array(z.string()).nullish().catch(null);

export const programSchema = z.object({
  programDbId: z.string().min(1),
  programName: text,
  abbreviation: text,
  commonCropName: text,
  programType: text,
});

export const trialSchema = z.object({
  trialDbId: z.string().min(1),
  trialName: text,
  programDbId: text,
  programName: text,
  commonCropName: text,
  startDate: text,
  endDate: text,
});

export const studySchema = z.object({
  studyDbId: z.string().min(1),
  studyName: text,
  studyCode: text,
  studyType: text,
  trialDbId: text,
  trialName: text,
  locationDbId: text,
  locationName: text,
  seasons: textList,
  startDate: text,
  endDate: text,
  commonCropName: text,
});

export const locationSchema = z.object({
  locationDbId: z.string().min(1),
  locationName: text,
  abbreviation: text,
  countryCode: text,
  countryName: text,
  locationType: text,
  instituteName: text,
  coordinates: z.unknown().optional(),
});

const seasonSchema = z.object({
  seasonDbId: z.string().min(1),
  seasonName: text,
  year: z.number().int().nullish().catch(null),
});

export type BrapiProgram = z.infer<typeof programSchema>;
export type BrapiTrial = z.infer<typeof trialSchema>;
export type BrapiStudy = z.infer<typeof studySchema>;
export type BrapiLocation = z.infer<typeof locationSchema>;
export type BrapiSeason = z.infer<typeof seasonSchema>;

/** The objects of a list that have what this module needs; the others are left out. */
function parseAll<T>(schema: z.ZodType<T>, items: readonly unknown[]): T[] {
  const out: T[] = [];
  for (const item of items) {
    const parsed = schema.safeParse(item);
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

export const parsePrograms = (items: readonly unknown[]) => parseAll(programSchema, items);
export const parseTrials = (items: readonly unknown[]) => parseAll(trialSchema, items);
export const parseStudies = (items: readonly unknown[]) => parseAll(studySchema, items);
export const parseLocations = (items: readonly unknown[]) => parseAll(locationSchema, items);
export const parseSeasons = (items: readonly unknown[]) => parseAll(seasonSchema, items);

export interface Point {
  latitude: number;
  longitude: number;
}

const position = z.tuple([z.number(), z.number()]).rest(z.number());

/**
 * Where a location is, from its GeoJSON (WGS84): a `Point` as given; a `Polygon` or `MultiPolygon` by the mean of its
 * (first) outer ring, without the closing position. A feature is read through its geometry. A position outside
 * −180…180 / −90…90, or anything else, is no point (ADR-0005, section 7).
 */
export function pointOf(geo: unknown): Point | null {
  if (geo === null || typeof geo !== 'object') return null;
  const object = geo as { type?: unknown; geometry?: unknown; coordinates?: unknown };
  if (object.type === 'Feature') return pointOf(object.geometry);
  let ring: unknown;
  if (object.type === 'Point') ring = [object.coordinates];
  else if (object.type === 'Polygon') ring = (object.coordinates as unknown[] | undefined)?.[0];
  else if (object.type === 'MultiPolygon')
    ring = (object.coordinates as unknown[][] | undefined)?.[0]?.[0];
  const positions = z.array(position).min(1).safeParse(ring);
  if (!positions.success) return null;
  let points = positions.data;
  const [first, last] = [points[0]!, points[points.length - 1]!];
  if (points.length > 1 && first[0] === last[0] && first[1] === last[1])
    points = points.slice(0, -1);
  const longitude = points.reduce((sum, p) => sum + p[0], 0) / points.length;
  const latitude = points.reduce((sum, p) => sum + p[1], 0) / points.length;
  if (Math.abs(longitude) > 180 || Math.abs(latitude) > 90) return null;
  return { latitude, longitude };
}

// ---- Rows: what a list answers, field by field. ----

export interface ProgramRow {
  programDbId: string;
  programName: string | null;
  abbreviation: string | null;
  commonCropName: string | null;
  programType: string | null;
}

export interface TrialRow {
  trialDbId: string;
  trialName: string | null;
  programDbId: string | null;
  programName: string | null;
  commonCropName: string | null;
  startDate: string | null;
  endDate: string | null;
  studyCount: number;
}

export interface StudyRow {
  studyDbId: string;
  studyName: string | null;
  studyCode: string | null;
  studyType: string | null;
  trialDbId: string | null;
  trialName: string | null;
  programDbId: string | null;
  programName: string | null;
  locationDbId: string | null;
  locationName: string | null;
  seasons: { seasonDbId: string; label: string }[];
  startDate: string | null;
  endDate: string | null;
  commonCropName: string | null;
}

export interface LocationRow {
  locationDbId: string;
  locationName: string | null;
  abbreviation: string | null;
  countryCode: string | null;
  countryName: string | null;
  locationType: string | null;
  instituteName: string | null;
  coordinates: Point | null;
  studyCount: number;
}

/** The reference lists a list may join: names by DbId. */
export interface References {
  programs: readonly BrapiProgram[];
  trials: readonly BrapiTrial[];
  studies: readonly BrapiStudy[];
  locations: readonly BrapiLocation[];
  /** `undefined`: the server does not offer `GET seasons`, so there is no season facet. */
  seasons?: readonly BrapiSeason[] | undefined;
}

const nameMap = <T>(
  items: readonly T[],
  id: (item: T) => string,
  name: (item: T) => string | null | undefined,
) => new Map(items.map((item) => [id(item), name(item) ?? null] as const));

export const seasonLabel = (season: BrapiSeason): string =>
  [season.seasonName, season.year]
    .filter((part) => part !== null && part !== undefined)
    .join(' ') || season.seasonDbId;

const countBy = (values: readonly (string | null | undefined)[]) => {
  const counts = new Map<string, number>();
  for (const value of values) if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
};

/** A facet whose values are names or codes as written: the value is its own label. */
const plain = <Row>(id: string, values: (row: Row) => readonly (string | null | undefined)[]) => ({
  id,
  values,
  label: (value: string) => value,
});

const labelled = <Row>(
  id: string,
  values: (row: Row) => readonly (string | null | undefined)[],
  names: ReadonlyMap<string, string | null>,
) => ({ id, values, label: (value: string) => names.get(value) ?? value });

// ---- Programs ----

export function programRows(programs: readonly BrapiProgram[]): ProgramRow[] {
  return programs.map((p) => ({
    programDbId: p.programDbId,
    programName: p.programName ?? null,
    abbreviation: p.abbreviation ?? null,
    commonCropName: p.commonCropName ?? null,
    programType: p.programType ?? null,
  }));
}

export const PROGRAM_FACETS = ['crop', 'type'] as const;
export const PROGRAM_SORTS = ['name', 'abbreviation', 'crop', 'type'] as const;

export const programSpec: ListSpec<ProgramRow> = {
  facets: [plain('crop', (r) => [r.commonCropName]), plain('type', (r) => [r.programType])],
  text: (r) => [r.programName, r.abbreviation],
  sorts: {
    name: (r) => r.programName ?? r.programDbId,
    abbreviation: (r) => r.abbreviation,
    crop: (r) => r.commonCropName,
    type: (r) => r.programType,
  },
  key: (r) => r.programDbId,
};

// ---- Trials ----

export function trialRows(refs: Pick<References, 'trials' | 'programs' | 'studies'>): TrialRow[] {
  const programNames = nameMap(
    refs.programs,
    (p) => p.programDbId,
    (p) => p.programName,
  );
  const studies = countBy(refs.studies.map((s) => s.trialDbId));
  return refs.trials.map((t) => ({
    trialDbId: t.trialDbId,
    trialName: t.trialName ?? null,
    programDbId: t.programDbId ?? null,
    programName:
      t.programName ?? (t.programDbId ? (programNames.get(t.programDbId) ?? null) : null),
    commonCropName: t.commonCropName ?? null,
    startDate: t.startDate ?? null,
    endDate: t.endDate ?? null,
    studyCount: studies.get(t.trialDbId) ?? 0,
  }));
}

export const TRIAL_FACETS = ['program', 'location', 'crop'] as const;
export const TRIAL_SORTS = ['name', 'program', 'startDate', 'endDate', 'studies'] as const;

export function trialSpec(
  refs: Pick<References, 'programs' | 'studies' | 'locations'>,
): ListSpec<TrialRow> {
  const programNames = nameMap(
    refs.programs,
    (p) => p.programDbId,
    (p) => p.programName,
  );
  const locationNames = nameMap(
    refs.locations,
    (l) => l.locationDbId,
    (l) => l.locationName,
  );
  for (const study of refs.studies) {
    if (study.locationDbId && !locationNames.get(study.locationDbId))
      locationNames.set(study.locationDbId, study.locationName ?? null);
  }
  // A trial has no location in BrAPI 2.1: it is where its studies are.
  const locationsOf = new Map<string, string[]>();
  for (const study of refs.studies) {
    if (!study.trialDbId || !study.locationDbId) continue;
    const list = locationsOf.get(study.trialDbId) ?? [];
    list.push(study.locationDbId);
    locationsOf.set(study.trialDbId, list);
  }
  return {
    facets: [
      labelled('program', (r: TrialRow) => [r.programDbId], programNames),
      labelled('location', (r: TrialRow) => locationsOf.get(r.trialDbId) ?? [], locationNames),
      plain('crop', (r: TrialRow) => [r.commonCropName]),
    ],
    text: (r) => [r.trialName],
    sorts: {
      name: (r) => r.trialName ?? r.trialDbId,
      program: (r) => r.programName,
      startDate: (r) => r.startDate,
      endDate: (r) => r.endDate,
      studies: (r) => r.studyCount,
    },
    key: (r) => r.trialDbId,
  };
}

// ---- Studies ----

export function studyRows(refs: References): StudyRow[] {
  const trials = new Map(refs.trials.map((t) => [t.trialDbId, t] as const));
  const programNames = nameMap(
    refs.programs,
    (p) => p.programDbId,
    (p) => p.programName,
  );
  const locationNames = nameMap(
    refs.locations,
    (l) => l.locationDbId,
    (l) => l.locationName,
  );
  const seasons = new Map((refs.seasons ?? []).map((s) => [s.seasonDbId, seasonLabel(s)] as const));
  return refs.studies.map((s) => {
    const trial = s.trialDbId ? trials.get(s.trialDbId) : undefined;
    // The 2.1 study has no program: it comes through its trial (ADR-0005, context).
    const programDbId = trial?.programDbId ?? null;
    return {
      studyDbId: s.studyDbId,
      studyName: s.studyName ?? null,
      studyCode: s.studyCode ?? null,
      studyType: s.studyType ?? null,
      trialDbId: s.trialDbId ?? null,
      trialName: s.trialName ?? trial?.trialName ?? null,
      programDbId,
      programName:
        trial?.programName ?? (programDbId ? (programNames.get(programDbId) ?? null) : null),
      locationDbId: s.locationDbId ?? null,
      locationName:
        s.locationName ?? (s.locationDbId ? (locationNames.get(s.locationDbId) ?? null) : null),
      seasons: (s.seasons ?? []).map((id) => ({ seasonDbId: id, label: seasons.get(id) ?? id })),
      startDate: s.startDate ?? null,
      endDate: s.endDate ?? null,
      commonCropName: s.commonCropName ?? null,
    };
  });
}

export const STUDY_FACETS = ['program', 'trial', 'location', 'type', 'season', 'crop'] as const;
export const STUDY_SORTS = [
  'name',
  'type',
  'trial',
  'program',
  'location',
  'startDate',
  'endDate',
] as const;

/** The spec of the study list; without `refs.seasons` (no `GET seasons`) it has no season facet. */
export function studySpec(refs: References, rows: readonly StudyRow[]): ListSpec<StudyRow> {
  const fromRows = (id: (r: StudyRow) => string | null, name: (r: StudyRow) => string | null) => {
    const names = new Map<string, string | null>();
    for (const row of rows) {
      const key = id(row);
      if (key && !names.get(key)) names.set(key, name(row));
    }
    return names;
  };
  const seasons = new Map((refs.seasons ?? []).map((s) => [s.seasonDbId, seasonLabel(s)] as const));
  return {
    facets: [
      labelled(
        'program',
        (r: StudyRow) => [r.programDbId],
        fromRows(
          (r) => r.programDbId,
          (r) => r.programName,
        ),
      ),
      labelled(
        'trial',
        (r: StudyRow) => [r.trialDbId],
        fromRows(
          (r) => r.trialDbId,
          (r) => r.trialName,
        ),
      ),
      labelled(
        'location',
        (r: StudyRow) => [r.locationDbId],
        fromRows(
          (r) => r.locationDbId,
          (r) => r.locationName,
        ),
      ),
      plain('type', (r: StudyRow) => [r.studyType]),
      ...(refs.seasons
        ? [
            {
              id: 'season',
              values: (r: StudyRow) => r.seasons.map((season) => season.seasonDbId),
              label: (value: string) => seasons.get(value) ?? value,
            },
          ]
        : []),
      plain('crop', (r: StudyRow) => [r.commonCropName]),
    ],
    text: (r) => [r.studyName, r.studyCode],
    sorts: {
      name: (r) => r.studyName ?? r.studyDbId,
      type: (r) => r.studyType,
      trial: (r) => r.trialName,
      program: (r) => r.programName,
      location: (r) => r.locationName,
      startDate: (r) => r.startDate,
      endDate: (r) => r.endDate,
    },
    key: (r) => r.studyDbId,
  };
}

// ---- Locations ----

export function locationRows(refs: Pick<References, 'locations' | 'studies'>): LocationRow[] {
  const studies = countBy(refs.studies.map((s) => s.locationDbId));
  return refs.locations.map((l) => ({
    locationDbId: l.locationDbId,
    locationName: l.locationName ?? null,
    abbreviation: l.abbreviation ?? null,
    countryCode: l.countryCode ?? null,
    countryName: l.countryName ?? null,
    locationType: l.locationType ?? null,
    instituteName: l.instituteName ?? null,
    coordinates: pointOf(l.coordinates),
    studyCount: studies.get(l.locationDbId) ?? 0,
  }));
}

export const LOCATION_FACETS = ['country', 'type'] as const;
export const LOCATION_SORTS = ['name', 'country', 'type', 'studies'] as const;

export function locationSpec(rows: readonly LocationRow[]): ListSpec<LocationRow> {
  const countryNames = new Map<string, string | null>();
  for (const row of rows) {
    const key = row.countryCode ?? row.countryName;
    if (key && !countryNames.get(key)) countryNames.set(key, row.countryName ?? row.countryCode);
  }
  return {
    facets: [
      labelled('country', (r: LocationRow) => [r.countryCode ?? r.countryName], countryNames),
      plain('type', (r: LocationRow) => [r.locationType]),
    ],
    text: (r) => [r.locationName, r.abbreviation, r.instituteName],
    sorts: {
      name: (r) => r.locationName ?? r.locationDbId,
      country: (r) => r.countryName ?? r.countryCode,
      type: (r) => r.locationType,
      studies: (r) => r.studyCount,
    },
    key: (r) => r.locationDbId,
  };
}
