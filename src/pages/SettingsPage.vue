<!-- Every control saves on change: there is no Save button. -->
<script setup lang="ts">
import { computed, ref, unref } from 'vue';
import { audio, type SoundId } from '@/audio';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import ImportDialog from '@/components/ImportDialog.vue';
import NumberStepper from '@/components/NumberStepper.vue';
import PresetPicker from '@/components/PresetPicker.vue';
import SettingRow from '@/components/SettingRow.vue';
import VolumeSlider from '@/components/VolumeSlider.vue';
import { useNotifications } from '@/composables/useNotifications';
import { LIMITS, type Preset } from '@/config';
import { t } from '@/i18n';
import { app, call, refresh, savePrefs, saveSettings } from '@/stores/app';
import { toast } from '@/toast';
import { exportHistory, pickImportFile } from '@/transfer';
import type { AmbientId, MotionChoice, Settings, SoundPrefs, ThemeChoice } from '@/types';

const s = t.settings;

// --- Timer -----------------------------------------------------------------

const durations: { key: 'focus_min' | 'short_break_min' | 'long_break_min'; label: string }[] = [
  { key: 'focus_min', label: s.timer.focus },
  { key: 'short_break_min', label: s.timer.shortBreak },
  { key: 'long_break_min', label: s.timer.longBreak },
];

const sessionActive = computed(() => app.timer.status !== 'idle');

function save(patch: Partial<Settings>) {
  void saveSettings(patch);
}

function selectPreset(preset: Preset) {
  // One request, so the three durations change together.
  save({
    focus_min: preset.focus_min,
    short_break_min: preset.short_break_min,
    long_break_min: preset.long_break_min,
  });
}

const isChecked = (event: Event) => (event.target as HTMLInputElement).checked;

// --- Sounds ----------------------------------------------------------------

const oneShots: { id: SoundId; label: string }[] = [
  { id: 'bell', label: s.sound.bell },
  { id: 'meow', label: s.sound.meow },
  { id: 'tick', label: s.sound.tick },
];
const ambients: AmbientId[] = ['rain', 'cafe', 'lofi'];

function saveSound(patch: Partial<SoundPrefs>) {
  const current = app.prefs.sound;
  void savePrefs({ sound: { ...current, ambient: { ...current.ambient }, ...patch } });
}

function saveAmbient(id: AmbientId, level: number) {
  saveSound({ ambient: { ...app.prefs.sound.ambient, [id]: level } });
}

async function trySound(id: SoundId) {
  await audio.unlock();
  audio.play(id, true);
}

async function tryAmbient(id: AmbientId) {
  await audio.unlock();
  audio.previewAmbient(id);
}

// --- Notifications ---------------------------------------------------------

const notifications = useNotifications();
const permission = computed<string>(() => String(unref(notifications.permission)));
/** Set when the user asked for notifications and the permission was not granted. */
const refused = ref(false);
const notificationProblem = computed(() => {
  if (permission.value === 'unsupported') return s.notifications.unsupported;
  if (permission.value === 'denied' || refused.value) return s.notifications.denied;
  return null;
});

async function toggleNotifications(event: Event) {
  const input = event.target as HTMLInputElement;
  if (!input.checked) {
    refused.value = false;
    save({ notifications: false });
    return;
  }
  let granted = false;
  try {
    const result: unknown = await notifications.requestPermission();
    granted = result === 'granted' || result === true || permission.value === 'granted';
  } catch {
    granted = false;
  }
  refused.value = !granted;
  if (granted) save({ notifications: true });
  // The stored value did not change, so nothing would re-render the box: put it back by hand.
  else input.checked = false;
}

// --- Appearance ------------------------------------------------------------

const themes: ThemeChoice[] = ['system', 'light', 'dark'];
const motions: MotionChoice[] = ['system', 'reduced', 'full'];

// --- Data ------------------------------------------------------------------

const includeSettings = ref(true);
const busy = ref(false);
const importText = ref<string | null>(null);
const confirmClear = ref(false);

async function doExport() {
  if (busy.value) return;
  busy.value = true;
  try {
    if (await exportHistory(includeSettings.value)) toast(s.data.exported, 'success');
  } catch {
    toast(s.data.exportFailed, 'error');
  } finally {
    busy.value = false;
  }
}

