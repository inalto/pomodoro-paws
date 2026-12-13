// The app's sound pack picker: the host reads the file, and one over the pack's size is refused
// by the host unread (`sound:large`), not sent to the page first.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ invoke: vi.fn(), open: vi.fn() }));
vi.mock('@/config', async (original) => ({ ...(await original<typeof import('@/config')>()), IS_TAURI: true }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: mocks.open }));

import { pickPackFile } from '../sound-files';

beforeEach(() => {
  mocks.invoke.mockReset();
  mocks.open.mockReset().mockResolvedValue('C:\\Users\\ada\\miagolii.pks.json');
});

describe('pickPackFile in the app', () => {
  it('reads the chosen file through the pack command', async () => {
    mocks.invoke.mockResolvedValue('{"pks":1,"sounds":[]}');
    expect(await pickPackFile()).toEqual({ name: 'miagolii.pks.json', text: '{"pks":1,"sounds":[]}' });
    expect(mocks.invoke).toHaveBeenCalledWith('sound_pack_read_file', { path: 'C:\\Users\\ada\\miagolii.pks.json' });
  });

  it('a file the host finds too large is "too large", not an error', async () => {
    mocks.invoke.mockRejectedValue('sound:large');
    expect(await pickPackFile()).toEqual({ name: 'miagolii.pks.json', text: null });
  });

  it('other failures are passed on; a cancelled dialog is null', async () => {
    mocks.invoke.mockRejectedValue('Non riesco a leggere il file: denied');
    await expect(pickPackFile()).rejects.toBe('Non riesco a leggere il file: denied');
    mocks.open.mockResolvedValue(null);
    expect(await pickPackFile()).toBeNull();
  });
});
