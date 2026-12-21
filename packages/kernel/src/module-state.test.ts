// The state rules (DivPortal ADR-0003, sections 4 and 6): required call missing, optional call missing,
// off by the operator's switch, a required dependency that is not on, and which modules can be switched.
import { describe, expect, it } from 'vitest';
import { offeredCalls, type CapabilitySnapshot } from './capabilities.ts';
import type { BrapiCall } from '@divportal/contracts/brapi';
import type { ModuleManifest } from './manifest.ts';
import { computeModuleStates } from './module-state.ts';
import type { ResolvedModule } from './resolve.ts';

const studies = { service: 'studies', method: 'GET' } as const;
const seasons = { service: 'seasons', method: 'GET' } as const;

const module = (id: string, brapi?: ModuleManifest['brapi'], dependsOn: string[] = []) =>
  ({
    id,
    manifest: { id, version: '1.0.0', ...(brapi ? { brapi } : {}) },
    packageName: id,
    dependsOn,
    optionalDependsOn: [],
    presentOptional: [],
  }) satisfies ResolvedModule;

const snapshot = (...calls: BrapiCall[]): CapabilitySnapshot => ({
  calls: [],
  takenAt: new Date(),
  source: 'test',
  offered: offeredCalls(calls.map((c) => ({ service: c.service, methods: [c.method] }))),
});

const PROFILE = [
  module('core.settings'),
  module('brapi.core', { requires: [studies], optional: [seasons] }),
  module('brapi.germplasm', undefined, ['brapi.core']),
  module('collections'),
];
const states = (switches: [string, boolean][], snap: CapabilitySnapshot | undefined) =>
  Object.fromEntries(
    computeModuleStates(PROFILE, new Map(switches), snap).map((view) => [view.id, view]),
  );

describe('computeModuleStates', () => {
  it('is on when every required call is offered; a missing optional call is only listed', () => {
    const all = states([], snapshot(studies));
    expect(all['brapi.core']).toMatchObject({
      state: 'on',
      reasons: [],
      missingOptional: [seasons],
    });
  });

  it('is unavailable when a required call is missing, and so is a module that requires it', () => {
    const all = states([], snapshot(seasons));
    expect(all['brapi.core']).toMatchObject({
      state: 'unavailable',
      reasons: [{ kind: 'missing-call', call: studies }],
    });
    expect(all['brapi.germplasm']).toMatchObject({
      state: 'unavailable',
      reasons: [{ kind: 'dependency', module: 'brapi.core', state: 'unavailable' }],
    });
  });

  it('fails closed before capabilities are known, but never for a module without requirements', () => {
    const all = states([], undefined);
    expect(all['brapi.core']).toMatchObject({
      state: 'unavailable',
      reasons: [{ kind: 'capabilities-unknown' }],
    });
    expect(all['collections']!.state).toBe('on');
    expect(all['core.settings']!.state).toBe('on');
  });

  it('is off when switched off, and ignores the switch of a module that cannot be switched', () => {
    const all = states(
      [
        ['collections', false],
        ['brapi.core', false],
        ['core.settings', false],
      ],
      snapshot(studies),
    );
    expect(all['collections']).toMatchObject({ state: 'off', switchable: true, enabled: false });
    // brapi.germplasm requires brapi.core, so it cannot be switched; nor can a core module.
    expect(all['brapi.core']).toMatchObject({
      state: 'on',
      switchable: false,
      switchIgnored: true,
    });
    expect(all['core.settings']).toMatchObject({ state: 'on', switchable: false });
    expect(all['brapi.germplasm']!.switchable).toBe(true);
  });
});
