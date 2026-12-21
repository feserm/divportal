// How a module that contributes field types or steps to another module's wizard or schema form reaches them in the
// browser. The server's registries carry data only (a widget is a name, `applies` a function that cannot travel); the
// page keeps what runs here. A module's `ui` entry exports `wizardExtensions`, the web app's shell forwards it to these
// functions at start (`apps/web/src/lib/wizard-extensions.ts`), and the owning module's pages read it back. The
// registry lives here, not in the owning module, so the shell does not depend on a module that a profile may leave out
// (Scorpion ADR-0040 addendum). Scorpion's sections of its service page were removed with that page (DivPortal ADR-0002).
import { getContext, setContext, type Component } from 'svelte';
import type { WidgetProps } from './kit-types.ts';

type Form = Record<string, unknown>;

/** What a module's `ui` entry offers the wizards and schema forms of other modules. */
export interface WizardExtensions {
  /** Widgets for field types the module contributes, by the `widget` name of the field type. */
  widgets?: Record<string, Component<WidgetProps>>;
  /** The conditions of the module's steps, by step id (`applies` of the registry entry, browser only). */
  applies?: Record<string, (form: Form) => boolean>;
}

const extraWidgets = new Map<string, Component<WidgetProps>>();
const applies = new Map<string, (form: Form) => boolean>();

/** A widget for a field type another module contributes, by the name its field type gives (`widget`). */
export function registerFieldWidget(name: string, component: Component<WidgetProps>): void {
  if (extraWidgets.has(name)) throw new Error(`the widget "${name}" is registered twice`);
  extraWidgets.set(name, component);
}

/** The condition of a contributed step (`applies` of its registry entry), asked with the form as it is. */
export function registerStepApplies(stepId: string, condition: (form: Form) => boolean): void {
  if (applies.has(stepId))
    throw new Error(`the step "${stepId}" has its condition registered twice`);
  applies.set(stepId, condition);
}

/** Forwards what a module's `ui` entry exports; the shell calls it once per module at start. */
export function registerWizardExtensions(extensions: WizardExtensions | undefined): void {
  if (!extensions) return;
  for (const [name, component] of Object.entries(extensions.widgets ?? {}))
    registerFieldWidget(name, component);
  for (const [stepId, condition] of Object.entries(extensions.applies ?? {}))
    registerStepApplies(stepId, condition);
}

export const contributedWidget = (name: string): Component<WidgetProps> | undefined =>
  extraWidgets.get(name);

export const stepConditions = (): Readonly<Record<string, ((form: Form) => boolean) | undefined>> =>
  Object.fromEntries(applies);

/** For tests: forget what a test registered. */
export function resetExtensions(): void {
  extraWidgets.clear();
  applies.clear();
}

// ----- what a widget may read of its field -------------------------------------------------------------------

/** The part of a wizard field that a contributed widget may need: its config and the options the server sent. */
export interface WizardFieldInfo {
  config: Record<string, unknown>;
  choices?: { value: string; label?: string | undefined; labelKey?: string | undefined }[];
}

export interface WizardFieldContext {
  field: (pointer: string) => WizardFieldInfo | undefined;
}

const FIELD_KEY = Symbol('divportal.wizard.field');

export function setWizardFieldContext(context: WizardFieldContext): void {
  setContext(FIELD_KEY, context);
}

export function getWizardFieldContext(): WizardFieldContext {
  const context = getContext<WizardFieldContext | undefined>(FIELD_KEY);
  if (!context) throw new Error('a widget of the service wizard needs the wizard page around it');
  return context;
}
