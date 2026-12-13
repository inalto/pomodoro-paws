<!-- "Miagolii inclusi (15)" (docs/custom-sounds-plan.md, Phase 2): the recorded meows that come
     with the app, folded in a <details>, each with Ascolta and a switch. The switches are the
     preference `sound.meowSet.bundledOff`; the last one on cannot be turned off (a meow must be
     able to play), and a note says so. -->
<script setup lang="ts">
import { computed, useId } from 'vue';
import { audio } from '@/audio';
import { BUNDLED_MEOW_IDS } from '@/audio/meow-ids';
import { commitPrefs } from '@/commit';
import { t } from '@/i18n';
import { app } from '@/stores/app';
import { toast } from '@/toast';

const c = t.settings.sound.custom;
const uid = useId();
const noteId = `${uid}-keep`;

const meows = BUNDLED_MEOW_IDS.map((id, i) => ({ id, name: c.bundledName(i + 1), nameId: `${uid}-${id}` }));
const off = computed(() => new Set(app.prefs.sound.meowSet.bundledOff));
const onCount = computed(() => meows.length - meows.filter((m) => off.value.has(m.id)).length);
/** Only one left on: that one stays. */
const lastOn = (id: string) => onCount.value <= 1 && !off.value.has(id);

function onToggle(id: string, event: Event): void {
  const input = event.target as HTMLInputElement;
  if (!input.checked && lastOn(id)) {
    // Refused: the note beside it says why.
    input.checked = true;
    return;
  }
  const next = new Set(off.value);
  if (input.checked) next.delete(id);
  else next.add(id);
  const sound = app.prefs.sound;
  void commitPrefs({
    sound: {
      ...sound,
      ambient: { ...sound.ambient },
      meowSet: { ...sound.meowSet, bundledOff: BUNDLED_MEOW_IDS.filter((m) => next.has(m)) },
    },
  });
}

async function listen(id: string, name: string): Promise<void> {
  await audio.unlock();
  if (!(await audio.previewBundledMeow(id))) toast(c.playFailed(name), 'error');
}
</script>

<template>
  <details class="bundled" data-testid="bundled-meows">
    <summary class="bundled-summary">{{ c.bundledTitle(meows.length) }}</summary>
    <p v-if="onCount <= 1" :id="noteId" class="bundled-note" data-testid="bundled-keep-one">{{ c.keepOne }}</p>
    <ul class="bundled-list" role="list" :aria-label="c.bundledListLabel">
      <li v-for="meow in meows" :key="meow.id" class="bundled-row" :data-testid="`bundled-${meow.id}`">
        <span :id="meow.nameId" class="bundled-name">{{ meow.name }}</span>
        <button
          type="button"
          class="btn btn-ghost"
          :aria-label="c.listenLabel(meow.name)"
          data-testid="bundled-listen"
          @click="listen(meow.id, meow.name)"
        >
          {{ c.listen }}
        </button>
        <input
          class="switch"
          type="checkbox"
          role="switch"
          data-testid="bundled-switch"
          :checked="!off.has(meow.id)"
          :aria-labelledby="meow.nameId"
          :aria-describedby="lastOn(meow.id) ? noteId : undefined"
          :aria-disabled="lastOn(meow.id) ? 'true' : undefined"
          @change="onToggle(meow.id, $event)"
        />
      </li>
    </ul>
  </details>
</template>

<style scoped>
.bundled {
  border-top: 1px solid var(--border);
  padding-top: var(--sp-2);
}
.bundled-summary {
  min-height: var(--tap);
  display: flex;
  align-items: center;
  font-weight: 600;
  color: var(--text);
  cursor: pointer;
}
.bundled-summary::before {
  content: '▸';
  content: '▸' / '';
  display: inline-block;
  width: 1.25em;
  color: var(--text-muted);
}
.bundled[open] > .bundled-summary::before {
  content: '▾';
  content: '▾' / '';
}
.bundled-summary::-webkit-details-marker {
  display: none;
}
.bundled-note {
  margin: 0 0 var(--sp-2);
  font-size: var(--fs-sm);
  color: var(--text-muted);
}
.bundled-list {
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
  list-style: none;
}
.bundled-row {
  display: flex;
  align-items: center;
  gap: var(--sp-3);
  min-height: var(--tap);
  border-top: 1px solid var(--border);
}
.bundled-row:first-child {
  border-top: none;
}
.bundled-row .switch[aria-disabled='true'] {
  opacity: 0.5;
  cursor: not-allowed;
}
.bundled-name {
  flex: 1 1 auto;
  min-width: 0;
  color: var(--text);
}
</style>
