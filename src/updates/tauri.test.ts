// The desktop adapter: what it sends to the host and how it reads the answers.
import { describe, expect, it, vi } from 'vitest';
import { createTauriUpdateAdapter, toFailure, type TauriUpdateDeps } from './tauri';
import { UpdateFailure } from './types';

type Listener = (message: unknown) => void;

function fakeDeps(answers: Record<string, unknown> = {}) {
  let listener: Listener | null = null;
  const deps: TauriUpdateDeps = {
    invoke: vi.fn(async (command: string) => {
      const answer = answers[command];
      if (answer instanceof Error || (typeof answer === 'object' && answer !== null && 'kind' in answer)) throw answer;
      return answer ?? null;
    }),
    channel: <T>(onMessage: (message: T) => void) => {
      listener = onMessage as Listener;
      return { channel: true };
    },
  };
  return { deps, send: (message: unknown) => listener?.(message) };
}

describe('the Tauri update adapter', () => {
  it('reads what the host found', async () => {
    const { deps } = fakeDeps({
      update_check: { version: '0.1.1', current_version: '0.1.0', notes: 'Novità', date: '2026-12-09T10:00:00Z', can_install: true },
    });
    const adapter = createTauriUpdateAdapter(deps);
    expect(await adapter.check()).toEqual({
      version: '0.1.1', currentVersion: '0.1.0', notes: 'Novità', date: '2026-12-09T10:00:00Z', canInstall: true,
    });
    expect(deps.invoke).toHaveBeenCalledWith('update_check', undefined);
  });

  it('null: nothing newer', async () => {
    const { deps } = fakeDeps({ update_check: null });
    expect(await createTauriUpdateAdapter(deps).check()).toBeNull();
  });

  it('turns the host errors into failures of the same kind, anything else into "other"', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { deps } = fakeDeps({ update_check: { kind: 'no_release', detail: '404' } });
    await expect(createTauriUpdateAdapter(deps).check()).rejects.toMatchObject({ kind: 'no_release' });
    expect(toFailure({ kind: 'bad_signature', detail: 'x' }).kind).toBe('bad_signature');
    expect(toFailure({ kind: 'hacked' }).kind).toBe('other');
    expect(toFailure('boom').kind).toBe('other');
    expect(toFailure(new UpdateFailure('disk_full')).kind).toBe('disk_full');
  });

  it('downloads with progress on a channel, and resolves when the host says it is done', async () => {
    const { deps, send } = fakeDeps();
    const adapter = createTauriUpdateAdapter(deps);
    const progress = vi.fn();
    const done = adapter.download(progress);
    expect(deps.invoke).toHaveBeenCalledWith('update_download', { onEvent: { channel: true } });
    send({ event: 'progress', downloaded: 10, total: 100 });
    send({ event: 'progress', downloaded: 20, total: null });
    send({ event: 'finished' });
    await expect(done).resolves.toBeUndefined();
    expect(progress.mock.calls).toEqual([[{ downloaded: 10, total: 100 }], [{ downloaded: 20, total: null }]]);
  });

  it('a failed download rejects with the kind the host gave', async () => {
    const { deps, send } = fakeDeps();
    const done = createTauriUpdateAdapter(deps).download(() => {});
    send({ event: 'failed', error: { kind: 'bad_signature', detail: 'signature mismatch' } });
    await expect(done).rejects.toMatchObject({ kind: 'bad_signature' });
  });

  it('cancel rejects the download under way and tells the host', async () => {
    const { deps } = fakeDeps();
    const adapter = createTauriUpdateAdapter(deps);
    const done = adapter.download(() => {});
    await adapter.cancel();
    await expect(done).rejects.toMatchObject({ kind: 'cancelled' });
    expect(deps.invoke).toHaveBeenCalledWith('update_cancel', undefined);
  });

  it('install and notify are plain host commands', async () => {
    const { deps } = fakeDeps();
    const adapter = createTauriUpdateAdapter(deps);
    await adapter.install();
    await adapter.notify();
    expect(deps.invoke).toHaveBeenCalledWith('update_install', undefined);
    expect(deps.invoke).toHaveBeenCalledWith('update_notify', undefined);
  });
});
