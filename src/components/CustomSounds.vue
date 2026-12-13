<!-- "I tuoi miagolii" in Impostazioni → Suoni (docs/custom-sounds-plan.md): which recorded meows
     the end of a session picks from ("Inclusi e miei" / "Solo i miei", a switch on each), the
     user's own meows (added from a file or dropped on the group, listened to, renamed, given a
     volume, removed; a sound longer than 5 s goes through the trim dialog first), the bundled
     ones, and the sound pack. Each file is cleaned in the webview (process.ts) and the copy goes
     to the library of this platform (library.ts); outcomes are told in toasts (a live region). -->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId } from 'vue';
import { audio } from '@/audio';
import { getSoundLibrary, onSoundsChanged, SoundLibraryError, type CustomSound, type SoundPatch } from '@/audio/library';
import {
  ACCEPT, isProcessError, isTrimCandidate, MAX_SOUNDS, prepareFile,
  type PreparedSound, type ProcessError, type TrimCandidate,
} from '@/audio/process';
import { pickAudioFiles, usesSystemPicker, type PickedFile } from '@/audio/sound-files';
import { prepareSelection } from '@/audio/trim';
import BundledMeows from '@/components/BundledMeows.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import OwnSoundRow from '@/components/OwnSoundRow.vue';
import SoundPack from '@/components/SoundPack.vue';
import TrimDialog from '@/components/TrimDialog.vue';
import { commitPrefs } from '@/commit';
import { IS_TAURI } from '@/config';
import { t } from '@/i18n';
import { app } from '@/stores/app';
import { toast } from '@/toast';
import type { MeowSet } from '@/types';

const c = t.settings.sound.custom;
const uid = useId();
const titleId = `${uid}-title`;
const sourceHintId = `${uid}-source-hint`;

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
/** Phones pick through the system dialog and cannot drop files. */
const systemPicker = usesSystemPicker();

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
onBeforeUnmount(() => {
  stop?.();
  // A trim dialog left open by a navigation answers "Annulla".
  answerTrim(null);
});

// --- which meows ---------------------------------------------------------------------------

/** "Solo i miei" needs at least one sound of the user's switched on (and there). */
const mineAvailable = computed(() => sounds.value.some((sound) => sound.enabled && !sound.missing));
/** What is in effect: "Solo i miei" without such a sound plays like "Inclusi e miei". */
const source = computed<MeowSet['source']>(() => (mineAvailable.value ? app.prefs.sound.meowSet.source : 'all'));
const exportable = computed(() => sounds.value.filter((sound) => !sound.missing).length);

function setSource(value: MeowSet['source']): void {
  const sound = app.prefs.sound;
  void commitPrefs({ sound: { ...sound, ambient: { ...sound.ambient }, meowSet: { ...sound.meowSet, source: value } } });
}

// --- adding ----------------------------------------------------------------------------------

