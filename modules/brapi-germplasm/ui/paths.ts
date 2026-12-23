// The addresses of germplasm and study pages built from server-local DbIds (DivPortal ADR-0006, section 6). A DbId
// that cannot be one path segment (a `/`, `.` or `..`, a control character, over 200 characters) has no page: the
// caller shows it without a link. `brapi.client` encodes DbIds itself when it calls the BrAPI server.
// eslint-disable-next-line no-control-regex
const UNSAFE = /[/\u0000-\u001f\u007f]/;

const segment = (id: string) =>
  id === '' || id === '.' || id === '..' || id.length > 200 || UNSAFE.test(id)
    ? null
    : encodeURIComponent(id);

/** `/germplasm/<germplasmDbId>`, or `null` when the DbId cannot be a path segment. */
export function germplasmPath(germplasmDbId: string): string | null {
  const id = segment(germplasmDbId);
  return id === null ? null : `/germplasm/${id}`;
}

/** brapi.core's `/studies/<studyDbId>`, or `null` when the DbId cannot be a path segment. */
export function studyPath(studyDbId: string): string | null {
  const id = segment(studyDbId);
  return id === null ? null : `/studies/${id}`;
}
