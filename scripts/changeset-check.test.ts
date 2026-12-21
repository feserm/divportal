import { describe, expect, it } from 'vitest';
import { isDependencyUpdate, needsChangeset } from './changeset-check.ts';

describe('needsChangeset', () => {
  it.each([
    [['docs/architecture.md']],
    [['README.md', 'CONTRIBUTING.md']],
    [['.github/ISSUE_TEMPLATE/bug.yml', '.github/ISSUE_TEMPLATE/config.yml']],
  ])('exempts docs-only changes %j', (files) => {
    expect(needsChangeset(files)).toBe(false);
  });

  it.each([
    [['CHANGELOG.md']],
    [['docs/backlog.md', 'apps/server/src/index.ts']],
    [['README.md', '.github/workflows/ci.yml']],
    [['docs-tools/run.ts']],
  ])('requires a changeset for %j', (files) => {
    expect(needsChangeset(files)).toBe(true);
  });
});

describe('isDependencyUpdate', () => {
  const bot = 'dependabot[bot]';
  const branch = 'dependabot/npm_and_yarn/dev-deps-1a2b3c';

  it.each([
    [['pnpm-lock.yaml', 'package.json']],
    [['.github/workflows/ci.yml', '.github/workflows/codeql.yml']],
    [['docker/Dockerfile']],
  ])('exempts a Dependabot update of %j', (files) => {
    expect(isDependencyUpdate(files, branch, bot)).toBe(true);
  });

  it.each([
    [
      'a bot change outside dependency files',
      ['pnpm-lock.yaml', 'apps/server/src/index.ts'],
      branch,
      bot,
    ],
    ['a human on a dependabot-looking branch', ['pnpm-lock.yaml'], branch, 'feserm'],
    ['a lookalike author', ['pnpm-lock.yaml'], branch, 'dependabot-bot'],
  ])('requires a changeset for %s', (_name, files, head, author) => {
    expect(isDependencyUpdate(files, head, author)).toBe(false);
  });
});
