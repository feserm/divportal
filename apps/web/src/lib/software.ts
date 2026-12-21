// The software's own identity, shown in the footer. It is NOT instance branding (CLAUDE.md rule 9, amended by ADR-0050):
// no setting changes it, and an operator cannot remove it. The version is read from the root package at build time.
declare const __DIVPORTAL_VERSION__: string | undefined;

// The repository has no public address yet; `url` stays undefined (the name is shown without a link) until it has one.
export const SOFTWARE: {
  name: string;
  version: string;
  url: string | undefined;
  licence: string;
  licenceUrl: string;
} = {
  name: 'DivPortal',
  version: typeof __DIVPORTAL_VERSION__ === 'string' ? __DIVPORTAL_VERSION__ : 'unknown',
  url: undefined,
  licence: 'ISC',
  licenceUrl: 'https://spdx.org/licenses/ISC.html',
};
