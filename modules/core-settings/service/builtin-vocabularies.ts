// The vocabularies this module itself declares. DivPortal declares none: Scorpion's five (service stage,
// thematic category, necessity, sender type, aggregate) served its registry and KPI modules and were
// removed with them (ADR-0002). Modules declare their own through the `vocabulary` registry.
import type { VocabularyEntry } from './vocabularies.ts';

export const BUILTIN_VOCABULARIES: VocabularyEntry[] = [];
