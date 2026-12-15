<!-- Every control saves on change: there is no Save button. -->
<script setup lang="ts">
import { computed, nextTick, ref, unref } from 'vue';
import { audio, type SoundId } from '@/audio';
import { LOFI_TRACK_IDS, lofiChoicePref } from '@/audio/lofi-tracks';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import CustomSounds from '@/components/CustomSounds.vue';
import EventSounds from '@/components/EventSounds.vue';
import ImportDialog from '@/components/ImportDialog.vue';
import NumberStepper from '@/components/NumberStepper.vue';
import PresetPicker from '@/components/PresetPicker.vue';
import SettingRow from '@/components/SettingRow.vue';
import UpdateNotice from '@/components/UpdateNotice.vue';
import VolumeSlider from '@/components/VolumeSlider.vue';
import { commitPrefs, commitSettings } from '@/commit';
import { useNotifications } from '@/composables/useNotifications';
import { APP_VERSION, LIMITS, RELEASES_URL, type Preset } from '@/config';
import { t } from '@/i18n';
import { miniWindowSupport } from '@/mini';
import { defaultMiniPrefs } from '@/prefs';
import { app, call, refresh } from '@/stores/app';
import { toast } from '@/toast';
import { exportHistory, pickImportFile } from '@/transfer';
import type { AmbientId, LofiChoice, MiniPrefs, MotionChoice, Prefs, Settings, SoundPrefs, ThemeChoice } from '@/types';
import { updates, updatesSupported, updateState } from '@/updates';

const s = t.settings;

// --- Timer -----------------------------------------------------------------

const durations: { key: 'focus_min' | 'short_break_min' | 'long_break_min'; label: string }[] = [
  { key: 'focus_min', label: s.timer.focus },
  { key: 'short_break_min', label: s.timer.shortBreak },
  { key: 'long_break_min', label: s.timer.longBreak },
];

const sessionActive = computed(() => app.timer.status !== 'idle');

// Nothing waits for these saves: a failure puts the old value back (the store does) and is told
// in a toast (commit.ts), instead of being lost as an unhandled rejection.
function save(patch: Partial<Settings>) {
  void commitSettings(patch);
}

