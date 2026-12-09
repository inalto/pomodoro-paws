<!-- A newer version of the desktop app: what it is, its notes, and the way to get it. The same
     component is the quiet banner of the Timer page (`banner`) and the block in Impostazioni →
     Aggiornamenti. It reads the shared update state and calls the update actions; it never
     interrupts a session (Aggiorna ora asks first while the timer runs). The release notes come
     from the network: they are shown as text, never as markup. -->
<script setup lang="ts">
import { computed, nextTick, ref, useId } from 'vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import { APP_NAME, RELEASES_URL } from '@/config';
import { t } from '@/i18n';
import { app } from '@/stores/app';
import { updates, updateState } from '@/updates';

const props = withDefaults(defineProps<{ banner?: boolean }>(), { banner: false });
const emit = defineEmits<{ dismissed: [] }>();

const u = t.updates;
/** Long notes are cut: the full text is on the release page. */
const NOTES_MAX = 4000;

const root = ref<HTMLElement | null>(null);
const uid = useId();
const notesId = `${uid}-notes`;
const titleId = `${uid}-title`;
const notesOpen = ref(false);
const askDefer = ref(false);

const info = computed(() => updateState.info);
const phase = computed(() => updateState.phase);
const skipped = computed(() => info.value !== null && app.prefs.updates?.skippedVersion === info.value.version);

const notes = computed(() => {
  const text = (info.value?.notes ?? '').trim();
  return text.length > NOTES_MAX ? `${text.slice(0, NOTES_MAX)}…` : text;
});

const percent = computed(() => {
  const p = updateState.progress;
  if (!p || p.total === null || p.total <= 0) return null;
  return Math.min(100, Math.floor((p.downloaded / p.total) * 100));
});

const megabytes = computed(() => ((updateState.progress?.downloaded ?? 0) / 1_048_576).toFixed(1).replace('.', ','));

/** The sentence that says where things are; it is the live region of the notice. */
const status = computed(() => {
  switch (phase.value) {
    case 'downloading':
      return u.downloading;
    case 'ready':
      return u.ready;
    case 'deferred':
      return app.timer.status === 'idle' ? u.deferredHidden : u.deferred;
    case 'installing':
      return u.installing;
    case 'unsupported':
      return u.unsupported;
    case 'error':
      return updateState.error ? u.errors[updateState.error] : u.errors.other;
    default:
      return '';
  }
});

const canUpdate = computed(() => info.value?.canInstall === true && (phase.value === 'available' || phase.value === 'error'));
const canCancel = computed(() => phase.value === 'downloading' || phase.value === 'deferred');
const showDownloadPage = computed(() => phase.value === 'unsupported' || phase.value === 'error');
const quiet = computed(() => phase.value === 'available' || phase.value === 'unsupported' || phase.value === 'error');

/** After an action the button that had the keyboard may be gone: put it on the next step. */
async function keepFocus(): Promise<void> {
  await nextTick();
  const active = document.activeElement;
  if (active && active !== document.body && active.isConnected) return;
  root.value?.querySelector<HTMLElement>('[data-update-action]')?.focus();
}

async function onUpdate(): Promise<void> {
  const answer = await updates.update();
  if (answer === 'confirm') askDefer.value = true;
  void keepFocus();
}

function onDeferConfirmed(): void {
  askDefer.value = false;
  void updates.updateLater();
  void keepFocus();
}

async function onCancel(): Promise<void> {
  await updates.cancel();
  void keepFocus();
}

function onLater(): void {
  updates.later();
  emit('dismissed');
}

async function onSkip(): Promise<void> {
  await updates.skip();
  if (props.banner) emit('dismissed');
  else void keepFocus();
}
</script>

