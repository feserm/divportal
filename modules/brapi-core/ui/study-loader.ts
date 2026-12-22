// What the study page needs before it renders (DivPortal ADR-0005, section 4): the study with its trial, program,
// location and contacts, and the sections the caller may see. A study the server does not have is the shell's
// "not found"; a busy or unreachable server is a message inside the page.
import type { UiLoadContext } from '@divportal/contracts';
import { unwrap } from '@divportal/contracts/client';
import { failureOfList, type ListFailure } from './loaders.ts';

export async function loadStudy({ api, params }: UiLoadContext) {
  const studyDbId = params.studyDbId!;
  try {
    const study = await unwrap(
      api.GET('/studies/{studyDbId}', { params: { path: { studyDbId } } }),
    );
    return { studyDbId, study, failure: undefined };
  } catch (error) {
    const failure: ListFailure = failureOfList(error);
    return { studyDbId, study: undefined, failure };
  }
}

export type StudyData = Awaited<ReturnType<typeof loadStudy>>;
export type StudyAnswer = NonNullable<StudyData['study']>;
