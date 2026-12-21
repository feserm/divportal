import { defineProfile, type ModuleId } from '@divportal/kernel';
import full from './full.ts';

/**
 * The analysis modules: what `explore` leaves out of `full`. Plain strings, so that a module can be
 * named here before its package exists; when `modules/workflows-clowm` and `modules/analysis-gwas`
 * arrive (M8, M9) and join `full`, they drop out of `explore` without a change to this file.
 */
export const ANALYSIS_MODULES: readonly string[] = ['workflows.clowm', 'analysis.gwas'];

// Profile `explore`: browsing BrAPI data and building collections, without running analyses. It is
// `full` minus the analysis modules, in the same order (docs/implementation.md, M0 and Gate 2).
export default defineProfile({
  name: 'explore',
  modules: full.modules.filter((id) => !ANALYSIS_MODULES.includes(id)) as readonly ModuleId[],
});
