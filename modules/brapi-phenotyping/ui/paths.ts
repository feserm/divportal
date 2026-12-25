// The addresses of brapi.phenotyping's pages, built from server-local DbIds (the rule of brapi.germplasm's paths). A
// DbId that cannot be one path segment (a `/` or `\`, `.` or `..`, a control character, over 200 characters) has no
// page: the caller shows it without a link.
// eslint-disable-next-line no-control-regex
const UNSAFE = /[/\\\u0000-\u001f\u007f]/;

const segment = (id: string) =>
  id === '' || id === '.' || id === '..' || id.length > 200 || UNSAFE.test(id)
    ? null
    : encodeURIComponent(id);

/** `/variables/<observationVariableDbId>`, or `null` when the DbId cannot be a path segment. */
export function variablePath(observationVariableDbId: string): string | null {
  const id = segment(observationVariableDbId);
  return id === null ? null : `/variables/${id}`;
}

/** `/trials/<trialDbId>/results`, or `null` when the DbId cannot be a path segment. */
export function resultsPath(trialDbId: string): string | null {
  const id = segment(trialDbId);
  return id === null ? null : `/trials/${id}/results`;
}

/** A variable's distribution in a trial's results, or `null` when a DbId cannot be a path segment. */
export function distributionPath(
  trialDbId: string,
  observationVariableDbId: string,
): string | null {
  const trial = segment(trialDbId);
  const variable = segment(observationVariableDbId);
  return trial === null || variable === null
    ? null
    : `/trials/${trial}/results/variables/${variable}`;
}

/** `/observationunits/<observationUnitDbId>`, or `null` when the DbId cannot be a path segment. */
export function unitPath(observationUnitDbId: string): string | null {
  const id = segment(observationUnitDbId);
  return id === null ? null : `/observationunits/${id}`;
}

/** brapi.germplasm's `/germplasm/<germplasmDbId>` (the caller checks that the module is on). */
export function germplasmPath(germplasmDbId: string): string | null {
  const id = segment(germplasmDbId);
  return id === null ? null : `/germplasm/${id}`;
}

/** brapi.core's `/studies/<studyDbId>`. */
export function studyPath(studyDbId: string): string | null {
  const id = segment(studyDbId);
  return id === null ? null : `/studies/${id}`;
}

/** The parameters the results and the distribution share; the rest (sort, page, columns) belong to the table. */
export const SHARED_FILTERS = ['f.study', 'f.location', 'f.season', 'level', 'agg', 'at'] as const;

/** `search` with only the shared filters, so a link from the table to a distribution (or back) keeps them. */
export function sharedSearch(search: string, extra: Record<string, string> = {}): string {
  const from = new URLSearchParams(search);
  const to = new URLSearchParams();
  for (const key of SHARED_FILTERS) for (const value of from.getAll(key)) to.append(key, value);
  for (const [key, value] of Object.entries(extra)) to.set(key, value);
  const query = to.toString();
  return query ? `?${query}` : '';
}
