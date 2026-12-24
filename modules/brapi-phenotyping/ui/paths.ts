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
