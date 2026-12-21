import { describe, expect, it } from 'vitest';
import { checkPullRequest } from './branch-policy.ts';

describe('checkPullRequest', () => {
  it.each([
    ['feature/m1-module-loader', 'dev'],
    ['feature/fix-healthz', 'release/0.2.0'],
    ['release/0.2.0', 'main'],
    ['hotfix/0.2.1', 'main'],
    ['dependabot/npm_and_yarn/dev-deps-1a2b3c', 'dev'],
  ])('allows %s → %s', (head, base) => {
    expect(checkPullRequest(head, base)).toBeUndefined();
  });

  it.each([
    ['feature/m1-module-loader', 'main', 'may not be merged'],
    ['dev', 'main', 'may not be merged'],
    ['feature/a', 'feature/b', 'may not target a feature branch'],
    ['my-branch', 'dev', 'naming policy'],
    ['dependabot/npm_and_yarn/x', 'main', 'may not be merged'],
  ])('rejects %s → %s', (head, base, reason) => {
    expect(checkPullRequest(head, base)).toContain(reason);
  });
});
