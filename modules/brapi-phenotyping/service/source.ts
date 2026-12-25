// Where the results come from (DivPortal ADR-0009, section 2). The views read only through `ResultsSource`; M5's
// source reads live through `brapi.client`, study by study, within the bounds of one view. M6's phenotype index will
// implement the same interface from its tables.
import { DomainError, Invalid } from '@divportal/contracts';
import type { BrapiClient, Page } from '@divportal/brapi-client/public';
import { frameBuilder, type StudyFrame } from './frame.ts';

/** The bounds of one view (ADR-0009, section 2). */
export const MAX_STUDIES = 20;
export const MAX_CALLS = 50;
export const MEMO_MS = 60_000;
/** The memo's bound across studies, in observations; the least recently used frame goes first. */
export const MEMO_OBSERVATIONS = 500_000;

export const RESULTS_TOO_LARGE = 'results-too-large';
export const TOO_MANY_STUDIES = 'too-many-studies';

export interface StudySize {
  studyDbId: string;
  units: number;
  observations: number;
  calls: number;
}

/** 409: the chosen studies are more than one view reads. Lists each study's size, so the page can offer to narrow. */
export class ResultsTooLarge extends DomainError {
  constructor(studies: StudySize[], limits: { calls: number; observations: number }) {
    super(
      409,
      'Conflict',
      'The chosen studies have more results than one view reads. Choose fewer studies.',
      undefined,
      RESULTS_TOO_LARGE,
    );
    this.extensions = { studies, limits };
  }
}

export class TooManyStudies extends Invalid {
  constructor() {
    super(`A view shows at most ${MAX_STUDIES} studies. Choose fewer studies.`, [
      { in: 'query', path: 'f.study', message: `at most ${MAX_STUDIES} studies` },
    ]);
  }
}

export interface ResultsSource {
  /** The frames of `studyDbIds`, in their order; `ResultsTooLarge` when they are over a bound. */
  frames(studyDbIds: readonly string[], signal?: AbortSignal): Promise<StudyFrame[]>;
}

/** The size of a whole read, from its first page: the items and the pages. */
export function sizeOf(page: Page, pageSize: number): { items: number; pages: number } {
  const pagination = page.pagination;
  const items =
    typeof pagination?.totalCount === 'number' ? pagination.totalCount : page.data.length;
  const served =
    typeof pagination?.pageSize === 'number' && pagination.pageSize > 0
      ? Math.min(pagination.pageSize, pageSize)
      : pageSize;
  const pages =
    typeof pagination?.totalPages === 'number' && pagination.totalPages > 0
      ? pagination.totalPages
      : Math.max(1, Math.ceil(items / served));
  return { items, pages };
}

interface Pending {
  studyDbId: string;
  builder: ReturnType<typeof frameBuilder>;
  units: number;
  observations: AsyncGenerator<Page>;
  first: Page | undefined;
  size: StudySize;
}

