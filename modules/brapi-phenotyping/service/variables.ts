// The observation variables of the BrAPI server (DivPortal ADR-0009, section 5): the list, read whole and filtered in
// the module like brapi.core's catalogue, and one variable with its trait, method, scale and ontology references.
import { DomainError, NotFound, type Actor } from '@divportal/contracts';
import {
  runList,
  type ListQuery,
  type ListResult,
  type ListSpec,
} from '@divportal/contracts/catalogue';
import { asProblem, linkOf, readOne, type BrapiClient } from '@divportal/brapi-client/public';
import type { AuthzService } from '@divportal/core-authz/public';
import { CALLS, PERMISSION_READ } from './calls.ts';
import { dataTypeOf, type Category, type DataType } from './values.ts';

export const BRAPI_LIST_TOO_LARGE = 'brapi-list-too-large';
export const VARIABLE_MEMO_MS = 30_000;

export class VariablesTooMany extends DomainError {
  constructor(limit: number) {
    super(
      409,
      'Conflict',
      `The BrAPI server has more variables than this instance lists (${limit}). An administrator can raise the limit in the settings of brapi.phenotyping.`,
      undefined,
      BRAPI_LIST_TOO_LARGE,
    );
  }
}

/** A text or URL with its link when it may be one (`linkOf`: `http(s)` and DOIs only). */
export interface Linked {
  text: string;
  href: string | null;
}

export interface OntologyView {
  ontologyName: string | null;
  version: string | null;
  links: (Linked & { type: string | null })[];
}

export interface VariableSummary {
  observationVariableDbId: string;
  observationVariableName: string;
  traitName: string | null;
  traitClass: string | null;
  methodName: string | null;
  scaleName: string | null;
  dataType: DataType;
  /** The units of a numerical scale (`scale.units`), or `null`. */
  units: string | null;
  decimalPlaces: number | null;
  categories: Category[];
  commonCropName: string | null;
  synonyms: string[];
}

export interface VariableDetail extends VariableSummary {
  observationVariablePUI: Linked | null;
  growthStage: string | null;
  contextOfUse: string[];
  institution: string | null;
  scientist: string | null;
  status: string | null;
  documentation: Linked | null;
  ontology: OntologyView | null;
  trait: {
    description: string | null;
    entity: string | null;
    attribute: string | null;
    mainAbbreviation: string | null;
    alternativeAbbreviations: string[];
    pui: Linked | null;
    ontology: OntologyView | null;
  };
  method: {
    methodClass: string | null;
    description: string | null;
    formula: string | null;
    bibliographicalReference: string | null;
    pui: Linked | null;
    ontology: OntologyView | null;
  };
  scale: {
    pui: Linked | null;
    minimumValue: string | null;
    maximumValue: string | null;
    ontology: OntologyView | null;
  };
}

type Json = Record<string, unknown>;
const record = (value: unknown): Json =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {};
const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value : null;
const texts = (value: unknown): string[] =>
  Array.isArray(value) ? value.map(text).filter((item) => item !== null) : [];
const linked = (value: unknown): Linked | null => {
  const given = text(value);
  return given === null ? null : { text: given, href: linkOf(given) ?? null };
};
const numberText = (value: unknown): string | null =>
  typeof value === 'number' && Number.isFinite(value) ? String(value) : text(value);

function categoriesOf(scale: Json): Category[] {
  const categories = record(scale.validValues).categories;
  if (!Array.isArray(categories)) return [];
  return categories
    .map((raw) => {
      // BrAPI 2.1 gives `{ value, label }`; a bare string is accepted as its value.
      if (typeof raw === 'string') return { value: raw, label: null };
      const category = record(raw);
      const value = numberText(category.value);
      return value === null ? null : { value, label: text(category.label) };
    })
    .filter((category) => category !== null);
}

function ontologyOf(value: unknown): OntologyView | null {
  const reference = record(value);
  if (Object.keys(reference).length === 0) return null;
  const links = Array.isArray(reference.documentationLinks)
    ? reference.documentationLinks
        .map((raw) => {
          const link = record(raw);
          const url = text(link.URL) ?? text(link.url);
          return url === null
            ? null
            : { text: url, href: linkOf(url) ?? null, type: text(link.type) };
        })
        .filter((link) => link !== null)
    : [];
  return { ontologyName: text(reference.ontologyName), version: text(reference.version), links };
}

/** A BrAPI `ObservationVariable` as the list shows it; `null` without an id. */
export function summaryOf(raw: unknown): VariableSummary | null {
  const variable = record(raw);
  const id = text(variable.observationVariableDbId);
  if (id === null) return null;
  const trait = record(variable.trait);
  const method = record(variable.method);
  const scale = record(variable.scale);
  const decimalPlaces = scale.decimalPlaces;
  return {
    observationVariableDbId: id,
    observationVariableName: text(variable.observationVariableName) ?? id,
    traitName: text(trait.traitName),
    traitClass: text(trait.traitClass),
    methodName: text(method.methodName),
    scaleName: text(scale.scaleName),
    dataType: dataTypeOf(scale.dataType),
    units: text(scale.units),
    decimalPlaces:
      typeof decimalPlaces === 'number' && Number.isInteger(decimalPlaces) && decimalPlaces >= 0
        ? decimalPlaces
        : null,
    categories: categoriesOf(scale),
    commonCropName: text(variable.commonCropName),
    synonyms: texts(variable.synonyms),
  };
}

