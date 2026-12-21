import { defineProfile } from '@divportal/kernel';

// Profile `full`: every module of DivPortal, in dependency order. The core modules come from Scorpion
// (DivPortal ADR-0002); the BrAPI, collection and analysis modules join from M2 on (docs/implementation.md).
//
// Modules:
//   Core: core.authz, core.settings, core.blob, core.notifications, core.identity, core.audit, core.ui-shell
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
  ],
});
