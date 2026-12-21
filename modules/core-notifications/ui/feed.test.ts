import { describe, expect, it } from 'vitest';
import { createInboxFeed, POLL_MS, type FeedOptions } from './feed.ts';

/** A clock the test moves by hand, a stream it can speak and break, and a poll it can answer. */
function rig(overrides: Partial<FeedOptions> = {}) {
  let now = 0;
  const timers = new Map<number, { at: number; run: () => void }>();
  let nextId = 1;
  const counts: number[] = [];
  const streams: { closed: boolean; count: (n: number) => void; fail: () => void }[] = [];
  let polls = 0;
  let pollAnswer: () => Promise<number> = () => Promise.resolve(7);
  const feed = createInboxFeed({
    openStream: (handlers) => {
      const stream = { closed: false, ...handlers };
      streams.push(stream);
      return () => {
        stream.closed = true;
      };
    },
    poll: () => {
      polls += 1;
      return pollAnswer();
    },
    onCount: (n) => counts.push(n),
    setTimeout: (run, ms) => {
      timers.set(nextId, { at: now + ms, run });
      return nextId++;
    },
    clearTimeout: (id) => void timers.delete(id as number),
    ...overrides,
  });
  async function advance(ms: number) {
    now += ms;
    for (const [id, timer] of [...timers]) {
      if (timer.at <= now) {
        timers.delete(id);
        timer.run();
      }
    }
    // Let the promises of a poll settle.
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return {
    feed,
    counts,
    streams,
    advance,
    polls: () => polls,
    timers: () => timers.size,
    answerPoll: (next: () => Promise<number>) => (pollAnswer = next),
  };
}

describe('the feed of the unread count', () => {
  it('uses the stream while it speaks, and does not poll', async () => {
    const r = rig();
    r.feed.start();
    r.streams[0]!.count(3);
    r.streams[0]!.count(4);
    expect(r.counts).toEqual([3, 4]);
    expect(r.feed.mode).toBe('stream');
    await r.advance(10 * POLL_MS);
    expect(r.polls()).toBe(0);
  });

  it('polls at once and then every minute when the stream cannot be opened', async () => {
    const r = rig();
    r.feed.start();
    r.streams[0]!.fail();
    await r.advance(0);
    expect(r.feed.mode).toBe('poll');
    expect(r.polls()).toBe(1);
    expect(r.counts).toEqual([7]);
    await r.advance(POLL_MS);
    await r.advance(POLL_MS);
    expect(r.polls()).toBe(3);
    expect(r.streams[0]!.closed).toBe(true);
  });
});
