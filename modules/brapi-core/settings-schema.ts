// The settings of brapi.core (DivPortal ADR-0005, section 2). The operator changes them in the generic settings form,
// `/admin/settings/brapi.core`.
import { z } from '@divportal/contracts';

export const DEFAULT_CATALOGUE_LIMIT = 5000;

export const settingsSchema = z.strictObject({
  catalogueLimit: z.number().int().min(1).max(100_000).default(DEFAULT_CATALOGUE_LIMIT).meta({
    title: 'Most rows per list',
    description:
      'The lists read every program, trial, study or location of the BrAPI server once and filter them here, which costs one request per 1,000 rows. A list with more rows than this says so instead of showing part of them. Raise it for a large server; every user shares the same request budget.',
  }),
});

export type BrapiCoreSettings = z.infer<typeof settingsSchema>;
