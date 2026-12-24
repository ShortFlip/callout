import { describe, it, expect, vi } from 'vitest';
import { createWaker, retryUntilLanded, withRetry, retryRead, ReadFailedError, type Attempt } from '../retry';

const NO_WAIT = [0, 0, 0];

describe('withRetry', () => {
  it('returns the first success without retrying', async () => {
    const attempt = vi.fn(async (): Promise<Attempt<number>> => ({ ok: true, value: 7 }));
    const onFirstFailure = vi.fn();
    expect(await withRetry(attempt, NO_WAIT, onFirstFailure)).toEqual({ ok: true, value: 7 });
    expect(attempt).toHaveBeenCalledTimes(1);
    expect(onFirstFailure).not.toHaveBeenCalled();
  });

  it('retries until success and warns exactly once', async () => {
    let calls = 0;
    const onFirstFailure = vi.fn();
    const result = await withRetry(async (): Promise<Attempt<string>> => {
      calls++;
      return calls < 3 ? { ok: false } : { ok: true, value: 'row' };
    }, NO_WAIT, onFirstFailure);
    expect(result).toEqual({ ok: true, value: 'row' });
    expect(calls).toBe(3);
    expect(onFirstFailure).toHaveBeenCalledTimes(1);
  });

  it('gives up after the last delay and treats a throw as a failure', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const attempt = vi.fn(async (): Promise<Attempt<null>> => {
      throw new Error('offline');
    });
    expect(await withRetry(attempt, NO_WAIT)).toEqual({ ok: false });
    // One initial try plus one per delay.
    expect(attempt).toHaveBeenCalledTimes(NO_WAIT.length + 1);
    errors.mockRestore();
  });
});

describe('retryRead', () => {
  it('returns the value once a read succeeds', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    let calls = 0;
    const value = await retryRead(async () => {
      calls++;
      if (calls < 2) throw new Error('blip');
      return ['row'];
    }, NO_WAIT);
    expect(value).toEqual(['row']);
    expect(calls).toBe(2);
    errors.mockRestore();
  });

  it('throws ReadFailedError when every try fails, so the caller shows an error, not an empty list', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const read = vi.fn(async () => { throw new Error('offline'); });
    await expect(retryRead(read, [0])).rejects.toBeInstanceOf(ReadFailedError);
    expect(read).toHaveBeenCalledTimes(2);
    errors.mockRestore();
  });
});

describe('retryUntilLanded', () => {
  it('keeps going past the last delay, warning once, until the write lands', async () => {
    // The audit's High: withRetry gave up and nothing saved the bingo again.
    let calls = 0;
    const onStuck = vi.fn();
    const wasStuck = await retryUntilLanded(async () => ++calls > 10, createWaker(), onStuck, NO_WAIT);
    expect(wasStuck).toBe(true);
    expect(calls).toBe(11);
    expect(onStuck).toHaveBeenCalledTimes(1);
  });

  it('says nothing about a blip', async () => {
    let calls = 0;
    const onStuck = vi.fn();
    expect(await retryUntilLanded(async () => ++calls > 1, createWaker(), onStuck, NO_WAIT)).toBe(false);
    expect(onStuck).not.toHaveBeenCalled();
  });

  it('tries again at once when woken, instead of waiting out the delay', async () => {
    const waker = createWaker();
    let online = false;
    const attempt = vi.fn(async () => online);
    const saving = retryUntilLanded(attempt, waker, () => {}, [60_000]);
    await vi.waitFor(() => expect(attempt).toHaveBeenCalledTimes(1));
    online = true;
    // The first wait starts a microtask after the attempt resolves.
    await new Promise((resolve) => setTimeout(resolve, 0));
    waker.wake();
    await saving;
    expect(attempt).toHaveBeenCalledTimes(2);
  });

  it('aborts an attempt that hangs and tries again', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    let calls = 0;
    await retryUntilLanded((signal) => {
      calls++;
      if (calls > 1) return Promise.resolve(true);
      return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));
    }, createWaker(), () => {}, NO_WAIT, 5);
    expect(calls).toBe(2);
    errors.mockRestore();
  });
});
