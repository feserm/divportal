import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@divportal/contracts/client';
import { readDashboardFile } from '@divportal/contracts/dashboard-file';
import { applyTiles, createAutosave, exportText, importProblemOf, type Item } from './dashboard.ts';

const item = (id: string, widget: string, x = 0, y = 0, w = 4, h = 3): Item => ({
  id,
  widget,
  x,
  y,
  w,
  h,
  config: {},
});

describe('the tiles of the grid and the items of the document', () => {
  it('write the new positions back, keep the widget and the settings, and drop what the grid dropped', () => {
    const items = [{ ...item('aaaa', 'a.card'), config: { range: '1y' } }, item('bbbb', 'b.old')];
    const next = applyTiles(items, [{ id: 'aaaa', x: 6, y: 2, w: 5, h: 4 }]);
    expect(next).toEqual([
      { id: 'aaaa', widget: 'a.card', x: 6, y: 2, w: 5, h: 4, config: { range: '1y' } },
    ]);
  });
});

const failure = (status: number, errors: { path: string; message: string }[] = []) =>
  new ApiError(status, { type: 'about:blank', title: 't', status, errors });

describe('export and import (M13c)', () => {
  it('exports the tiles as a file the import reads back to the same tiles', () => {
    const items = [
      item('aaaa', 'one', 0, 0),
      { ...item('bbbb', 'two', 4, 0), config: { range: '3m' } },
    ];
    const text = exportText(items);
    expect(text.endsWith('\n')).toBe(true);
    const read = readDashboardFile(text);
    expect(read).toMatchObject({
      ok: true,
      file: { format: 'divportal.dashboard', version: 1, items },
    });
  });

  it.each([
    ['a newer version', failure(422, [{ path: 'version', message: 'newer' }]), 'newer-version'],
    ['another refusal', failure(422, [{ path: 'format', message: 'no' }]), 'refused'],
    ['a 422 that names nothing', failure(422), 'refused'],
    ['a refused permission', failure(403), 'failed'],
    ['a server error', failure(500), 'failed'],
    ['no network', new TypeError('fetch failed'), 'failed'],
  ])('reads %s as the import problem it is', (_name, error, expected) => {
    expect(importProblemOf(error)).toBe(expected);
  });
});

describe('the autosave', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('sends one save a second after the last change of a burst, with the last value', async () => {
    const save = vi.fn(() => Promise.resolve());
    const saver = createAutosave<number>({ save });
    saver.schedule(1);
    await vi.advanceTimersByTimeAsync(600);
    saver.schedule(2);
    await vi.advanceTimersByTimeAsync(600);
    saver.schedule(3);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(save.mock.calls).toEqual([[3]]);
    expect(saver.state).toBe('saved');
  });

  it('does not retry by itself after a failure, and keeps the value for a retry', async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error('no')).mockResolvedValue(undefined);
    const states: string[] = [];
    const saver = createAutosave<number>({ save, onState: (state) => states.push(state) });
    saver.schedule(7);
    await vi.advanceTimersByTimeAsync(1000);
    expect(saver.state).toBe('failed');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(save).toHaveBeenCalledTimes(1);
    await saver.retry();
    expect(save.mock.calls).toEqual([[7], [7]]);
    expect(saver.state).toBe('saved');
    expect(states).toEqual(['pending', 'saving', 'failed', 'saving', 'saved']);
  });

  it('waits for a save that is running and then saves the change made meanwhile, in its own burst', async () => {
    let finish!: () => void;
    const save = vi
      .fn()
      .mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)))
      .mockResolvedValue(undefined);
    const saver = createAutosave<number>({ save });
    saver.schedule(1);
    await vi.advanceTimersByTimeAsync(1000);
    saver.schedule(2);
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledTimes(1);
    finish();
    await vi.advanceTimersByTimeAsync(10);
    expect(save.mock.calls).toEqual([[1], [2]]);
    expect(saver.state).toBe('saved');
  });
});