<template>
  <section
    v-if="info"
    ref="root"
    class="update"
    :class="{ 'is-banner': banner }"
    :aria-labelledby="titleId"
    data-test="update-notice"
  >
    <p :id="titleId" class="title">
      {{ banner || !skipped ? u.available(APP_NAME, info.version) : u.skipped(info.version) }}
    </p>

    <p class="status" role="status" data-test="update-status">{{ status }}</p>

    <div v-if="phase === 'downloading'" class="progress">
      <progress
        :value="percent ?? undefined"
        max="100"
        :aria-label="u.progressLabel"
        :aria-valuetext="percent !== null ? `${percent}%` : undefined"
        data-test="update-progress"
      />
      <span class="tnum muted" aria-hidden="true">
        {{ percent !== null ? u.downloadingPercent(percent) : u.downloadingSize(megabytes) }}
      </span>
    </div>

    <div class="actions">
      <button
        v-if="canUpdate"
        type="button"
        class="btn btn-primary"
        data-update-action
        data-test="update-now"
        @click="onUpdate"
      >
        {{ phase === 'error' ? u.retry : u.updateNow }}
      </button>
      <button
        v-if="canCancel"
        type="button"
        class="btn"
        data-update-action
        data-test="update-cancel"
        @click="onCancel"
      >
        {{ u.cancel }}
      </button>
      <a
        v-if="showDownloadPage"
        class="btn link-out"
        :href="RELEASES_URL"
        target="_blank"
        rel="noopener noreferrer"
        data-update-action
        data-test="update-download-page"
      >
        {{ u.downloadPage }} <span class="sr-only">{{ u.opensExternally }}</span>
      </a>
      <button
        v-if="quiet"
        type="button"
        class="btn btn-ghost"
        :aria-expanded="notesOpen"
        :aria-controls="notesId"
        data-test="update-notes-toggle"
        @click="notesOpen = !notesOpen"
      >
        {{ u.notes }}
      </button>
      <button
        v-if="banner && quiet"
        type="button"
        class="btn btn-ghost"
        data-test="update-later"
        @click="onLater"
      >
        {{ u.later }}
      </button>
    </div>

    <div v-if="quiet" v-show="notesOpen" :id="notesId" class="notes" data-test="update-notes">
      <p class="notes-title">{{ u.notesTitle(info.version) }}</p>
      <!-- Text from the network: interpolated, so nothing in it becomes markup. -->
      <p class="notes-text">{{ notes || u.noNotes }}</p>
    </div>

    <button
      v-if="quiet && !skipped"
      type="button"
      class="skip"
      data-test="update-skip"
      @click="onSkip"
    >
      {{ u.skip }}
    </button>

    <ConfirmDialog
      :open="askDefer"
      :title="u.deferTitle"
      :message="u.deferMessage"
      :confirm-label="u.deferConfirm"
      :cancel-label="u.deferCancel"
      data-test="update-defer"
      @confirm="onDeferConfirmed"
      @cancel="askDefer = false"
    />
  </section>
</template>

<style scoped>
.update {
  display: grid;
  gap: var(--sp-2);
  min-width: 0;
}
.update.is-banner {
  margin-bottom: var(--sp-3);
  padding: var(--sp-3) var(--sp-4);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface);
  color: var(--text);
  box-shadow: var(--shadow-sm);
}
.title {
  margin: 0;
  font-weight: 700;
  line-height: 1.3;
  overflow-wrap: anywhere;
}
.status {
  margin: 0;
  font-size: var(--fs-sm);
  line-height: 1.4;
}
/* Empty, the live region stays in the page (so its next words are read out) but takes no room. */
.status:empty {
  position: absolute;
}
.progress {
  display: grid;
  gap: var(--sp-1);
}
.progress progress {
  width: 100%;
  height: 0.75rem;
  accent-color: var(--accent);
}
.progress span {
  font-size: var(--fs-sm);
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-2);
}
.actions:empty {
  display: none;
}
.link-out {
  text-decoration: none;
}
.notes {
  max-height: 14rem;
  overflow-y: auto;
  padding: var(--sp-3);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface-2);
}
.notes-title {
  margin: 0 0 var(--sp-1);
  font-weight: 700;
  font-size: var(--fs-sm);
}
.notes-text {
  margin: 0;
  font-size: var(--fs-sm);
  white-space: pre-line;
  overflow-wrap: anywhere;
}
.skip {
  justify-self: start;
  min-height: var(--tap);
  padding: 0 var(--sp-1);
  border: 0;
  background: none;
  color: var(--text-muted);
  font: inherit;
  font-size: var(--fs-sm);
  text-decoration: underline;
  text-underline-offset: 0.2em;
  cursor: pointer;
}
.skip:hover {
  color: var(--text);
}
.skip:focus-visible {
  outline: none;
  border-radius: var(--radius-sm);
  box-shadow: var(--focus-ring);
}
</style>
