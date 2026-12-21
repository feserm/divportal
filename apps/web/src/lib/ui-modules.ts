import type { UiMessages, UiRoute, UiWidgets } from '@divportal/contracts';
import type { WizardExtensions } from '@divportal/ui-kit';

/** The browser half of one module, as `src/generated/ui.ts` lists it. */
export interface UiModule {
  package: string;
  routes: UiRoute[];
  messages: UiMessages;
  widgets: UiWidgets;
  /** What the module contributes to the wizards and schema forms of other modules; the shell forwards it. */
  wizardExtensions?: WizardExtensions | undefined;
}

/** The optional fourth export of a module's `ui` entry (ADR-0040 addendum): `undefined` when it has none. */
export const wizardExtensionsOf = (entry: object): WizardExtensions | undefined =>
  (entry as { wizardExtensions?: WizardExtensions }).wizardExtensions;
