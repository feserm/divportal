// The registry that a module's `wizardExtensions` export is forwarded to (ADR-0040 addendum): what the shell registers
// is what the owning module's pages read; a name registered twice is an error that names it; a module without the
// export changes nothing; `resetExtensions` empties it for the next test.
import type { Component } from 'svelte';
import { afterEach, describe, expect, it } from 'vitest';
import {
  contributedWidget,
  registerFieldWidget,
  registerStepApplies,
  registerWizardExtensions,
  resetExtensions,
  stepConditions,
} from './wizard-extensions.ts';

const component = (name: string) => ({ name }) as unknown as Component<never>;

afterEach(() => resetExtensions());

describe('registerWizardExtensions', () => {
  it('registers the widgets and the step conditions of one export, and reads them back', () => {
    const widget = component('widget');
    const applies = (form: Record<string, unknown>) => form.on === true;
    registerWizardExtensions({
      widgets: { trait: widget as never },
      applies: { later: applies },
    });
    expect(contributedWidget('trait')).toBe(widget);
    expect(stepConditions().later?.({ on: true })).toBe(true);
    expect(stepConditions().later?.({})).toBe(false);
  });

  it('does nothing for a module without the export, and for an export with no keys', () => {
    registerWizardExtensions(undefined);
    registerWizardExtensions({});
    expect(Object.keys(stepConditions())).toEqual([]);
    expect(contributedWidget('anything')).toBeUndefined();
  });

  it.each([
    [
      'a widget',
      () => registerFieldWidget('w', component('x') as never),
      /widget "w" is registered twice/,
    ],
    [
      'a step condition',
      () => registerStepApplies('s', () => true),
      /step "s" has its condition registered twice/,
    ],
  ])('refuses %s registered twice and names it', (_what, register, message) => {
    register();
    expect(register).toThrow(message);
  });

  it('forgets everything on reset', () => {
    registerFieldWidget('w', component('x') as never);
    registerStepApplies('s', () => true);
    resetExtensions();
    expect(contributedWidget('w')).toBeUndefined();
    expect(Object.keys(stepConditions())).toEqual([]);
  });
});
