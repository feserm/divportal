// What the BrAPI journeys look for, per fixture set (DivPortal ADR-0009, section 11): the same steps run against
// another server's data with only these names changed (the swappability check of docs/implementation.md, section 6).
export interface JourneyData {
  /** A trial with results, by its name in the trial list. */
  trialName: string;
  /** A numerical variable of that trial, by name: the trait of "find the top 10 accessions". */
  variableName: string;
}

const JOURNEYS: Record<string, JourneyData> = {
  'mira-0.6.0': {
    trialName: 'Phenosphere Maize Benchmark Experiment',
    variableName: 'Plant_Height',
  },
  'brapi-test-server-2026-12': {
    trialName: 'Peru Yield Trial 1',
    variableName: 'Corn Stalk Height',
  },
};

export function journeyData(fixtures: string): JourneyData {
  const found = JOURNEYS[fixtures];
  if (!found) throw new Error(`no journey data for the fixture set ${fixtures}`);
  return found;
}
