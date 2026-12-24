// The only file other modules may import. A module reads BrAPI only through `ctx.deps['brapi.client']`, a view the
// kernel makes for it, which allows exactly the calls the module declared in its manifest (`brapi.requires`,
// `brapi.optional`), only reads, and only what the server offers (DivPortal ADR-0004, section 3).
//
//     const studies = ctx.deps['brapi.client'];
//     for await (const study of studies.list<BrapiSchemas['Study']>({ service: 'studies', method: 'GET' })) { … }
//     const one = await studies.get({ service: 'studies/{studyDbId}', method: 'GET' }, { path: { studyDbId } });
//     for await (const germplasm of studies.search('germplasm', { germplasmPUIs: [pui] })) { … }
//
// Every failure is a `BrapiError` with a `kind`; a missing optional call is `not-offered`, so check `may(call)` first
// where a widget depends on it.
import type { BrapiClient } from './service/client.ts';
import type { components, paths } from './generated/brapi.ts';

export type {
  BrapiClient,
  Page,
  PagingOptions,
  SearchFilter,
  SearchPageOptions,
} from './service/client.ts';
export { BrapiError, BRAPI_ERROR_KINDS, type BrapiErrorKind } from './service/errors.ts';
/** One object by its DbId, and a BrAPI failure as a route's problem (shared by the feature modules). */
export {
  asProblem,
  BRAPI_BUSY,
  BRAPI_UNAVAILABLE,
  problemOf,
  readOne,
  type Entity,
} from './service/reading.ts';
/** Which server values may become links: `http(s)` addresses and DOIs (ADR-0006, section 3). */
export { linkOf } from './service/links.ts';
/** BrAPI's GeoJSON and MCPD's decimal degrees as a point (the location map, the germplasm's origin). */
export { pointOf, pointOfDecimals, type Point } from './service/geo.ts';
/** The name of the token in the secrets store (`divportal set-secret brapi.client.token`). Never the token itself. */
export { TOKEN_SECRET } from './settings-schema.ts';

/** The paths of BrAPI 2.1, generated from the vendored specification (`pnpm brapi:types`). */
export type BrapiPaths = paths;
/** The schemas of BrAPI 2.1 (`BrapiSchemas['Study']`, `BrapiSchemas['Germplasm']`). */
export type BrapiSchemas = components['schemas'];

// Lets `ctx.deps['brapi.client']` be typed in modules that depend on this one.
declare module '@divportal/kernel' {
  interface ModuleServices {
    'brapi.client': BrapiClient;
  }
}
