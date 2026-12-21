// The vocabularies this module itself declares. DivPortal declares none: the five of the upstream
// project served its domain modules and were removed with them (DivPortal ADR-0002). Modules declare their own through the `vocabulary` registry.
import type { VocabularyEntry } from './vocabularies.ts';

export const BUILTIN_VOCABULARIES: VocabularyEntry[] = [];
