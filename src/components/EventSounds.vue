<!-- "Quale suono" in Impostazioni → Suoni (docs/custom-sounds-plan.md, §12): what plays at the start
     of a focus and at the end of a break. The choice is the preference `sound.eventSounds`; the
     switch of the row above ("Suono all'inizio del focus" / "Suono a fine sessione") still decides
     whether the event sounds at all. A choice that is no longer there (a deleted sound, a missing
     file) plays the event's own default, and the row says so. Opening this group loads no audio:
     it only reads the list of the user's sounds, as CustomSounds does. -->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId } from 'vue';
import { audio } from '@/audio';
import { EVENT_DEFAULT, parseEventSound, type SoundEvent } from '@/audio/event-sounds';
import { getSoundLibrary, onSoundsChanged, type CustomSound } from '@/audio/library';
import { BUNDLED_MEOW_IDS } from '@/audio/meow-ids';
import SettingRow from '@/components/SettingRow.vue';
import { commitPrefs } from '@/commit';
import { t } from '@/i18n';
import { app } from '@/stores/app';
import type { EventSound } from '@/types';

const s = t.settings.sound;
const e = s.events;
const uid = useId();
const titleId = `${uid}-title`;

const EVENTS: SoundEvent[] = ['start', 'breakEnd'];
const rowLabel: Record<SoundEvent, string> = { start: e.start, breakEnd: e.breakEnd };

const bundled = BUNDLED_MEOW_IDS.map((id, i) => ({ id, name: s.custom.bundledName(i + 1) }));

// --- the user's sounds (metadata only) ---------------------------------------------------------

const sounds = ref<CustomSound[]>([]);
/** 'ready' once the list was read; until then, or when it cannot be read, nothing is said about a missing sound. */
const library = ref<'loading' | 'ready' | 'failed'>('loading');

async function reload(): Promise<void> {
  try {
    sounds.value = await (await getSoundLibrary()).list();
    library.value = 'ready';
  } catch {
    // The rows already shown stay; a library the browser cannot keep reads as "failed".
    library.value = 'failed';
  }
}

let stop: (() => void) | null = null;
onMounted(() => {
  stop = onSoundsChanged(() => { void reload(); });
  void reload();
});
onBeforeUnmount(() => stop?.());

/** Sounds that can be chosen: their file is there, switched on in the random pick or not. */
const ownOptions = computed(() => sounds.value.filter((sound) => !sound.missing));

// --- what each event has chosen -----------------------------------------------------------------

const choiceOf = (event: SoundEvent): EventSound => {
  const stored = app.prefs.sound.eventSounds?.[event];
  return parseEventSound(stored, event) ? (stored as EventSound) : EVENT_DEFAULT[event];
};

type Lost = null | { kind: 'missing'; name: string } | { kind: 'gone' } | { kind: 'unknown' };

/** The own sound chosen for `event`, when it is not among the options. */
function lostOf(event: SoundEvent): Lost {
  const parsed = parseEventSound(choiceOf(event), event);
  if (parsed?.kind !== 'own') return null;
  if (ownOptions.value.some((sound) => sound.id === parsed.id)) return null;
  if (library.value !== 'ready') return { kind: 'unknown' };
  const listed = sounds.value.find((sound) => sound.id === parsed.id);
  return listed ? { kind: 'missing', name: listed.name } : { kind: 'gone' };
}

function lostText(lost: NonNullable<Lost>): string {
  return lost.kind === 'missing' ? e.ownMissing(lost.name) : lost.kind === 'gone' ? e.ownGone : e.ownUnknown;
}

/** The row's hint: the master switch or its own is off, or the chosen sound is gone (the library was read). */
function hintOf(event: SoundEvent): string | undefined {
  if (!app.prefs.sound.enabled) return e.off(s.enabled);
  if (!app.prefs.sound[event === 'start' ? 'bell' : 'meow']) return e.off(event === 'start' ? s.bell : s.meow);
  const lost = lostOf(event);
  if (lost && lost.kind !== 'unknown') return event === 'start' ? e.fallbackStart : e.fallbackBreakEnd;
  return undefined;
}

// --- choosing and trying -----------------------------------------------------------------------

async function choose(event: SoundEvent, ev: Event): Promise<void> {
  const select = ev.target as HTMLSelectElement;
  const value = select.value;
  if (!parseEventSound(value, event)) return;
  const sound = app.prefs.sound;
  const ok = await commitPrefs({
    sound: {
      ...sound,
      ambient: { ...sound.ambient },
      meowSet: { ...sound.meowSet, bundledOff: [...sound.meowSet.bundledOff] },
      eventSounds: { ...sound.eventSounds, [event]: value as EventSound },
    },
  });
  if (!ok) {
    // The store put the old value back; the select still shows the new one.
    await nextTick();
    select.value = choiceOf(event);
  }
}

/** Plays what the event will play (the chime included, the default if the sound is gone). */
async function tryEvent(event: SoundEvent): Promise<void> {
  await audio.unlock();
  audio.play(event === 'start' ? 'bell' : 'breakEnd', true);
}
</script>

<template>
  <div class="events" role="group" :aria-labelledby="titleId" data-testid="event-sounds">
    <h3 :id="titleId" class="events-title">{{ e.title }}</h3>
    <p class="events-note">{{ e.note }}</p>

    <SettingRow
      v-for="event in EVENTS"
      :key="event"
      v-slot="{ labelId, hintId }"
      :label="rowLabel[event]"
      :hint="hintOf(event)"
    >
      <select
        class="select events-select"
        :data-testid="`event-${event}`"
        :aria-labelledby="labelId"
        :aria-describedby="hintId"
        :value="choiceOf(event)"
        @change="choose(event, $event)"
      >
        <template v-if="event === 'start'">
          <option value="bell">{{ e.asAlways(e.bell) }}</option>
          <option value="meow">{{ e.meow }}</option>
        </template>
        <template v-else>
          <option value="meow">{{ e.asAlways(e.meow) }}</option>
          <option value="bell">{{ e.bell }}</option>
          <option value="none">{{ e.none }}</option>
        </template>
        <optgroup :label="e.bundledGroup">
          <option v-for="meow in bundled" :key="meow.id" :value="`bundled:${meow.id}`">{{ meow.name }}</option>
        </optgroup>
        <optgroup v-if="ownOptions.length" :label="e.ownGroup">
          <option v-for="sound in ownOptions" :key="sound.id" :value="`own:${sound.id}`">{{ sound.name }}</option>
        </optgroup>
        <option v-if="lostOf(event)" :value="choiceOf(event)">{{ lostText(lostOf(event)!) }}</option>
      </select>
      <button
        type="button"
        class="btn btn-ghost"
        :data-testid="`try-event-${event}`"
        :aria-label="s.tryLabel(rowLabel[event])"
        @click="tryEvent(event)"
      >
        {{ s.try }}
      </button>
    </SettingRow>
  </div>
</template>

<style scoped>
.events {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
}
.events-title {
  margin: var(--sp-2) 0 0;
  font-size: var(--fs-md);
  color: var(--text);
}
.events-note {
  margin: 0;
  font-size: var(--fs-sm);
  color: var(--text-muted);
}
.events-select {
  width: auto;
  max-width: min(16rem, 100%);
}
</style>
