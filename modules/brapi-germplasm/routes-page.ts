// The internal routes of the germplasm page (DivPortal ADR-0006, sections 3, 4, 7 and 8): one germplasm with the
// sections the caller sees, the data of its two own sections, and the germplasm of a study for brapi.core's study
// page. Thin: parse, call one service method, map the result. Every route needs `brapi.germplasm.read`; a section's
// route answers 404 when the server does not offer its call.
import { createRoute, z, type Actor, type AppEnv, type RouteHandler } from '@divportal/contracts';
import type { SectionView } from '@divportal/contracts/sections';
import type { RouteRegistrar } from '@divportal/kernel';
import type { PageService } from './service/page.ts';
import { PERMISSION_READ } from './service/search.ts';

const text = z.string().nullable();

/** A DbId in a path: what the BrAPI server gives, bounded; the shell's path check keeps `/` and `..` out. */
const dbId = (name: string, description: string) =>
  z
    .string()
    .min(1)
    .max(200)
    .openapi({ param: { name, in: 'path' } })
    .describe(description);

const germplasmParams = z.object({
  germplasmDbId: dbId(
    'germplasmDbId',
    'The germplasm as the BrAPI server identifies it (server-local).',
  ),
});
const studyParams = z.object({
  studyDbId: dbId('studyDbId', 'The study as the BrAPI server identifies it (server-local).'),
});

const point = { latitude: z.number(), longitude: z.number() };

const pageSchema = z
  .object({
    germplasmDbId: z.string(),
    germplasmName: text,
    defaultDisplayName: text,
    germplasmPUI: text,
    puiLink: text.describe('The PUI as a link: only an `http(s)` address or a DOI.'),
    accessionNumber: text,
    scientificName: text,
    speciesAuthority: text,
    subtaxaAuthority: text,
    commonCropName: text,
    instituteCode: text,
    instituteName: text,
    biologicalStatusCode: text,
    biologicalStatus: text,
    acquisitionDate: text,
    pedigree: text,
    seedSource: text,
    seedSourceDescription: text,
    collection: text,
    breedingMethodName: text,
    documentationURL: text.describe('Only an `http` or `https` address.'),
    countryOfOriginCode: text,
    synonyms: z.array(z.object({ synonym: z.string(), type: text })),
    donors: z.array(z.object({ donorAccessionNumber: text, donorInstituteCode: text })),
    storageTypes: z.array(z.object({ code: text, description: text })),
    taxonIds: z.array(z.object({ sourceName: text, taxonId: z.string(), link: text })),
    origin: z.object({
      points: z.array(z.object({ ...point, uncertainty: text })),
      withoutCoordinates: z.int().min(0),
    }),
    sections: z
      .array(z.object({ id: z.string(), label: z.string(), component: z.string() }))
      .describe('The sections of the registry `germplasm.section` the caller sees, in order.'),
  })
  .openapi('GermplasmPage');

const passportSchema = z
  .object({
    passport: z
      .object({
        facts: z.array(
          z.object({
            key: z.string().describe('The line, as the message key `germplasm.mcpd.<key>`.'),
            value: z.string(),
            link: text,
          }),
        ),
        collectingSite: z.object(point).nullable(),
      })
      .nullable()
      .describe('`null` when the server has no passport for this germplasm.'),
  })
  .openapi('GermplasmPassport');

const studiesSchema = z
  .object({
    studies: z.array(
      z.object({
        studyDbId: z.string(),
        studyName: text,
        trialName: text,
        locationName: text,
        units: z.int().min(0),
      }),
    ),
    linkable: z.boolean().describe("Whether the studies link to brapi.core's study page."),
    totalUnits: z.int().min(0),
    complete: z.boolean().describe('Whether every unit was read (at most 5,000).'),
    outsideStudy: z.int().min(0),
  })
  .openapi('GermplasmStudies');

const inStudySchema = z
  .object({
    germplasm: z.array(
      z.object({
        germplasmDbId: z.string(),
        germplasmName: text,
        germplasmPUI: text,
        units: z.int().min(0),
      }),
    ),
    totalUnits: z.int().min(0),
    complete: z.boolean(),
    withoutGermplasm: z.int().min(0),
  })
  .openapi('StudyGermplasm');

const failures = {
  502: {
    description:
      'The BrAPI server cannot be reached or answered wrongly (problem `brapi-unavailable`).',
  },
  503: {
    description:
      'The BrAPI server is busy; `Retry-After` says when to try again (problem `brapi-busy`).',
  },
};

const json = <S extends z.ZodType>(schema: S, description: string) => ({
  description,
  content: { 'application/json': { schema } },
});

export const germplasmRoute = createRoute({
  method: 'get',
  path: '/germplasm/{germplasmDbId}',
  permission: PERMISSION_READ,
  request: { params: germplasmParams },
  responses: {
    200: json(pageSchema, 'One germplasm, with the sections of its page the caller sees.'),
    404: { description: 'The BrAPI server has no germplasm with this identifier.' },
    ...failures,
  },
});

export const passportRoute = createRoute({
  method: 'get',
  path: '/germplasm/{germplasmDbId}/mcpd',
  permission: PERMISSION_READ,
  request: { params: germplasmParams },
  responses: {
    200: json(passportSchema, "The germplasm's MCPD passport."),
    404: { description: 'The BrAPI server does not offer `GET germplasm/{germplasmDbId}/mcpd`.' },
    ...failures,
  },
});

export const studiesRoute = createRoute({
  method: 'get',
  path: '/germplasm/{germplasmDbId}/studies',
  permission: PERMISSION_READ,
  request: { params: germplasmParams },
  responses: {
    200: json(studiesSchema, 'The studies the germplasm was observed in, from its units.'),
    404: { description: 'The BrAPI server does not offer `GET observationunits`.' },
    ...failures,
  },
});

export const inStudyRoute = createRoute({
  method: 'get',
  path: '/studies/{studyDbId}/germplasm',
  permission: PERMISSION_READ,
  request: { params: studyParams },
  responses: {
    200: json(inStudySchema, 'The germplasm of the study, from its units.'),
    404: { description: 'The BrAPI server does not offer `GET observationunits`.' },
    ...failures,
  },
});

export function registerPageRoutes(
  r: RouteRegistrar,
  deps: { page: () => PageService; sections: (actor: Actor) => Promise<SectionView[]> },
) {
  r.internal(germplasmRoute, (async (c) => {
    const actor = c.get('actor');
    const { germplasmDbId } = c.req.valid('param');
    const page = await deps.page().germplasm(actor, germplasmDbId);
    return c.json({ ...page, sections: await deps.sections(actor) }, 200);
  }) satisfies RouteHandler<typeof germplasmRoute, AppEnv>);

  r.internal(passportRoute, (async (c) => {
    const { germplasmDbId } = c.req.valid('param');
    return c.json({ passport: await deps.page().passport(c.get('actor'), germplasmDbId) }, 200);
  }) satisfies RouteHandler<typeof passportRoute, AppEnv>);

  r.internal(studiesRoute, (async (c) => {
    const { germplasmDbId } = c.req.valid('param');
    return c.json(await deps.page().studies(c.get('actor'), germplasmDbId), 200);
  }) satisfies RouteHandler<typeof studiesRoute, AppEnv>);

  r.internal(inStudyRoute, (async (c) => {
    const { studyDbId } = c.req.valid('param');
    return c.json(await deps.page().inStudy(c.get('actor'), studyDbId), 200);
  }) satisfies RouteHandler<typeof inStudyRoute, AppEnv>);
}
