// A fixture module that declares the vocabulary `stage`, for the tests of the vocabulary routes. DivPortal's
// core.settings declares no vocabulary of its own (Scorpion's built-in ones were removed, DivPortal ADR-0002), so a
// test that needs terms brings a module that contributes them, as a feature module will.
import { defineModule } from '@divportal/kernel';

export const STAGE_TERMS = ['DEV', 'DEMO', 'PROD', 'TERM'] as const;

export const stageVocabularyModule = {
  id: 'fix.stage',
  manifest: defineModule({
    id: 'fix.stage',
    version: '1.0.0',
    contributes: {
      vocabulary: [
        {
          id: 'stage',
          description: 'Lifecycle stage of a thing',
          terms: [
            { key: 'DEV', labels: { en: 'Development' }, sortOrder: 10 },
            { key: 'DEMO', labels: { en: 'Demonstrator' }, sortOrder: 20 },
            { key: 'PROD', labels: { en: 'Production' }, sortOrder: 30 },
            { key: 'TERM', labels: { en: 'Terminated' }, sortOrder: 40 },
          ],
        },
      ],
    },
  }),
};
