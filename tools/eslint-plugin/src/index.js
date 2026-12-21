import { moduleBoundaries } from './module-boundaries.js';

/** Local ESLint rules for the DivPortal repository. */
const plugin = {
  meta: { name: '@divportal/eslint-plugin' },
  rules: {
    'module-boundaries': moduleBoundaries,
  },
};

export default plugin;

export { LOADER_FILES, loaderSelectors, UI_FILES, uiSelectors } from './ui-rules.js';
