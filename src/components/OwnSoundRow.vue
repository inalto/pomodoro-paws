<!-- One of the user's own meows in "I tuoi miagolii" (docs/custom-sounds-plan.md, Phase 2): its
     name and duration, its switch (in the random pick or not), Ascolta, Rinomina (an inline field:
     Enter or Salva saves, Esc or Annulla cancels, the focus goes back to Rinomina), Elimina, and
     its volume. A sound whose file is gone shows "File mancante" and only Elimina. The parent
     owns the library: it is asked through the `rename`, `toggle` and `setGain` props. -->
<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue';
import type { CustomSound } from '@/audio/library';
import { cleanName, MAX_GAIN, MAX_NAME_LENGTH, MIN_GAIN } from '@/audio/process';
import { t } from '@/i18n';

const props = defineProps<{
  sound: CustomSound;
  /** Saves a new name (already cleaned); resolves false when it could not be saved (said by the parent). */
  rename: (name: string) => Promise<boolean>;
  /** Both resolve false when the change could not be saved: the row then shows the stored value
   *  again (the parent's reload leaves `sound` as it was, so Vue would not touch the control). */
  toggle: (enabled: boolean) => Promise<boolean>;
  setGain: (gain: number) => Promise<boolean>;
}>();

const emit = defineEmits<{ listen: []; remove: [] }>();

const c = t.settings.sound.custom;
const uid = useId();
const nameId = `${uid}-name`;
const errorId = `${uid}-error`;

const editing = ref(false);
const draft = ref('');
const error = ref(false);
const saving = ref(false);
const field = ref<HTMLInputElement | null>(null);
const renameButton = ref<HTMLButtonElement | null>(null);

// --- rename ----------------------------------------------------------------------------------

async function startRename(): Promise<void> {
  draft.value = props.sound.name;
  error.value = false;
  editing.value = true;
  await nextTick();
  field.value?.focus();
  field.value?.select();
}

async function stopRename(): Promise<void> {
  editing.value = false;
  error.value = false;
  await nextTick();
  renameButton.value?.focus();
}

async function saveRename(): Promise<void> {
  if (saving.value) return;
  const name = cleanName(draft.value);
  if (!name) {
    error.value = true;
    field.value?.focus();
    return;
  }
  if (name === props.sound.name) {
    await stopRename();
    return;
  }
  saving.value = true;
  try {
    if (await props.rename(name)) await stopRename();
    else field.value?.focus();
  } finally {
    saving.value = false;
  }
}

function onFieldKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter') {
    event.preventDefault();
    void saveRename();
  } else if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    void stopRename();
  }
}

// --- volume ----------------------------------------------------------------------------------

/** The gain in percent, as the slider shows it (100 % = the file as it is). */
const percent = ref(Math.round(props.sound.gain * 100));
watch(() => props.sound.gain, (gain) => { percent.value = Math.round(gain * 100); });
const MIN_PERCENT = Math.round(MIN_GAIN * 100);
const MAX_PERCENT = Math.round(MAX_GAIN * 100);
const volumeText = computed(() => c.volumeValue(percent.value));

function onVolumeInput(event: Event): void {
  const value = Number((event.target as HTMLInputElement).value);
  if (Number.isFinite(value)) percent.value = Math.min(MAX_PERCENT, Math.max(MIN_PERCENT, Math.round(value)));
}

/** Stored when the slider is let go (or a key moved it): one write, not one per pixel. */
async function onVolumeChange(): Promise<void> {
  const gain = percent.value / 100;
  if (gain === props.sound.gain) return;
  if (!(await props.setGain(gain))) percent.value = Math.round(props.sound.gain * 100);
}

async function onSwitchChange(event: Event): Promise<void> {
  const box = event.target as HTMLInputElement;
  if (!(await props.toggle(box.checked))) box.checked = props.sound.enabled;
}
</script>

<template>
  <li class="own-row" data-own-sound-row :data-testid="`own-sound-${sound.id}`">
    <div class="own-head">
      <div class="own-text">
        <span :id="nameId" class="own-name">{{ sound.name }}</span>
        <span class="own-meta" :class="{ 'own-missing': sound.missing }">
          {{ sound.missing ? c.missing : c.duration(sound.durationMs) }}
        </span>
      </div>
      <input
        v-if="!sound.missing"
        class="switch"
        type="checkbox"
        role="switch"
        data-testid="own-sound-switch"
        :checked="sound.enabled"
        :aria-labelledby="nameId"
        @change="onSwitchChange"
      />
    </div>

    <div v-if="editing" class="own-rename">
      <input
        ref="field"
        v-model="draft"
        class="input own-field"
        type="text"
        :maxlength="MAX_NAME_LENGTH"
        autocomplete="off"
        spellcheck="false"
        :aria-label="c.renameField(sound.name)"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="error ? errorId : undefined"
        data-testid="own-sound-name-field"
        @keydown="onFieldKeydown"
      />
      <button type="button" class="btn" data-testid="own-sound-rename-save" :aria-disabled="saving ? 'true' : undefined" @click="saveRename">
        {{ c.renameSave }}
      </button>
      <button type="button" class="btn btn-ghost" data-testid="own-sound-rename-cancel" @click="stopRename">
        {{ c.renameCancel }}
      </button>
      <p v-if="error" :id="errorId" class="own-error" role="alert">{{ c.nameEmpty }}</p>
    </div>

    <div v-else class="own-actions">
      <button
        v-if="!sound.missing"
        type="button"
        class="btn btn-ghost"
        data-testid="own-sound-listen"
        :aria-label="c.listenLabel(sound.name)"
        @click="emit('listen')"
      >
        {{ c.listen }}
      </button>
      <button
        v-if="!sound.missing"
        ref="renameButton"
        type="button"
        class="btn btn-ghost"
        data-testid="own-sound-rename"
        :aria-label="c.renameLabel(sound.name)"
        @click="startRename"
      >
        {{ c.rename }}
      </button>
      <button
        type="button"
        class="btn btn-ghost"
        data-testid="own-sound-remove"
        :aria-label="c.removeLabel(sound.name)"
        @click="emit('remove')"
      >
        {{ c.remove }}
      </button>
    </div>

    <div v-if="!sound.missing && !editing" class="own-volume">
      <span class="own-meta" aria-hidden="true">{{ c.volume }}</span>
      <input
        class="own-range"
        type="range"
        :min="MIN_PERCENT"
        :max="MAX_PERCENT"
        step="5"
        :value="percent"
        :aria-label="c.volumeLabel(sound.name)"
        :aria-valuetext="volumeText"
        data-testid="own-sound-volume"
        @input="onVolumeInput"
        @change="onVolumeChange"
      />
      <output class="own-readout" aria-hidden="true">{{ volumeText }}</output>
    </div>
  </li>
</template>

<style scoped>
.own-row {
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
  padding: var(--sp-2) 0;
  border-top: 1px solid var(--border);
}
.own-row:first-child {
  border-top: none;
}
.own-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-3);
  min-height: var(--tap);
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
.own-actions,
.own-rename {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2);
}
.own-field {
  flex: 1 1 10rem;
  min-width: 0;
}
.own-error {
  flex-basis: 100%;
  margin: 0;
  font-size: var(--fs-sm);
  color: var(--danger);
}
.own-volume {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
}
.own-range {
  flex: 1 1 auto;
  max-width: 14rem;
}
.own-readout {
  min-width: 3.5em;
  font-size: var(--fs-sm);
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}
</style>