function savePref(patch: Partial<Prefs>) {
  void commitPrefs(patch);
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

const oneShots: { id: 'bell' | 'meow' | 'tick'; label: string }[] = [
  { id: 'bell', label: s.sound.bell },
  { id: 'meow', label: s.sound.meow },
  { id: 'tick', label: s.sound.tick },
];
const ambients: AmbientId[] = ['rain', 'cafe', 'lofi'];

function saveSound(patch: Partial<SoundPrefs>) {
  const current = app.prefs.sound;
  savePref({ sound: { ...current, ambient: { ...current.ambient }, ...patch } });
}

function saveAmbient(id: AmbientId, level: number) {
  saveSound({ ambient: { ...app.prefs.sound.ambient, [id]: level } });
}

async function trySound(id: SoundId) {
  await audio.unlock();
  audio.play(id, true);
}

/** The tune of the lo-fi bed: 'random' (the default, also for prefs saved before the choice) or one. */
const lofiChoice = computed<LofiChoice>(() => lofiChoicePref(app.prefs.sound.lofiTrack));
const lofiOptions: { value: LofiChoice; label: string }[] = [
  { value: 'random', label: s.sound.lofiRandom },
  ...LOFI_TRACK_IDS.map((id) => ({ value: id, label: s.sound.lofiTracks[id] })),
];

async function chooseLofi(event: Event) {
  const select = event.target as HTMLSelectElement;
  const value = lofiChoicePref(select.value);
  if (value !== select.value) return;
  const ok = await commitPrefs({ sound: { ...app.prefs.sound, ambient: { ...app.prefs.sound.ambient }, lofiTrack: value } });
  if (!ok) {
    // The store put the old value back; the select still shows the new one.
    await nextTick();
    select.value = lofiChoice.value;
  }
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
/**
 * The setting is on but this browser was never asked (the setting came from an import, or the
 * site data was cleared): nothing would arrive. The switch shows what really happens, and a
 * button offers to finish the job. Nothing is changed in storage just by opening the page.
 */
const needsPermission = computed(() =>
  app.settings.notifications && permission.value === 'default' && !refused.value);
const notificationsOn = computed(() => app.settings.notifications && permission.value === 'granted');
const notificationsNoteId = 'set-notifications-note';

/** Ask the user (from a click). True when notifications can be shown. */
async function askPermission(): Promise<boolean> {
  try {
    const result: unknown = await notifications.requestPermission();
    return result === 'granted' || result === true || permission.value === 'granted';
  } catch {
    return false;
  }
}

async function toggleNotifications(event: Event) {
  const input = event.target as HTMLInputElement;
  if (!input.checked) {
    refused.value = false;
    save({ notifications: false });
    return;
  }
  const granted = await askPermission();
  refused.value = !granted;
  const saved = granted && await commitSettings({ notifications: true });
  await nextTick();
  // Refused, or not saved: nothing changed that would re-render the box, so put it back by hand.
  input.checked = saved || notificationsOn.value;
}

/** "Consenti le notifiche": the setting is already on, only the permission is missing. */
async function allowNotifications() {
  const granted = await askPermission();
  refused.value = !granted;
  // Refused: the setting says what is true from now on, and the note explains how to change it.
  if (!granted) save({ notifications: false });
  await nextTick();
  notificationsSwitch.value?.focus();
}

const notificationsSwitch = ref<HTMLInputElement | null>(null);

// --- Appearance ------------------------------------------------------------

const themes: ThemeChoice[] = ['system', 'light', 'dark'];
const motions: MotionChoice[] = ['system', 'reduced', 'full'];

// --- Mini window (desktop app only) -----------------------------------------

const miniSupport = miniWindowSupport();
/** Prefs saved by an older version have no `mini`: both options read as on. */
const miniPrefs = computed(() => app.prefs.mini ?? defaultMiniPrefs());

function saveMini(patch: Partial<MiniPrefs>) {
  savePref({ mini: { ...miniPrefs.value, ...patch } });
}

// --- Updates (desktop app only) ---------------------------------------------

const u = t.updates;
const updatesHere = updatesSupported();
const checkOn = computed(() => app.prefs.updates?.check === true);
const lastCheckFormat = new Intl.DateTimeFormat('it-IT', { dateStyle: 'long', timeStyle: 'short' });
const lastCheck = computed(() => {
  const ms = app.prefs.updates?.lastCheckMs ?? null;
  return ms === null ? u.neverChecked : u.lastCheck(lastCheckFormat.format(new Date(ms)));
});
/** What the last check said, when it was the user's ("Controlla ora"). */
const checkResult = computed(() => {
  if (updateState.phase === 'checking') return u.checking;
  if (updateState.upToDate) return u.upToDate;
  if (updateState.phase === 'error' && updateState.info === null && updateState.error) return u.errors[updateState.error];
  return '';
});
const checkFailed = computed(() => updateState.phase === 'error' && updateState.info === null);

function toggleUpdates(event: Event) {
  void updates.setEnabled(isChecked(event));
}

// --- Data ------------------------------------------------------------------

const includeSettings = ref(true);
const busy = ref(false);
const importText = ref<string | null>(null);
const confirmClear = ref(false);
const importButton = ref<HTMLButtonElement | null>(null);

/** The keyboard goes back to the button the import started from, wherever the file picker left it. */
async function focusImportButton() {
  await nextTick();
  importButton.value?.focus();
}

function closeImport() {
  importText.value = null;
  void focusImportButton();
}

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
    // No dialog opened (picker cancelled, unreadable file): the disabled button lost the focus.
    if (importText.value === null && (document.activeElement === document.body || document.activeElement === null)) {
      void focusImportButton();
    }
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
          @change="savePref({ askDailyGoal: isChecked($event) })"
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
          @update:model-value="savePref({ defaultGoal: $event })"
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

      <EventSounds />

      <CustomSounds />

      <h3 class="sub-title">{{ s.sound.ambientTitle }}</h3>
      <p class="note">{{ s.sound.ambientNote }}</p>

      <SettingRow v-for="id in ambients" :key="id" :label="s.sound.ambient[id]">
        <div class="ambient-control">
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
        </div>
      </SettingRow>

      <SettingRow v-slot="{ labelId, hintId }" :label="s.sound.lofiTrack" :hint="s.sound.lofiTrackHint">
        <select
          class="select lofi-select"
          data-testid="lofi-track"
          :aria-labelledby="labelId"
          :aria-describedby="hintId"
          :value="lofiChoice"
          @change="chooseLofi"
        >
          <option v-for="option in lofiOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
        </select>
      </SettingRow>
    </section>

    <section class="card section" aria-labelledby="set-notifications">
      <h2 id="set-notifications" class="section-title">{{ s.notifications.title }}</h2>

      <SettingRow v-slot="{ labelId, hintId }" :label="s.notifications.enabled" :hint="s.notifications.hint">
        <input
          class="pk-switch"
          type="checkbox"
          role="switch"
          ref="notificationsSwitch"
          data-testid="switch-notifications"
          :checked="notificationsOn"
          :disabled="permission === 'unsupported'"
          :aria-labelledby="labelId"
          :aria-describedby="notificationProblem || needsPermission ? `${hintId} ${notificationsNoteId}` : hintId"
          @change="toggleNotifications"
        />
      </SettingRow>
      <!-- A state that was already there when the page opened is plain text, tied to the switch;
           only the answer to something the user just did interrupts as an alert. -->
      <p
        v-if="notificationProblem && !refused"
        :id="notificationsNoteId"
        class="note warning"
        data-testid="notifications-problem"
      >
        {{ notificationProblem }}
      </p>
      <p
        v-else-if="refused"
        :id="notificationsNoteId"
        class="note warning"
        role="alert"
        data-testid="notifications-problem"
      >
        {{ notificationProblem }}
      </p>
      <div v-else-if="needsPermission" :id="notificationsNoteId" class="note warning permission" data-testid="notifications-permission">
        <p>{{ s.notifications.needsPermission }}</p>
        <button type="button" class="btn" data-testid="notifications-allow" @click="allowNotifications">
          {{ s.notifications.allow }}
        </button>
      </div>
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
              @change="savePref({ theme: choice })"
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
              @change="savePref({ motion: choice })"
            />
            <span class="segment-face">{{ s.appearance.motions[choice] }}</span>
          </label>
        </div>
      </SettingRow>

      <SettingRow v-slot="{ labelId, hintId }" :label="s.appearance.shortcuts" :hint="s.appearance.shortcutsHint">
        <input
          class="pk-switch"
          type="checkbox"
          role="switch"
          data-testid="switch-shortcuts"
          :checked="app.prefs.shortcuts"
          :aria-labelledby="labelId"
          :aria-describedby="hintId"
          @change="savePref({ shortcuts: isChecked($event) })"
        />
      </SettingRow>
    </section>

    <section
      v-if="miniSupport.alwaysOnTop"
      class="card section"
      aria-labelledby="set-mini"
      data-testid="mini-section"
    >
      <h2 id="set-mini" class="section-title">{{ s.mini.title }}</h2>

      <SettingRow v-slot="{ labelId, hintId }" :label="s.mini.onTop" :hint="s.mini.onTopHint">
        <input
          class="pk-switch"
          type="checkbox"
          role="switch"
          data-testid="switch-mini-on-top"
          :checked="miniPrefs.alwaysOnTop"
          :aria-labelledby="labelId"
          :aria-describedby="hintId"
          @change="saveMini({ alwaysOnTop: isChecked($event) })"
        />
      </SettingRow>

      <SettingRow
        v-if="miniSupport.allDesktops"
        v-slot="{ labelId, hintId }"
        :label="miniSupport.dock ? s.mini.allDesktopsMac : s.mini.allDesktops"
        :hint="miniSupport.dock && miniPrefs.alwaysOnTop && miniPrefs.allDesktops ? s.mini.allDesktopsMacHint : undefined"
      >
        <input
          class="pk-switch"
          type="checkbox"
          role="switch"
          data-testid="switch-mini-all-desktops"
          :checked="miniPrefs.allDesktops"
          :aria-labelledby="labelId"
          :aria-describedby="hintId"
          @change="saveMini({ allDesktops: isChecked($event) })"
        />
      </SettingRow>
    </section>

    <section v-if="updatesHere" class="card section" aria-labelledby="set-updates" data-testid="updates-section">
      <h2 id="set-updates" class="section-title">{{ u.title }}</h2>

      <SettingRow v-slot="{ labelId, hintId }" :label="u.check" :hint="u.checkHint">
        <input
          class="pk-switch"
          type="checkbox"
          role="switch"
          data-testid="switch-updates"
          :checked="checkOn"
          :aria-labelledby="labelId"
          :aria-describedby="hintId"
          @change="toggleUpdates"
        />
      </SettingRow>

      <p class="note" data-testid="updates-version">{{ u.installed(APP_VERSION) }}</p>
      <template v-if="checkOn">
        <p class="note" data-testid="updates-last-check">{{ lastCheck }}</p>
        <div class="data-row">
          <button
            type="button"
            class="btn"
            data-testid="updates-check-now"
            :disabled="updateState.phase === 'checking' || updateState.phase === 'downloading' || updateState.phase === 'installing'"
            @click="updates.checkNow()"
          >
            {{ u.checkNow }}
          </button>
        </div>
        <p class="note" :class="{ warning: checkFailed }" role="status" data-testid="updates-result">{{ checkResult }}</p>
        <template v-if="checkFailed">
          <p class="note">
            <a class="link-out" :href="RELEASES_URL" target="_blank" rel="noopener noreferrer" data-testid="updates-download-page">
              {{ u.downloadPage }} <span class="sr-only">{{ u.opensExternally }}</span>
            </a>
          </p>
        </template>
        <UpdateNotice v-if="updateState.info" />
      </template>
      <p v-else class="note" data-testid="updates-off">{{ u.checkOff }}</p>
    </section>

    <section class="card section" aria-labelledby="set-data">
      <h2 id="set-data" class="section-title">{{ s.data.title }}</h2>
      <p class="note">{{ s.data.privacy }}</p>
      <p v-if="updatesHere" class="note">{{ s.data.privacyUpdates }}</p>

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
        <button ref="importButton" type="button" class="btn" data-testid="import" :disabled="busy" @click="doImport">
          {{ s.data.import }}
        </button>
      </div>

      <div class="data-row">
        <button type="button" class="btn btn-danger" data-testid="clear-history" @click="confirmClear = true">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
            <path
              d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12M10 11v5M14 11v5"
              fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"
            />
          </svg>
          {{ s.data.clear }}
        </button>
      </div>
    </section>

    <ImportDialog :open="importText !== null" :text="importText ?? ''" @close="closeImport" />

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
.permission {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-3);
}
.permission p {
  flex: 1 1 14rem;
  margin: 0;
}

/* The ambient rows: slider and "Ascolta" stay on one line, the slider gives way first. */
/* Slider, level and "Ascolta" share a line on every phone at the usual text size; with large text
   in a narrow card they wrap (button under the slider, level under its track) instead of being
   drawn one over the other. */
.ambient-control {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: var(--sp-2);
  min-width: 0;
  max-width: 100%;
}
.ambient-control :deep(.volume) {
  flex: 1 1 9rem;
  flex-wrap: wrap;
  justify-content: flex-end;
  min-width: 0;
}
.ambient-control :deep(.range) {
  flex: 1 1 4rem;
  min-width: min(4rem, 100%);
}
.ambient-control > .btn {
  flex: none;
}
.lofi-select {
  width: auto;
  max-width: min(16rem, 100%);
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
  border: 2px solid var(--border-strong);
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
  background: var(--border-strong);
  transition: transform var(--dur) var(--ease), background var(--dur) var(--ease);
}
.pk-switch:checked {
  border-color: var(--accent-fill);
  background: var(--accent-fill);
}
.pk-switch:checked::after {
  transform: translateX(1.25rem);
  background: var(--on-accent-fill);
}
.pk-switch:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}
.pk-switch:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
/* Forced colours repaint backgrounds: without these, on and off would look the same. */
@media (forced-colors: active) {
  .pk-switch {
    forced-color-adjust: none;
    border-color: ButtonText;
    background: Canvas;
  }
  .pk-switch::after { background: ButtonText; }
  .pk-switch:checked {
    border-color: Highlight;
    background: Highlight;
  }
  .pk-switch:checked::after { background: HighlightText; }
  .pk-switch:disabled {
    opacity: 1;
    border-color: GrayText;
  }
  .pk-switch:disabled::after { background: GrayText; }
  .pk-switch:focus-visible {
    outline: 2px solid Highlight;
    outline-offset: 2px;
  }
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
  background: var(--accent-fill);
  color: var(--on-accent-fill);
  font-weight: 600;
}
.segment-input:focus-visible + .segment-face {
  box-shadow: var(--focus-ring);
}
/* Forced colours drop the accent background: the chosen segment takes the system selection
   colours instead, and the focus ring stays a separate outline around it. */
@media (forced-colors: active) {
  .segment-input:checked + .segment-face {
    forced-color-adjust: none;
    background: Highlight;
    color: HighlightText;
  }
  .segment-input:focus-visible + .segment-face {
    outline: 2px solid CanvasText;
    outline-offset: 2px;
  }
}

.link-out {
  display: inline-flex;
  align-items: center;
  min-height: var(--tap);
  color: var(--accent);
  font-weight: 600;
  text-underline-offset: 0.2em;
}
.link-out:focus-visible {
  outline: none;
  border-radius: var(--radius-sm);
  box-shadow: var(--focus-ring);
}
/* An empty live region stays in the page (so what it says later is read out) but takes no room. */
.note:empty {
  position: absolute;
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