async function doImport() {
  if (busy.value) return;
  busy.value = true;
  try {
    const text = await pickImportFile();
    if (text !== null) importText.value = text;
  } catch (error) {
    toast(error instanceof Error && error.message ? error.message : s.data.readFailed, 'error');
  } finally {
    busy.value = false;
  }
}

async function clearHistory() {
  confirmClear.value = false;
  try {
    await call({ type: 'clear_history' }, 'ok');
    await refresh();
    toast(s.data.cleared, 'success');
  } catch {
    toast(s.data.clearFailed, 'error');
  }
}
</script>

<template>
  <main class="page settings">
    <h1 class="page-title">{{ s.title }}</h1>
    <p class="muted intro">{{ s.intro }}</p>

    <section class="card section" aria-labelledby="set-timer">
      <h2 id="set-timer" class="section-title">{{ s.timer.title }}</h2>

      <PresetPicker
        :focus-min="app.settings.focus_min"
        :short-break-min="app.settings.short_break_min"
        :long-break-min="app.settings.long_break_min"
        @select="selectPreset"
      />

      <SettingRow v-for="d in durations" :key="d.key" v-slot="{ labelId }" :label="d.label">
        <NumberStepper
          :data-testid="`stepper-${d.key}`"
          :model-value="app.settings[d.key]"
          :min="LIMITS.minMinutes"
          :max="LIMITS.maxMinutes"
          :label="d.label"
          :labelledby="labelId"
          :unit="s.minutes"
          @update:model-value="save({ [d.key]: $event })"
        />
      </SettingRow>

      <SettingRow v-slot="{ labelId }" :label="s.timer.cycles">
        <NumberStepper
          data-testid="stepper-cycles"
          :model-value="app.settings.cycles_before_long"
          :min="LIMITS.minCycles"
          :max="LIMITS.maxCycles"
          :label="s.timer.cycles"
          :labelledby="labelId"
          @update:model-value="save({ cycles_before_long: $event })"
        />
      </SettingRow>

      <SettingRow v-slot="{ labelId }" :label="s.timer.autoBreaks">
        <input
          class="pk-switch"
          type="checkbox"
          role="switch"
          data-testid="switch-auto-breaks"
          :checked="app.settings.auto_start_breaks"
          :aria-labelledby="labelId"
          @change="save({ auto_start_breaks: isChecked($event) })"
        />
      </SettingRow>

      <SettingRow v-slot="{ labelId }" :label="s.timer.autoFocus">
        <input
          class="pk-switch"
          type="checkbox"
          role="switch"
          data-testid="switch-auto-focus"
          :checked="app.settings.auto_start_focus"
          :aria-labelledby="labelId"
          @change="save({ auto_start_focus: isChecked($event) })"
        />
      </SettingRow>

      <p v-if="sessionActive" class="note" role="note" data-testid="running-note">{{ s.timer.runningNote }}</p>
    </section>

    <section class="card section" aria-labelledby="set-goal">
      <h2 id="set-goal" class="section-title">{{ s.goal.title }}</h2>

      <SettingRow v-slot="{ labelId, hintId }" :label="s.goal.ask" :hint="s.goal.askHint">
        <input
          class="pk-switch"
          type="checkbox"
          role="switch"
          data-testid="switch-ask-goal"
          :checked="app.prefs.askDailyGoal"
          :aria-labelledby="labelId"
          :aria-describedby="hintId"
          @change="savePrefs({ askDailyGoal: isChecked($event) })"
        />
      </SettingRow>

      <SettingRow v-slot="{ labelId }" :label="s.goal.defaultGoal" :hint="s.goal.defaultGoalHint">
        <NumberStepper
          data-testid="stepper-default-goal"
          :model-value="app.prefs.defaultGoal"
          :min="1"
          :max="LIMITS.maxGoal"
          :label="s.goal.defaultGoal"
          :labelledby="labelId"
          @update:model-value="savePrefs({ defaultGoal: $event })"
        />
      </SettingRow>
    </section>

    <section class="card section" aria-labelledby="set-sound">
      <h2 id="set-sound" class="section-title">{{ s.sound.title }}</h2>

      <SettingRow v-slot="{ labelId }" :label="s.sound.enabled">
        <input
          class="pk-switch"
          type="checkbox"
          role="switch"
          data-testid="switch-sound"
          :checked="app.prefs.sound.enabled"
          :aria-labelledby="labelId"
          @change="saveSound({ enabled: isChecked($event) })"
        />
      </SettingRow>

      <SettingRow :label="s.sound.master">
        <VolumeSlider
          data-testid="volume-master"
          :model-value="app.prefs.sound.master"
          :label="s.sound.master"
          @update:model-value="saveSound({ master: $event })"
        />
      </SettingRow>

      <SettingRow v-for="sound in oneShots" :key="sound.id" v-slot="{ labelId }" :label="sound.label">
        <button
          type="button"
          class="btn btn-ghost"
          :data-testid="`try-${sound.id}`"
          :aria-label="s.sound.tryLabel(sound.label)"
          @click="trySound(sound.id)"
        >
          {{ s.sound.try }}
        </button>
        <input
          class="pk-switch"
          type="checkbox"
          role="switch"
          :data-testid="`switch-${sound.id}`"
          :checked="app.prefs.sound[sound.id]"
          :aria-labelledby="labelId"
          @change="saveSound({ [sound.id]: isChecked($event) })"
        />
      </SettingRow>

      <h3 class="sub-title">{{ s.sound.ambientTitle }}</h3>
      <p class="note">{{ s.sound.ambientNote }}</p>

      <SettingRow v-for="id in ambients" :key="id" :label="s.sound.ambient[id]">
        <VolumeSlider
          :data-testid="`volume-${id}`"
          :model-value="app.prefs.sound.ambient[id]"
          :label="s.sound.ambient[id]"
          @update:model-value="saveAmbient(id, $event)"
        />
        <button
          type="button"
          class="btn btn-ghost"
          :data-testid="`preview-${id}`"
          :aria-label="s.sound.previewLabel(s.sound.ambient[id])"
          @click="tryAmbient(id)"
        >
          {{ s.sound.preview }}
        </button>
      </SettingRow>
    </section>

    <section class="card section" aria-labelledby="set-notifications">
      <h2 id="set-notifications" class="section-title">{{ s.notifications.title }}</h2>

      <SettingRow v-slot="{ labelId, hintId }" :label="s.notifications.enabled" :hint="s.notifications.hint">
        <input
          class="pk-switch"
          type="checkbox"
          role="switch"
          data-testid="switch-notifications"
          :checked="app.settings.notifications"
          :disabled="permission === 'unsupported'"
          :aria-labelledby="labelId"
          :aria-describedby="hintId"
          @change="toggleNotifications"
        />
      </SettingRow>
      <p v-if="notificationProblem" class="note warning" role="alert" data-testid="notifications-problem">
        {{ notificationProblem }}
      </p>
    </section>

    <section class="card section" aria-labelledby="set-appearance">
      <h2 id="set-appearance" class="section-title">{{ s.appearance.title }}</h2>

      <SettingRow v-slot="{ labelId }" :label="s.appearance.theme">
        <div class="segmented" role="radiogroup" :aria-labelledby="labelId">
          <label v-for="choice in themes" :key="choice" class="segment">
            <input
              class="segment-input"
              type="radio"
              name="pk-theme"
              :value="choice"
              :checked="app.prefs.theme === choice"
              @change="savePrefs({ theme: choice })"
            />
            <span class="segment-face">{{ s.appearance.themes[choice] }}</span>
          </label>
        </div>
      </SettingRow>

      <SettingRow v-slot="{ labelId }" :label="s.appearance.motion">
        <div class="segmented" role="radiogroup" :aria-labelledby="labelId">
          <label v-for="choice in motions" :key="choice" class="segment">
            <input
              class="segment-input"
              type="radio"
              name="pk-motion"
              :value="choice"
              :checked="app.prefs.motion === choice"
              @change="savePrefs({ motion: choice })"
            />
            <span class="segment-face">{{ s.appearance.motions[choice] }}</span>
          </label>
        </div>
      </SettingRow>
    </section>

    <section class="card section" aria-labelledby="set-data">
      <h2 id="set-data" class="section-title">{{ s.data.title }}</h2>
      <p class="note">{{ s.data.privacy }}</p>

      <div class="data-row">
        <button type="button" class="btn btn-primary" data-testid="export" :disabled="busy" @click="doExport">
          {{ s.data.export }}
        </button>
        <label class="check">
          <input v-model="includeSettings" type="checkbox" data-testid="include-settings" />
          <span>{{ s.data.includeSettings }}</span>
        </label>
      </div>

      <div class="data-row">
        <button type="button" class="btn" data-testid="import" :disabled="busy" @click="doImport">
          {{ s.data.import }}
        </button>
      </div>

      <div class="data-row">
        <button type="button" class="btn btn-danger" data-testid="clear-history" @click="confirmClear = true">
          {{ s.data.clear }}
        </button>
      </div>
    </section>

    <ImportDialog :open="importText !== null" :text="importText ?? ''" @close="importText = null" />

    <ConfirmDialog
      :open="confirmClear"
      :title="s.data.clearTitle"
      :message="s.data.clearMessage"
      :confirm-label="s.data.clearConfirm"
      :cancel-label="t.common.cancel"
      danger
      @confirm="clearHistory"
      @cancel="confirmClear = false"
    />
  </main>