async function pick(): Promise<void> {
  if (busy.value) return;
  if (!systemPicker) {
    input.value?.click();
    return;
  }
  try {
    enqueue(await pickAudioFiles());
  } catch (error) {
    console.error('[pk] picker failed', error);
  }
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

// The trim dialog: one at a time, the queue waits for its answer.
const trimming = ref<TrimCandidate | null>(null);
let trimAnswer: ((startMs: number | null) => void) | null = null;

function askTrim(candidate: TrimCandidate): Promise<number | null> {
  return new Promise((resolve) => {
    trimAnswer = resolve;
    trimming.value = candidate;
  });
}

function answerTrim(startMs: number | null): void {
  const answer = trimAnswer;
  trimAnswer = null;
  trimming.value = null;
  answer?.(startMs);
}

/** One file, one outcome. False when the limit stops the files that follow. */
async function addOne(file: PickedFile): Promise<boolean> {
  if (sounds.value.length >= MAX_SOUNDS) {
    toast(c.limit, 'error');
    return false;
  }
  let prepared: PreparedSound | ProcessError;
  try {
    const result = await prepareFile(file, c.fallbackName);
    if (!isProcessError(result) && isTrimCandidate(result)) {
      const start = await askTrim(result);
      if (start === null) return true;
      prepared = await prepareSelection(result, start);
    } else {
      prepared = result;
    }
  } catch {
    // No SHA-256 here (a page served over plain http on the network) or no Web Audio at all.
    toast(c.saveFailed(file.name), 'error');
    return true;
  }
  if (isProcessError(prepared)) {
    toast(refusal(file.name, prepared), 'error');
    return true;
  }
  const ready = prepared;
  const already = sounds.value.find((sound) => sound.id === ready.id);
  if (already) {
    toast(c.duplicate(already.name), 'info');
    return true;
  }
  try {
    const library = await getSoundLibrary();
    const result = await library.add(ready.wav, { name: ready.name, gain: ready.gain });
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

/** Files waiting their turn: they are added one at a time, in the order they came. */
const queue: PickedFile[] = [];

async function enqueue(files: PickedFile[]): Promise<void> {
  queue.push(...files);
  if (busy.value || queue.length === 0) return;
  busy.value = true;
  try {
    let file: PickedFile | undefined;
    while ((file = queue.shift())) {
      if (!(await addOne(file))) queue.length = 0;
    }
  } finally {
    busy.value = false;
  }
}

function onFiles(event: Event): void {
  const el = event.target as HTMLInputElement;
  const files = Array.from(el.files ?? []);
  // The same file picked again must fire `change` again.
  el.value = '';
  void enqueue(files);
}

// --- dropping files on the group ---------------------------------------------------------------

const AUDIO_EXTENSIONS = ACCEPT.split(',');
/** A dropped file the picker would not have offered (a text, an image): refused unread. */
const looksLikeAudio = (file: File): boolean =>
  file.type.startsWith('audio/') || AUDIO_EXTENSIONS.some((ext) => file.name.toLowerCase().endsWith(ext));

const dragDepth = ref(0);
const dropActive = computed(() => dragDepth.value > 0);
const carriesFiles = (event: DragEvent): boolean => Array.from(event.dataTransfer?.types ?? []).includes('Files');

function onDragEnter(event: DragEvent): void {
  if (unavailable.value || systemPicker || !carriesFiles(event)) return;
  event.preventDefault();
  dragDepth.value++;
}

function onDragOver(event: DragEvent): void {
  if (unavailable.value || systemPicker || !carriesFiles(event)) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
}

function onDragLeave(event: DragEvent): void {
  if (!carriesFiles(event)) return;
  dragDepth.value = Math.max(0, dragDepth.value - 1);
}

function onDrop(event: DragEvent): void {
  if (unavailable.value || systemPicker || !carriesFiles(event)) return;
  event.preventDefault();
  dragDepth.value = 0;
  const files = Array.from(event.dataTransfer?.files ?? []);
  const audioFiles: File[] = [];
  for (const file of files) {
    if (looksLikeAudio(file)) audioFiles.push(file);
    else toast(c.undecodable(file.name), 'error');
  }
  void enqueue(audioFiles);
}

// --- listening, renaming, switching ------------------------------------------------------------

async function listen(sound: CustomSound): Promise<void> {
  await audio.unlock();
  if (await audio.previewOwnMeow(sound.id)) return;
  await reload();
  // A file that disappeared is now shown as such; anything else is said.
  if (!sounds.value.find((s) => s.id === sound.id)?.missing) toast(c.playFailed(sound.name), 'error');
}

async function update(sound: CustomSound, patch: SoundPatch, failed: string): Promise<CustomSound | null> {
  try {
    const library = await getSoundLibrary();
    const updated = await library.update(sound.id, patch);
    sounds.value = sounds.value.map((s) => (s.id === updated.id ? { ...s, ...updated } : s));
    return updated;
  } catch {
    toast(failed, 'error');
    await reload();
    return null;
  }
}

async function rename(sound: CustomSound, name: string): Promise<boolean> {
  const updated = await update(sound, { name }, c.renameFailed);
  if (updated) toast(c.renamed(updated.name), 'success');
  return updated !== null;
}

async function toggle(sound: CustomSound, enabled: boolean): Promise<boolean> {
  return (await update(sound, { enabled }, c.switchFailed)) !== null;
}

async function setGain(sound: CustomSound, gain: number): Promise<boolean> {
  return (await update(sound, { gain }, c.switchFailed)) !== null;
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
  <div
    ref="root"
    class="own"
    :class="{ 'own-drop': dropActive }"
    role="group"
    :aria-labelledby="titleId"
    data-testid="own-sounds"
    @dragenter="onDragEnter"
    @dragover="onDragOver"
    @dragleave="onDragLeave"
    @drop="onDrop"
  >
    <h3 :id="titleId" class="own-title">{{ c.title }}</h3>

    <fieldset class="own-source" data-testid="meow-source">
      <legend class="own-legend">{{ c.sourceLabel }}</legend>
      <div class="own-radios">
        <label class="own-radio">
          <input
            type="radio"
            :name="`${uid}-source`"
            value="all"
            data-testid="meow-source-all"
            :checked="source === 'all'"
            @change="setSource('all')"
          />
          {{ c.sourceAll }}
        </label>
        <label class="own-radio" :class="{ 'own-radio-off': !mineAvailable }">
          <input
            type="radio"
            :name="`${uid}-source`"
            value="mine"
            data-testid="meow-source-mine"
            :checked="source === 'mine'"
            :disabled="!mineAvailable"
            :aria-describedby="mineAvailable ? undefined : sourceHintId"
            @change="setSource('mine')"
          />
          {{ c.sourceMine }}
        </label>
      </div>
      <p v-if="!mineAvailable" :id="sourceHintId" class="own-note">{{ c.sourceMineHint }}</p>
    </fieldset>

    <p v-if="unavailable" class="own-note" data-testid="own-sounds-unavailable">{{ c.unavailable }}</p>
    <p v-else-if="loadFailed" class="own-note own-failed" data-testid="own-sounds-load-failed">
      {{ c.loadFailed }}
      <button type="button" class="btn btn-ghost" data-testid="own-sounds-retry" @click="reload">{{ c.retry }}</button>
    </p>
    <p v-else-if="showEmpty" class="own-note" data-testid="own-sounds-empty">{{ c.empty }}</p>

    <ul v-if="sounds.length" class="own-list" role="list" :aria-label="c.listLabel" data-testid="own-sounds-list">
      <OwnSoundRow
        v-for="sound in sounds"
        :key="sound.id"
        :sound="sound"
        :rename="(name: string) => rename(sound, name)"
        :toggle="(enabled: boolean) => toggle(sound, enabled)"
        :set-gain="(gain: number) => setGain(sound, gain)"
        @listen="listen(sound)"
        @remove="askRemove(sound)"
      />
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
      <span v-if="!systemPicker" class="own-note">{{ c.dropNote }}</span>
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

    <!-- While files are dragged over the group: where to let go. Seen, not announced (the
         button is the keyboard's way to add). -->
    <div v-if="dropActive" class="own-drop-hint" aria-hidden="true" data-testid="own-sounds-drop">
      <span>{{ c.dropHint }}</span>
    </div>

    <BundledMeows />

    <SoundPack v-if="!unavailable" :count="exportable" />

    <ConfirmDialog
      :open="pending !== null"
      :title="pending ? c.removeTitle(pending.name) : ''"
      :message="c.removeMessage"
      :confirm-label="c.remove"
      danger
      @confirm="confirmRemove"
      @cancel="cancelRemove"
    />

    <TrimDialog :candidate="trimming" @confirm="answerTrim" @cancel="answerTrim(null)" />
  </div>
</template>

<style scoped>
.own {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
  border-radius: var(--radius-md);
}
.own-title {
  margin: var(--sp-2) 0 0;
  font-size: var(--fs-md);
  color: var(--text);
}
.own-source {
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
  margin: 0;
  padding: 0;
  border: none;
  min-width: 0;
}
.own-legend {
  padding: 0;
  margin-bottom: var(--sp-1);
  font-weight: 600;
  color: var(--text);
}
.own-radios {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-1) var(--sp-4);
}
.own-radio {
  display: inline-flex;
  align-items: center;
  gap: var(--sp-2);
  min-height: var(--tap);
  color: var(--text);
}
.own-radio-off {
  color: var(--text-muted);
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
  margin: 0;
  padding: 0;
  list-style: none;
}
.own-add {
  position: relative;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2) var(--sp-3);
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
/* Files over the group: a dashed frame and the words, over everything in it. */
.own-drop-hint {
  position: absolute;
  inset: calc(-1 * var(--sp-2));
  z-index: 2;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: var(--sp-6, 2rem) var(--sp-4);
  border: 2px dashed var(--accent);
  border-radius: var(--radius-md);
  background: var(--surface);
  background: color-mix(in srgb, var(--surface) 90%, transparent);
  color: var(--text);
  font-weight: 700;
  text-align: center;
  pointer-events: none;
}
/* The group is taller than a phone screen: the words stay in sight while the frame scrolls. */
.own-drop-hint > span {
  position: sticky;
  top: 40vh;
  padding: var(--sp-2) var(--sp-3);
  border-radius: var(--radius-md);
  background: var(--surface);
}
</style>
