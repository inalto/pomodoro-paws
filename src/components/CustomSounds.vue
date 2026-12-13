<!-- "I tuoi miagolii" in Impostazioni → Suoni (docs/custom-sounds-plan.md, Phase 1): the user's own
     meows, added from a file, listened to, removed. They join the random pick at the end of a
     session with the bundled ones. Each file is cleaned in the webview (process.ts) and the copy
     goes to the library of this platform (library.ts); outcomes are told in toasts (a live region). -->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId } from 'vue';
import { audio } from '@/audio';
import { getSoundLibrary, onSoundsChanged, SoundLibraryError, type CustomSound } from '@/audio/library';
import { ACCEPT, isProcessError, MAX_SOUNDS, prepareFile, type ProcessError } from '@/audio/process';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import { IS_TAURI } from '@/config';
import { t } from '@/i18n';
import { toast } from '@/toast';

const c = t.settings.sound.custom;
const uid = useId();
const titleId = `${uid}-title`;

const sounds = ref<CustomSound[]>([]);
const loaded = ref(false);
/** The browser cannot store anything (no IndexedDB): the group says so and offers no button. */
const unavailable = ref(false);
/** The list could not be read this time (the app's disk, say): a note with Riprova, adding still offered. */
const loadFailed = ref(false);
const busy = ref(false);
const pending = ref<CustomSound | null>(null);
const root = ref<HTMLElement | null>(null);
const input = ref<HTMLInputElement | null>(null);
const addButton = ref<HTMLButtonElement | null>(null);

const showEmpty = computed(() => loaded.value && !unavailable.value && !loadFailed.value && sounds.value.length === 0);

/** Only the browser build can lack storage altogether; in the app every failure is worth a retry. */
const isUnavailable = (error: unknown): boolean =>
  !IS_TAURI && error instanceof SoundLibraryError && error.code === 'unavailable';

async function reload(): Promise<void> {
  try {
    const library = await getSoundLibrary();
    sounds.value = await library.list();
    unavailable.value = false;
    loadFailed.value = false;
  } catch (error) {
    if (isUnavailable(error)) {
      sounds.value = [];
      unavailable.value = true;
    } else {
      // The rows already shown stay: the failure may be passing.
      loadFailed.value = true;
    }
  } finally {
    loaded.value = true;
  }
}

let stop: (() => void) | null = null;
onMounted(() => {
  stop = onSoundsChanged(() => { void reload(); });
  void reload();
});
onBeforeUnmount(() => stop?.());

// --- adding ----------------------------------------------------------------------------------

function pick(): void {
  if (busy.value) return;
  input.value?.click();
}

/** "5,04 s" would read as if it were allowed: a refused length is rounded up, to the tenth. */
const roundUp = (ms: number): number => Math.ceil(ms / 100) * 100;

function refusal(file: string, error: ProcessError): string {
  switch (error.kind) {
    case 'tooLarge': return c.tooLarge(file);
    case 'undecodable': return c.undecodable(file);
    case 'tooShort': return c.tooShort(file);
    case 'tooLong': return c.tooLong(file, roundUp(error.durationMs));
    case 'tooLongFile': return c.tooLongFile(file);
  }
}

/** One file, one outcome. False when the limit stops the files that follow. */
async function addOne(file: File): Promise<boolean> {
  if (sounds.value.length >= MAX_SOUNDS) {
    toast(c.limit, 'error');
    return false;
  }
  let prepared: Awaited<ReturnType<typeof prepareFile>>;
  try {
    prepared = await prepareFile(file, c.fallbackName);
  } catch {
    // No SHA-256 here (a page served over plain http on the network) or no Web Audio at all.
    toast(c.saveFailed(file.name), 'error');
    return true;
  }
  if (isProcessError(prepared)) {
    toast(refusal(file.name, prepared), 'error');
    return true;
  }
  const already = sounds.value.find((sound) => sound.id === prepared.id);
  if (already) {
    toast(c.duplicate(already.name), 'info');
    return true;
  }
  try {
    const library = await getSoundLibrary();
    const result = await library.add(prepared.wav, { name: prepared.name, gain: prepared.gain });
    if (result.duplicate) {
      toast(c.duplicate(result.sound.name), 'info');
    } else {
      toast(c.added(result.sound.name), 'success');
    }
    await reload();
    return true;
  } catch (error) {
    const code = error instanceof SoundLibraryError ? error.code : 'io';
    if (code === 'limit') {
      toast(c.limit, 'error');
      await reload();
      return false;
    }
    toast(code === 'space' ? c.noSpace : isUnavailable(error) ? c.unavailable : c.saveFailed(file.name), 'error');
    return true;
  }
}

/** Files waiting their turn: they are added one at a time, in the order they were picked. */
const queue: File[] = [];

async function onFiles(event: Event): Promise<void> {
  const el = event.target as HTMLInputElement;
  queue.push(...Array.from(el.files ?? []));
  // The same file picked again must fire `change` again.
  el.value = '';
  if (busy.value) return;
  busy.value = true;
  try {
    let file: File | undefined;
    while ((file = queue.shift())) {
      if (!(await addOne(file))) queue.length = 0;
    }
  } finally {
    busy.value = false;
  }
}

// --- listening -------------------------------------------------------------------------------

