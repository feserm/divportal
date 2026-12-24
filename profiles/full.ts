import { defineProfile } from '@divportal/kernel';

// Profile `full`: every module of DivPortal, in dependency order. The core modules come from Scorpion
// (DivPortal ADR-0002); the BrAPI, collection and analysis modules join from M2 on (docs/implementation.md).
//
// Modules:
//   Core: core.authz, core.settings, core.blob, core.notifications, core.identity, core.audit, core.ui-shell
//   Operations: public-api (the shell of the public API: its document and CORS settings; DivPortal ADR-0002)
//   BrAPI: brapi.client (the only code that talks to the BrAPI server; DivPortal ADR-0004),
//          brapi.core (programs, trials, studies and locations; DivPortal ADR-0005),
//          brapi.germplasm (germplasm search and page; DivPortal ADR-0006),
//          brapi.phenotyping (variables and trial results; DivPortal ADR-0009)
export default defineProfile({
  name: 'full',
  modules: [
    'core.authz',
    'core.settings',
    'core.blob',
    'core.notifications',
    'core.identity',
    'core.audit',
    'core.ui-shell',
    'public-api',
    'brapi.client',
    'brapi.core',
    'brapi.germplasm',
    'brapi.phenotyping',
  ],
});