export function createLiveSource(deps: {
  client: () => BrapiClient;
  /** The setting `resultsLimit`: observations per view. */
  resultsLimit: () => Promise<number>;
  memoMs?: number;
  memoObservations?: number;
  now?: () => number;
}): ResultsSource & { forget(): void } {
  const memoMs = deps.memoMs ?? MEMO_MS;
  const memoObservations = deps.memoObservations ?? MEMO_OBSERVATIONS;
  const now = deps.now ?? Date.now;
  // Insertion order is recency: a hit moves the frame to the end.
  const memo = new Map<string, { at: number; frame: StudyFrame }>();

  function remembered(studyDbId: string): StudyFrame | undefined {
    const kept = memo.get(studyDbId);
    if (!kept) return undefined;
    memo.delete(studyDbId);
    if (now() - kept.at >= memoMs) return undefined;
    memo.set(studyDbId, kept);
    return kept.frame;
  }

  function remember(frame: StudyFrame) {
    if (memoMs <= 0) return;
    memo.set(frame.studyDbId, { at: now(), frame });
    let total = 0;
    for (const kept of memo.values()) total += kept.frame.observations;
    for (const [id, kept] of memo) {
      if (total <= memoObservations) break;
      memo.delete(id);
      total -= kept.frame.observations;
    }
  }

  /** The units of a study, read whole, and the first page of its observations. */
  async function open(studyDbId: string, signal?: AbortSignal): Promise<Pending> {
    const client = deps.client();
    const builder = frameBuilder(studyDbId);
    const filter = { studyDbIds: [studyDbId] };
    let units = 0;
    for await (const page of client.searchPages('observationunits', filter, { signal })) {
      builder.addUnits(page.data);
      units += page.data.length;
    }
    const observations = client.searchPages('observations', filter, { signal });
    const first = await observations.next();
    const page = first.done ? undefined : first.value;
    const { items, pages } = page ? sizeOf(page, 10_000) : { items: 0, pages: 0 };
    const unitCalls = builder.build().calls;
    return {
      studyDbId,
      builder,
      units,
      observations,
      first: page,
      size: { studyDbId, units, observations: items, calls: unitCalls + Math.max(1, pages) },
    };
  }

  async function drain(pending: Pending): Promise<StudyFrame> {
    if (pending.first) {
      pending.builder.addObservations(pending.first.data);
      for await (const page of { [Symbol.asyncIterator]: () => pending.observations })
        pending.builder.addObservations(page.data);
    }
    return pending.builder.build();
  }

  // Two requests for one study build one frame (single flight).
  const inflight = new Map<string, Promise<StudyFrame>>();

  return {
    async frames(studyDbIds, signal) {
      if (studyDbIds.length > MAX_STUDIES) throw new TooManyStudies();
      const limit = await deps.resultsLimit();
      const frames = new Map<string, StudyFrame>();
      const waiting = new Map<string, Promise<StudyFrame>>();
      const missing: string[] = [];
      for (const id of new Set(studyDbIds)) {
        const kept = remembered(id);
        if (kept) frames.set(id, kept);
        else if (inflight.has(id)) waiting.set(id, inflight.get(id)!);
        else missing.push(id);
      }

      const opened: Pending[] = [];
      try {
        for (const id of missing) opened.push(await open(id, signal));
      } catch (error) {
        await Promise.all(opened.map((pending) => pending.observations.return(undefined)));
        throw error;
      }

      // The bound counts every study of the view, remembered ones too: whether a view fits never depends on the memo.
      const sizes: StudySize[] = [
        ...[...frames.values()].map((frame) => ({
          studyDbId: frame.studyDbId,
          units: frame.units.length,
          observations: frame.observations,
          calls: frame.calls,
        })),
        ...opened.map((pending) => pending.size),
      ];
      const calls = sizes.reduce((sum, size) => sum + size.calls, 0);
      const observations = sizes.reduce((sum, size) => sum + size.observations, 0);
      if (calls > MAX_CALLS || observations > limit) {
        await Promise.all(opened.map((pending) => pending.observations.return(undefined)));
        const order = new Map(studyDbIds.map((id, index) => [id, index]));
        throw new ResultsTooLarge(
          sizes.sort((a, b) => order.get(a.studyDbId)! - order.get(b.studyDbId)!),
          { calls: MAX_CALLS, observations: limit },
        );
      }

      for (const pending of opened) {
        const load = drain(pending).finally(() => inflight.delete(pending.studyDbId));
        inflight.set(pending.studyDbId, load);
        waiting.set(pending.studyDbId, load);
      }
      // All at once, so that a failing read never leaves another one's rejection unhandled.
      const loaded = await Promise.all(waiting.values());
      for (const frame of loaded) {
        frames.set(frame.studyDbId, frame);
        remember(frame);
      }
      return [...new Set(studyDbIds)].map((id) => frames.get(id)!);
    },
    forget() {
      memo.clear();
    },
  };
}
