// The internal routes of the study page (DivPortal ADR-0005, sections 4, 5 and 8): the study with the sections the
// caller sees, and the data of brapi.core's two sections. Thin: parse, call one service method, map the result.
// Every route needs `brapi.core.read`; a section's route answers 404 when the server does not offer its call.
import { createRoute, z, type Actor, type AppEnv, type RouteHandler } from '@divportal/contracts';
import type { RouteRegistrar } from '@divportal/kernel';
import { PERMISSION_READ } from './service/lists.ts';
import type { SectionView } from './service/sections.ts';
import type { StudyPage, StudyService } from './service/study.ts';

const text = z.string().nullable();

const params = z.object({
  studyDbId: z
    .string()
    .min(1)
    .max(200)
    .openapi({ param: { name: 'studyDbId', in: 'path' } })
    .describe('The study as the BrAPI server identifies it (server-local).'),
});

const contactSchema = z.object({
  name: text,
  type: text,
  instituteName: text,
  email: text,
  emailLink: text.describe('`mailto:` only for something that looks like an address.'),
  orcid: text,
  orcidLink: text.describe('`https://orcid.org/<id>` only for an ORCID iD.'),
});

const studyPageSchema = z
  .object({
    studyDbId: z.string(),
    studyName: text,
    studyCode: text,
    studyPUI: text,
    studyDescription: text,
    studyType: text,
    startDate: text,
    endDate: text,
    active: z.boolean().nullable(),
    commonCropName: text,
    license: text,
    documentationURL: text.describe('Only an `http` or `https` address.'),
    culturalPractices: text,
    observationUnitsDescription: text,
    experimentalDesign: text,
    growthFacility: text,
    observationLevels: z.array(z.string()),
    trial: z.object({ trialDbId: z.string(), trialName: text }).nullable(),
    program: z.object({ programDbId: z.string(), programName: text }).nullable(),
    location: z
      .object({
        locationDbId: z.string(),
        locationName: text,
        countryName: text,
        instituteName: text,
        coordinates: z.object({ latitude: z.number(), longitude: z.number() }).nullable(),
      })
      .nullable(),
    seasons: z.array(z.object({ seasonDbId: z.string(), label: z.string() })),
    contacts: z.array(contactSchema),
    sections: z
      .array(z.object({ id: z.string(), label: z.string(), component: z.string() }))
      .describe('The sections of the registry `study.section` the caller sees, in order.'),
  })
  .openapi('ExploreStudyPage');

const variablesSchema = z
  .object({
    result: z.array(
      z.object({
        observationVariableDbId: z.string(),
        name: text,
        pui: text,
        trait: text,
        method: text,
        scale: text,
        dataType: text,
      }),
    ),
  })
  .openapi('ExploreStudyVariables');

const unitsSchema = z
  .object({
    total: z.int().min(0),
    levels: z
      .array(z.object({ level: text, count: z.int().min(0) }))
      .nullable()
      .describe(
        'Units per observation level; `null` when the study has more units than the page counts.',
      ),
  })
  .openapi('ExploreStudyUnits');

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

export const studyRoute = createRoute({
  method: 'get',
  path: '/studies/{studyDbId}',
  permission: PERMISSION_READ,
  request: { params },
  responses: {
    200: {
      description: 'One study, with its trial, program, location, seasons and contacts.',
      content: { 'application/json': { schema: studyPageSchema } },
    },
    404: { description: 'The BrAPI server has no study with this identifier.' },
    ...failures,
  },
});

export const studyVariablesRoute = createRoute({
  method: 'get',
  path: '/studies/{studyDbId}/variables',
  permission: PERMISSION_READ,
  request: { params },
  responses: {
    200: {
      description: 'The variables observed in the study.',
      content: { 'application/json': { schema: variablesSchema } },
    },
    404: { description: 'The BrAPI server does not offer `GET variables`.' },
    ...failures,
  },
});

export const studyUnitsRoute = createRoute({
  method: 'get',
  path: '/studies/{studyDbId}/units',
  permission: PERMISSION_READ,
  request: { params },
  responses: {
    200: {
      description: 'How many observation units the study has, per observation level.',
      content: { 'application/json': { schema: unitsSchema } },
    },
    404: { description: 'The BrAPI server does not offer `GET observationunits`.' },
    ...failures,
  },
});

export function registerStudyRoutes(
  r: RouteRegistrar,
  deps: {
    study: () => StudyService;
    sections: (actor: Actor) => Promise<SectionView[]>;
  },
) {
  r.internal(studyRoute, (async (c) => {
    const actor = c.get('actor');
    const { studyDbId } = c.req.valid('param');
    const study: StudyPage = await deps.study().study(actor, studyDbId);
    return c.json({ ...study, sections: await deps.sections(actor) }, 200);
  }) satisfies RouteHandler<typeof studyRoute, AppEnv>);

  r.internal(studyVariablesRoute, (async (c) => {
    const { studyDbId } = c.req.valid('param');
    return c.json({ result: await deps.study().variables(c.get('actor'), studyDbId) }, 200);
  }) satisfies RouteHandler<typeof studyVariablesRoute, AppEnv>);

  r.internal(studyUnitsRoute, (async (c) => {
    const { studyDbId } = c.req.valid('param');
    return c.json(await deps.study().units(c.get('actor'), studyDbId), 200);
  }) satisfies RouteHandler<typeof studyUnitsRoute, AppEnv>);
}
