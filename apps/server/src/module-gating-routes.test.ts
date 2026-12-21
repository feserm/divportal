// Capability gating and the operator's module switch (DivPortal ADR-0003), through the whole pipeline over real
// Postgres. The fixture `test.gating` requires `GET studies` and has `GET seasons` as an optional call; the
// static capability source of `test.capabilities` is changed while the server runs, as M2's job will.
import { createStaticCapabilitySource } from '@divportal/kernel';
import { describe, expect, it } from 'vitest';
import {
  capabilitiesModule,
  GATING_PAGE,
  GATING_ROUTE,
  gatingModule,
  OBSERVATION_UNITS,
  SEASONS,
  STUDIES,
  unmetModule,
} from './testing/gating-fixture.ts';
import { useIdentityApp } from './testing/identity-app.ts';

interface Navigation {
  nav: { id: string }[];
  routes: string[];
  widgets: { id: string }[];
}
interface ModuleState {
  id: string;
  state: 'on' | 'off' | 'unavailable';
  switchable: boolean;
  reasons: { kind: string; call?: { service: string; method: string } }[];
  missingOptional: { service: string; method: string }[];
}

const harness = useIdentityApp();

async function start(permissions?: string[]) {
  const source = createStaticCapabilitySource([STUDIES, SEASONS]);
  const app = await harness.start({
    ...(permissions ? { permissions } : {}),
    extraModules: [
      { id: 'test.capabilities', manifest: capabilitiesModule(source) },
      { id: 'test.gating', manifest: gatingModule, requires: ['@divportal/core-ui-shell'] },
      { id: 'test.unmet', manifest: unmetModule },
    ],
  });
  /** What M2's job does after it read `/serverinfo`: a new answer, and this process forgets the old one. */
  const offer = (...calls: (typeof STUDIES)[]) => {
    source.set(calls);
    app.kernel.capabilities.refresh();
  };
  const view = async () => {
    const body = (await app.call('GET', '/ui/navigation')).body as Navigation;
    return {
      route: (await app.call('GET', GATING_ROUTE)).status,
      page: body.routes.includes(GATING_PAGE),
      nav: body.nav.some((entry) => entry.id === 'test.gating'),
      widgets: body.widgets.map((widget) => widget.id).filter((id) => id.startsWith('test.')),
    };
  };
  return { app, offer, view };
}

describe('capability gating (acceptance, M1)', () => {
  it('hides the module when studies is dropped, and only the seasons widget when seasons is, without a restart', async () => {
    const { offer, view } = await start();
    expect(await view()).toEqual({
      route: 200,
      page: true,
      nav: true,
      widgets: ['test.gating.plain', 'test.gating.seasons'],
    });

    offer(SEASONS);
    expect(await view()).toEqual({ route: 404, page: false, nav: false, widgets: [] });

    offer(STUDIES);
    expect(await view()).toEqual({
      route: 200,
      page: true,
      nav: true,
      widgets: ['test.gating.plain'],
    });
  });

  it('answers a refused route exactly as an unknown path', async () => {
    const { app, offer } = await start();
    offer();
    const refused = await app.call('GET', GATING_ROUTE);
    const unknown = await app.call('GET', '/test-gating/nothing-here');
    expect(refused.status).toBe(404);
    expect(refused.res.headers.get('content-type')).toContain('application/problem+json');
    const strip = (body: unknown) => ({ ...(body as object), requestId: undefined });
    expect(strip(refused.body)).toEqual(strip(unknown.body));
  });
});

describe('GET /admin/modules', () => {
  it('lists each module with its state and the missing calls', async () => {
    const { app, offer } = await start(['core.settings.read']);
    offer(STUDIES);
    const { cookie } = await app.signedIn('operator');
    const reply = await app.call('GET', '/admin/modules', { cookie });
    expect(reply.status).toBe(200);
    const byId = new Map(
      (reply.body as { modules: ModuleState[] }).modules.map((row) => [row.id, row]),
    );
    expect(byId.get('core.settings')).toMatchObject({ state: 'on', switchable: false });
    expect(byId.get('test.gating')).toMatchObject({
      state: 'on',
      switchable: true,
      missingOptional: [SEASONS],
    });
    expect(byId.get('test.unmet')).toMatchObject({
      state: 'unavailable',
      reasons: [{ kind: 'missing-call', call: OBSERVATION_UNITS }],
    });
  });
});

describe('PUT /admin/modules/{module}', () => {
  const ADMIN = ['core.settings.read', 'core.settings.write'];

  it('switches an optional module off and on: its route and menu entry go and come back', async () => {
    const { app, view } = await start(ADMIN);
    const { cookie, csrf } = await app.signedIn('operator');
    const put = (enabled: boolean) =>
      app.call('PUT', '/admin/modules/test.gating', { cookie, csrf, body: { enabled } });

    const off = await put(false);
    expect(off.status).toBe(200);
    expect(off.body).toMatchObject({ id: 'test.gating', state: 'off', enabled: false });
    expect(await view()).toMatchObject({ route: 404, nav: false, widgets: [] });

    expect((await put(true)).body).toMatchObject({ state: 'on', enabled: true });
    expect(await view()).toMatchObject({ route: 200, nav: true });
  });

  it('refuses a caller without core.settings.write, and changes nothing', async () => {
    const { app, view } = await start(['core.settings.read']);
    const { cookie, csrf } = await app.signedIn('reader');
    const reply = await app.call('PUT', '/admin/modules/test.gating', {
      cookie,
      csrf,
      body: { enabled: false },
    });
    expect(reply.status).toBe(403);
    expect(await view()).toMatchObject({ route: 200, nav: true });
  });

  it('answers 422 for an invalid body and for a module that cannot be switched', async () => {
    const { app } = await start(ADMIN);
    const { cookie, csrf } = await app.signedIn('operator');
    const bad = await app.call('PUT', '/admin/modules/test.gating', {
      cookie,
      csrf,
      body: { enabled: 'no' },
    });
    expect(bad.status).toBe(422);
    const core = await app.call('PUT', '/admin/modules/core.authz', {
      cookie,
      csrf,
      body: { enabled: false },
    });
    expect(core.status).toBe(422);
  });

  it('rolls back the switch when its audit event cannot be written', async () => {
    const { app, view } = await start(ADMIN);
    const { cookie, csrf } = await app.signedIn('operator');
    await app.kernel.pool.query(`
      create or replace function test_break_outbox() returns trigger as $$
      begin raise exception 'outbox is broken for this test'; end $$ language plpgsql;
      create trigger test_break_outbox before insert on kernel_outbox
        for each row execute function test_break_outbox();`);
    const reply = await app.call('PUT', '/admin/modules/test.gating', {
      cookie,
      csrf,
      body: { enabled: false },
    });
    await app.kernel.pool.query('drop trigger test_break_outbox on kernel_outbox');
    expect(reply.status).toBe(500);
    const rows = await app.kernel.pool.query('select * from settings_module_switch');
    expect(rows.rowCount).toBe(0);
    expect(await view()).toMatchObject({ route: 200, nav: true });
  });
});
