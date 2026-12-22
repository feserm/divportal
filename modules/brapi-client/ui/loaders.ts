// What the page of the BrAPI server needs before it renders: the status (never the token) and the module's settings
// with their schema, so the form saves only what differs from the defaults. Runs on the server, after the
// permission check, and throws when it cannot get its data.
import type { UiLoadContext } from '@divportal/contracts';
import { unwrap } from '@divportal/contracts/client';

const path = { module: 'brapi.client' };

export async function loadBrapi({ api }: UiLoadContext) {
  const [status, settings, schema] = await Promise.all([
    unwrap(api.GET('/brapi/status')),
    unwrap(api.GET('/settings/{module}', { params: { path } })),
    unwrap(api.GET('/settings/{module}/schema', { params: { path } })),
  ]);
  return { status, settings: { version: settings.version, values: settings.values }, schema };
}

export type BrapiData = Awaited<ReturnType<typeof loadBrapi>>;
export type BrapiStatus = BrapiData['status'];