export function detailOf(raw: unknown): VariableDetail | null {
  const summary = summaryOf(raw);
  if (!summary) return null;
  const variable = record(raw);
  const trait = record(variable.trait);
  const method = record(variable.method);
  const scale = record(variable.scale);
  const validValues = record(scale.validValues);
  return {
    ...summary,
    observationVariablePUI: linked(variable.observationVariablePUI),
    growthStage: text(variable.growthStage),
    contextOfUse: texts(variable.contextOfUse),
    institution: text(variable.institution),
    scientist: text(variable.scientist),
    status: text(variable.status),
    documentation: linked(variable.documentationURL),
    ontology: ontologyOf(variable.ontologyReference),
    trait: {
      description: text(trait.traitDescription),
      entity: text(trait.entity),
      attribute: text(trait.attribute),
      mainAbbreviation: text(trait.mainAbbreviation),
      alternativeAbbreviations: texts(trait.alternativeAbbreviations),
      pui: linked(trait.traitPUI),
      ontology: ontologyOf(trait.ontologyReference),
    },
    method: {
      methodClass: text(method.methodClass),
      description: text(method.description),
      formula: text(method.formula),
      bibliographicalReference: text(method.bibliographicalReference),
      pui: linked(method.methodPUI),
      ontology: ontologyOf(method.ontologyReference),
    },
    scale: {
      pui: linked(scale.scalePUI),
      minimumValue: numberText(validValues.minimumValue ?? validValues.min),
      maximumValue: numberText(validValues.maximumValue ?? validValues.max),
      ontology: ontologyOf(scale.ontologyReference),
    },
  };
}

const VARIABLE_ENTITY = {
  one: CALLS.variable,
  list: CALLS.variables,
  key: 'observationVariableDbId',
};

export const VARIABLE_FACETS = ['dataType', 'traitClass', 'crop'] as const;
export const VARIABLE_SORTS = ['name', 'trait', 'dataType'] as const;

const VARIABLE_LIST: ListSpec<VariableSummary> = {
  facets: [
    { id: 'dataType', values: (row) => [row.dataType], label: (value) => value },
    { id: 'traitClass', values: (row) => [row.traitClass], label: (value) => value },
    { id: 'crop', values: (row) => [row.commonCropName], label: (value) => value },
  ],
  text: (row) => [
    row.observationVariableName,
    row.traitName,
    row.methodName,
    row.scaleName,
    ...row.synonyms,
  ],
  sorts: {
    name: (row) => row.observationVariableName,
    trait: (row) => row.traitName,
    dataType: (row) => row.dataType,
  },
  key: (row) => row.observationVariableDbId,
};

export interface VariablesService {
  list(actor: Actor, query: ListQuery): Promise<ListResult<VariableSummary>>;
  one(actor: Actor, observationVariableDbId: string): Promise<VariableDetail>;
  /** Every variable by id, for the results view; checks no permission (the caller did). */
  byId(): Promise<Map<string, VariableSummary>>;
  forget(): void;
}

export function createVariablesService(deps: {
  authz: AuthzService;
  client: () => BrapiClient;
  limit: () => Promise<number>;
  memoMs?: number;
  now?: () => number;
}): VariablesService {
  const memoMs = deps.memoMs ?? VARIABLE_MEMO_MS;
  const now = deps.now ?? Date.now;
  let memo: { at: number; rows: Promise<VariableSummary[]> } | undefined;

  async function read(): Promise<VariableSummary[]> {
    const limit = await deps.limit();
    const rows: VariableSummary[] = [];
    for await (const page of deps.client().pages(CALLS.variables, { pageSize: 1000 })) {
      for (const raw of page.data) {
        const row = summaryOf(raw);
        if (row) rows.push(row);
      }
      if (rows.length > limit) throw new VariablesTooMany(limit);
    }
    return rows;
  }

  function all(): Promise<VariableSummary[]> {
    if (memo && now() - memo.at < memoMs) return memo.rows;
    const rows = read();
    memo = memoMs > 0 ? { at: now(), rows } : undefined;
    // A failed read is not remembered.
    rows.catch(() => {
      if (memo?.rows === rows) memo = undefined;
    });
    return rows;
  }

  return {
    async list(actor, query) {
      await deps.authz.require(actor, PERMISSION_READ);
      return asProblem(async () => runList(await all(), VARIABLE_LIST, query));
    },
    async one(actor, observationVariableDbId) {
      await deps.authz.require(actor, PERMISSION_READ);
      const raw = await asProblem(() =>
        readOne(deps.client(), VARIABLE_ENTITY, observationVariableDbId),
      );
      const detail = raw === undefined ? null : detailOf(raw);
      if (!detail) throw new NotFound('The BrAPI server has no such variable.');
      return detail;
    },
    async byId() {
      return new Map((await all()).map((row) => [row.observationVariableDbId, row]));
    },
    forget() {
      memo = undefined;
    },
  };
}
