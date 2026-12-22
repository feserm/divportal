// The BrAPI envelope, checked at run time (DivPortal ADR-0004, section 1). Only the envelope: the fields of the
// entities are typed by the generated types and not checked, because servers fill them unevenly; a feature module
// checks the few fields it relies on itself. Unknown keys are kept.
import { z } from '@divportal/contracts';

const count = z.number().int().min(0);

export const paginationSchema = z.looseObject({
  currentPage: count.nullish(),
  pageSize: count.nullish(),
  totalCount: count.nullish(),
  totalPages: count.nullish(),
});

const statusSchema = z.looseObject({
  message: z.string().nullish(),
  messageType: z.string().nullish(),
});

export const envelopeSchema = z.looseObject({
  metadata: z.looseObject({
    pagination: paginationSchema.nullish(),
    status: z.array(statusSchema).nullish(),
    datafiles: z.array(z.unknown()).nullish(),
  }),
  result: z.unknown(),
});

export const listResultSchema = z.looseObject({ data: z.array(z.unknown()) });

export type Envelope = z.output<typeof envelopeSchema>;
export type Pagination = z.output<typeof paginationSchema>;

/** Whether the server marked the answer as an error in `metadata.status` (such an answer is never cached). */
export const reportsError = (envelope: Envelope): boolean =>
  (envelope.metadata.status ?? []).some((status) => status.messageType?.toUpperCase() === 'ERROR');
