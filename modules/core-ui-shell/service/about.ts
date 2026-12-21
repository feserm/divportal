import type { Actor } from '@divportal/contracts';
import type { AuthzService } from '@divportal/core-authz/public';
import type { InstanceInfo, ModuleContext } from '@divportal/kernel';

export const PERMISSION_ABOUT_READ = 'core.ui-shell.about.read';

export interface AboutView {
  profile: string;
  version: string;
  /** In module order, dependencies first. `state` is the effective state (DivPortal ADR-0003); the reasons are on the operator's page. */
  modules: {
    id: string;
    displayName: string;
    version: string;
    kind: 'core' | 'optional';
    state: 'on' | 'off' | 'unavailable';
  }[];
}

export interface AboutService {
  /** Which profile this instance runs, its DivPortal version and its modules (ADR-0045). Needs `core.ui-shell.about.read`. */
  about(actor: Actor): Promise<AboutView>;
}

/**
 * What the page tells: the profile, the product version and the modules, taken from `ctx.instance`. Nothing else leaves
 * this service: no setting, no environment value, no version of a dependency (ADR-0045).
 */
export function createAboutService(
  ctx: Pick<ModuleContext, 'instance' | 'modules'>,
  authz: Pick<AuthzService, 'require'>,
): AboutService {
  const instance: InstanceInfo = ctx.instance;
  return {
    async about(actor) {
      await authz.require(actor, PERMISSION_ABOUT_READ);
      const states = new Map((await ctx.modules.states()).map((view) => [view.id, view.state]));
      return {
        profile: instance.profile,
        version: instance.version,
        modules: instance.modules.map(({ id, displayName, version, kind }) => ({
          id,
          displayName,
          version,
          kind,
          state: states.get(id) ?? 'on',
        })),
      };
    },
  };
}
