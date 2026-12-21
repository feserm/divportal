// A BrAPI call as a module declares it: a `{ service, method }` pair spelled as `/serverinfo` spells it
// (DivPortal ADR-0003, section 1). Shared by the kernel (capability gating), `brapi.client`, the feature
// modules and the web app. Matching against a server's answer is the kernel's.
import { z } from '@hono/zod-openapi';

export const BRAPI_METHODS = ['GET', 'POST', 'PUT', 'DELETE'] as const;
export type BrapiMethod = (typeof BRAPI_METHODS)[number];

/** One segment: a word (`search`, `germplasm`, `observationunits`) or a path parameter in braces (`{studyDbId}`). */
const SEGMENT = /^(?:[A-Za-z][A-Za-z0-9_-]*|\{[A-Za-z][A-Za-z0-9_]*\})$/;

/**
 * `studies`, `search/germplasm`, `studies/{studyDbId}`: no leading or trailing slash, no `brapi/v2/`
 * prefix. A module never depends on how a server spells it; the kernel normalises the server's side.
 */
export const brapiServiceSchema = z
  .string()
  .min(1)
  .max(200)
  .refine(
    (service) => !service.startsWith('brapi/') && service.split('/').every((s) => SEGMENT.test(s)),
    'must be spelled as /serverinfo spells it, e.g. "search/germplasm" or "studies/{studyDbId}" (no slashes at either end, no "brapi/v2/" prefix)',
  );

export const brapiCallSchema = z.strictObject({
  service: brapiServiceSchema,
  method: z.enum(BRAPI_METHODS),
});

export type BrapiCall = z.output<typeof brapiCallSchema>;

/** `GET studies`: how a call is shown to people and named in messages. */
export const formatCall = (call: BrapiCall): string => `${call.method} ${call.service}`;

/** A key that is equal for two equal calls, as written in a manifest. */
export const callKey = (call: BrapiCall): string => `${call.method} ${call.service}`;
