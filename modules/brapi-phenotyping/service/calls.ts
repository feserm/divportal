// The BrAPI calls and the permission of brapi.phenotyping (DivPortal ADR-0009, sections 1 and 9).
import type { BrapiCall } from '@divportal/contracts/brapi';

export const PERMISSION_READ = 'brapi.phenotyping.read';

export const CALLS = {
  variables: { service: 'variables', method: 'GET' },
  units: { service: 'observationunits', method: 'GET' },
  observations: { service: 'observations', method: 'GET' },
  searchUnits: { service: 'search/observationunits', method: 'POST' },
  searchObservations: { service: 'search/observations', method: 'POST' },
  variable: { service: 'variables/{observationVariableDbId}', method: 'GET' },
  unit: { service: 'observationunits/{observationUnitDbId}', method: 'GET' },
  levels: { service: 'observationlevels', method: 'GET' },
} as const satisfies Record<string, BrapiCall>;