async function listen(sound: CustomSound): Promise<void> {
  await audio.unlock();
  if (await audio.previewOwnMeow(sound.id)) return;
  await reload();
  // A file that disappeared is now shown as such; anything else is said.
  if (!sounds.value.find((s) => s.id === sound.id)?.missing) toast(c.playFailed(sound.name), 'error');
}

// --- removing --------------------------------------------------------------------------------

function askRemove(sound: CustomSound): void {
  pending.value = sound;
}

function cancelRemove(): void {
  pending.value = null;
}

/** After a removal the focus goes to the row that took its place, else the one before, else
 *  the add button: never lost on the page. */
async function focusAfterRemoval(index: number): Promise<void> {
  await nextTick();
  const rows = root.value?.querySelectorAll<HTMLElement>('[data-own-sound-row]') ?? [];
  const row = rows[Math.min(index, rows.length - 1)];
  const target = row?.querySelector<HTMLButtonElement>('button') ?? addButton.value;
  target?.focus();
}

async function confirmRemove(): Promise<void> {
  const sound = pending.value;
  pending.value = null;
  if (!sound) return;
  const index = sounds.value.findIndex((s) => s.id === sound.id);
  try {
    const library = await getSoundLibrary();
    await library.remove(sound.id);
    toast(c.removed(sound.name), 'success');
  } catch {
    toast(c.removeFailed, 'error');
  }
  await reload();
  await focusAfterRemoval(Math.max(0, index));
}
</script>

<template>
  <div ref="root" class="own" role="group" :aria-labelledby="titleId" data-testid="own-sounds">
    <h3 :id="titleId" class="own-title">{{ c.title }}</h3>

    <p v-if="unavailable" class="own-note" data-testid="own-sounds-unavailable">{{ c.unavailable }}</p>
    <p v-else-if="loadFailed" class="own-note own-failed" data-testid="own-sounds-load-failed">
      {{ c.loadFailed }}
      <button type="button" class="btn btn-ghost" data-testid="own-sounds-retry" @click="reload">{{ c.retry }}</button>
    </p>
    <p v-else-if="showEmpty" class="own-note" data-testid="own-sounds-empty">{{ c.empty }}</p>

    <ul v-if="sounds.length" class="own-list" role="list" :aria-label="c.listLabel" data-testid="own-sounds-list">
      <li
        v-for="sound in sounds"
        :key="sound.id"
        class="own-row"
        data-own-sound-row
        :data-testid="`own-sound-${sound.id}`"
      >
        <div class="own-text">
          <span class="own-name">{{ sound.name }}</span>
          <span class="own-meta" :class="{ 'own-missing': sound.missing }">
            {{ sound.missing ? c.missing : c.duration(sound.durationMs) }}
          </span>
        </div>
        <div class="own-actions">
          <button
            v-if="!sound.missing"
            type="button"
            class="btn btn-ghost"
            data-testid="own-sound-listen"
            :aria-label="c.listenLabel(sound.name)"
            @click="listen(sound)"
          >
            {{ c.listen }}
          </button>
          <button
            type="button"
            class="btn btn-ghost"
            data-testid="own-sound-remove"
            :aria-label="c.removeLabel(sound.name)"
            @click="askRemove(sound)"
          >
            {{ c.remove }}
          </button>
        </div>
      </li>
    </ul>

    <div v-if="!unavailable" class="own-add">
      <button
        ref="addButton"
        type="button"
        class="btn"
        data-testid="own-sounds-add"
        :aria-disabled="busy ? 'true' : undefined"
        @click="pick"
      >
        {{ busy ? c.adding : c.add }}
      </button>
      <input
        ref="input"
        class="own-file"
        type="file"
        multiple
        tabindex="-1"
        aria-hidden="true"
        :aria-label="c.add"
        :accept="ACCEPT"
        data-testid="own-sounds-file"
        @change="onFiles"
      />
    </div>

    <ConfirmDialog
      :open="pending !== null"
      :title="pending ? c.removeTitle(pending.name) : ''"
      :message="c.removeMessage"
      :confirm-label="c.remove"
      danger
      @confirm="confirmRemove"
      @cancel="cancelRemove"
    />
  </div>
</template>

<style scoped>
.own {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
}
.own-title {
  margin: var(--sp-2) 0 0;
  font-size: var(--fs-md);
  color: var(--text);
}
.own-note {
  margin: 0;
  font-size: var(--fs-sm);
  color: var(--text-muted);
}
.own-failed {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2);
}
.own-list {
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
  margin: 0;
  padding: 0;
  list-style: none;
}
.own-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-1) var(--sp-3);
  min-height: var(--tap);
  padding: var(--sp-1) 0;
  border-top: 1px solid var(--border);
}
.own-row:first-child {
  border-top: none;
}
.own-text {
  display: flex;
  flex-direction: column;
  flex: 1 1 8rem;
  min-width: 0;
}
.own-name {
  font-weight: 600;
  color: var(--text);
  overflow-wrap: anywhere;
}
.own-meta {
  font-size: var(--fs-sm);
  color: var(--text-muted);
}
.own-missing {
  color: var(--danger);
}
.own-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-2);
  margin-left: auto;
}
.own-add {
  position: relative;
  display: flex;
}
.own-add .btn[aria-disabled='true'] {
  opacity: 0.6;
  cursor: progress;
}
/* The real picker stays in the page (its click() opens the system dialog everywhere) but out of
   sight and out of the tab order: the button is the control. */
.own-file {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
  overflow: hidden;
}
</style>
