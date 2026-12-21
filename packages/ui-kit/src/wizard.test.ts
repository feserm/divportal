import { describe, expect, it } from 'vitest';
import { createWizard } from './wizard.ts';

const steps = ['one', 'two', 'three'];

describe('createWizard', () => {
  it('stays on a step that has problems and says what they are', async () => {
    const wizard = createWizard({
      steps,
      validate: (id) => (id === 'two' ? ['Name is needed'] : undefined),
    });
    await wizard.next();
    expect(await wizard.next()).toBe(false);
    expect(wizard.state()).toMatchObject({ index: 1, problems: ['Name is needed'] });
  });

  it('waits for an asynchronous check', async () => {
    const wizard = createWizard({
      steps,
      validate: async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return ['late'];
      },
    });
    expect(await wizard.next()).toBe(false);
    expect(wizard.state().problems).toEqual(['late']);
  });

  it('finishes at the last step once it validates, and not before', async () => {
    let ok = false;
    const wizard = createWizard({ steps, validate: (id) => (id === 'three' && !ok ? ['no'] : []) });
    await wizard.next();
    await wizard.next();
    expect(await wizard.next()).toBe(false);
    expect(wizard.state().finished).toBe(false);
    ok = true;
    expect(await wizard.next()).toBe(true);
    expect(wizard.state()).toMatchObject({ index: 2, finished: true });
  });

  it.each([
    [0, true],
    [1, true],
    [2, true],
    [3, false],
    [-1, false],
    [1.5, false],
  ])('after two steps, opening step %f gives %s', async (target, expected) => {
    const wizard = createWizard({ steps });
    await wizard.next();
    await wizard.next();
    wizard.back();
    expect(await wizard.goTo(target)).toBe(expected);
  });

  describe('with a list of steps that changes', () => {
    it('stays at the same place when the current step goes away, and clamps at the end', async () => {
      let list = ['one', 'two', 'three'];
      const wizard = createWizard({ steps: () => list });
      await wizard.next();
      list = ['one', 'three'];
      expect(wizard.state().index).toBe(1);
      list = ['one'];
      expect(wizard.state().index).toBe(0);
    });
  });
});
