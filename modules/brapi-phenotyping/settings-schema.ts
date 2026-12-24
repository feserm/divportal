// The settings of brapi.phenotyping (DivPortal ADR-0009, sections 2 and 5). The operator changes them in the generic
// settings form, `/admin/settings/brapi.phenotyping`.
import { z } from '@divportal/contracts';

export const DEFAULT_RESULTS_LIMIT = 200_000;
export const DEFAULT_VARIABLE_LIMIT = 5000;

export const settingsSchema = z.strictObject({
  resultsLimit: z.number().int().min(1000).max(1_000_000).default(DEFAULT_RESULTS_LIMIT).meta({
    title: 'Most observations per results view',
    description:
      'A results view reads every observation of its studies. Above this many, it says so and asks for fewer studies instead of showing part of them. Every user shares the same request budget of the BrAPI server.',
  }),
  variableLimit: z.number().int().min(1).max(100_000).default(DEFAULT_VARIABLE_LIMIT).meta({
    title: 'Most variables in the list',
    description:
      'The variable list reads every variable of the BrAPI server once and filters it here, which costs one request per 1,000 variables. A list with more says so instead of showing part of them.',
  }),
});

export type BrapiPhenotypingSettings = z.infer<typeof settingsSchema>;