</template>

<style scoped>
.intro {
  margin-top: 0;
}
.section {
  display: flex;
  flex-direction: column;
  gap: var(--sp-4);
  margin-bottom: var(--sp-5);
}
.section > * {
  margin-block: 0;
}
.sub-title {
  margin: var(--sp-2) 0 0;
  font-size: var(--fs-md);
  color: var(--text);
}
.note {
  margin: 0;
  font-size: var(--fs-sm);
  color: var(--text-muted);
}
.warning {
  padding: var(--sp-3);
  border: 1px solid var(--danger);
  border-radius: var(--radius-sm);
  color: var(--text);
}

/* Switch: a native checkbox drawn as a track with a knob. */
.pk-switch {
  -webkit-appearance: none;
  appearance: none;
  position: relative;
  flex: none;
  width: 3.25rem;
  height: 2rem;
  /* The visible track is 32px tall; the margin brings the hit area to 44px. */
  margin: 6px 0;
  border: 2px solid var(--warm-gray);
  border-radius: var(--radius-pill);
  background: var(--surface-2);
  cursor: pointer;
  transition: background var(--dur) var(--ease), border-color var(--dur) var(--ease);
}
.pk-switch::before {
  content: '';
  position: absolute;
  inset: -8px;
}
.pk-switch::after {
  content: '';
  position: absolute;
  top: 3px;
  left: 3px;
  width: 1.25rem;
  height: 1.25rem;
  border-radius: 50%;
  background: var(--warm-gray);
  transition: transform var(--dur) var(--ease), background var(--dur) var(--ease);
}
.pk-switch:checked {
  border-color: var(--accent);
  background: var(--accent);
}
.pk-switch:checked::after {
  transform: translateX(1.25rem);
  background: var(--on-accent);
}
.pk-switch:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}
.pk-switch:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* Segmented radio group. */
.segmented {
  display: inline-flex;
  flex-wrap: wrap;
  max-width: 100%;
  padding: 3px;
  min-height: var(--tap);
  box-sizing: border-box;
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  background: var(--surface-2);
}
.segment {
  position: relative;
  cursor: pointer;
}
.segment-input {
  position: absolute;
  /* The face is 36px tall; the input reaches 4px further up and down for a 44px target. */
  inset: -4px 0;
  width: 100%;
  height: calc(100% + 8px);
  margin: 0;
  opacity: 0;
  cursor: pointer;
}
.segment-face {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: calc(var(--tap) - 8px);
  padding: 0 var(--sp-4);
  border-radius: var(--radius-pill);
  color: var(--text);
  font-size: var(--fs-sm);
  transition: background var(--dur-fast) var(--ease), color var(--dur-fast) var(--ease);
}
.segment-input:checked + .segment-face {
  background: var(--accent);
  color: var(--on-accent);
  font-weight: 600;
}
.segment-input:focus-visible + .segment-face {
  box-shadow: var(--focus-ring);
}

.data-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-3);
}
.check {
  display: inline-flex;
  align-items: center;
  gap: var(--sp-2);
  min-height: var(--tap);
  cursor: pointer;
}
.check input {
  width: 1.25rem;
  height: 1.25rem;
  accent-color: var(--accent);
}
.check input:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}
</style>
