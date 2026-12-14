<!-- "Pacchetto di suoni" (docs/custom-sounds-plan.md, §5): the user's own meows out to a
     `.pks.json` file and back in, apart from the history backup. The import treats the file as
     hostile (pack.ts) and reports "N aggiunti, M già presenti, K scartati". The list above
     reloads by itself: every add is announced by the library. An export may name its author and,
     with the box ticked, declare the recordings the user's own under CC BY 4.0 (docs/custom-sounds-plan.md,
     §12); an import tells what the pack says about itself. -->
<script setup lang="ts">
import { ref, useId } from 'vue';
import { getSoundLibrary } from '@/audio/library';
import {
  COMMUNITY_SOUNDS_URL, exportPack, importPack, isPackError, PACK_LICENSE, packFileName, parsePack, type PackError,
} from '@/audio/pack';
import { cleanName } from '@/audio/process';
import { pickPackFile, savePackFile } from '@/audio/sound-files';
import { t } from '@/i18n';
import { toast } from '@/toast';

defineProps<{
  /** How many of the user's sounds can go into a pack: none, and Esporta has nothing to do. */
  count: number;
}>();

const c = t.settings.sound.custom;
const uid = useId();
const titleId = `${uid}-title`;
const authorHintId = `${uid}-author-hint`;
const licenseHintId = `${uid}-license-hint`;
const busy = ref(false);
/** Nothing is kept between visits: each export says who it is from. */
const author = ref('');
const share = ref(false);
const authorInput = ref<HTMLInputElement | null>(null);
/** The last export was refused for want of a name; until it is typed, the field says so to a screen reader. */
const authorMissing = ref(false);

function packRefusal(file: string, error: PackError): string {
  switch (error.kind) {
    case 'tooLarge': return c.packTooLarge(file);
    case 'notPack': return c.packNotPack(file);
    case 'newer': return c.packNewer(file);
    case 'tooMany': return c.packTooMany(file);
    case 'empty': return c.packEmpty(file);
  }
}

async function exportSounds(): Promise<void> {
  if (busy.value) return;
  const name = cleanName(author.value);
  authorMissing.value = false;
  // CC BY asks for the author's name: without one there is nobody to credit.
  if (share.value && !name) {
    authorMissing.value = true;
    toast(c.packAuthorNeeded, 'error');
    authorInput.value?.focus();
    return;
  }
  busy.value = true;
  try {
    const { text, count } = await exportPack(await getSoundLibrary(), {
      author: name || undefined,
      license: share.value ? PACK_LICENSE : undefined,
    });
    if (count === 0) return;
    if (await savePackFile(packFileName(), text)) toast(c.packExported(count), 'success');
  } catch (error) {
    console.error('[pk] sound pack not exported', error);
    toast(c.packExportFailed, 'error');
  } finally {
    busy.value = false;
  }
}

async function importSounds(): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  try {
    const picked = await pickPackFile();
    if (!picked) return;
    if (picked.text === null) {
      toast(c.packTooLarge(picked.name), 'error');
      return;
    }
    const parsed = await parsePack(picked.text, c.fallbackName);
    if (isPackError(parsed)) {
      toast(packRefusal(picked.name, parsed), 'error');
      return;
    }
    const report = await importPack(await getSoundLibrary(), parsed);
    const credits = c.packCredits(parsed.author, parsed.license);
    toast(credits ? `${c.packReport(report)} ${credits}` : c.packReport(report), report.added > 0 ? 'success' : 'info');
  } catch (error) {
    console.error('[pk] sound pack not imported', error);
    toast(c.packImportFailed, 'error');
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="pack" role="group" :aria-labelledby="titleId" data-testid="sound-pack">
    <h4 :id="titleId" class="pack-title">{{ c.packTitle }}</h4>
    <p class="pack-note">{{ c.packNote }}</p>
    <template v-if="count > 0">
      <label class="field">
        <span class="label">{{ c.packAuthor }}</span>
        <input
          ref="authorInput"
          v-model="author"
          class="input"
          type="text"
          maxlength="40"
          autocomplete="off"
          data-testid="sound-pack-author"
          :aria-describedby="authorHintId"
          :aria-invalid="authorMissing || undefined"
          @input="authorMissing = false"
        />
      </label>
      <p :id="authorHintId" class="pack-note">{{ c.packAuthorHint }}</p>
      <label class="pack-check">
        <input v-model="share" type="checkbox" data-testid="sound-pack-license" :aria-describedby="licenseHintId" />
        <span>{{ c.packLicense }}</span>
      </label>
      <p :id="licenseHintId" class="pack-note">{{ c.packLicenseHint }}</p>
    </template>
    <div class="pack-actions">
      <button
        type="button"
        class="btn"
        data-testid="sound-pack-export"
        :aria-disabled="busy || count === 0 ? 'true' : undefined"
        @click="count > 0 && exportSounds()"
      >
        {{ c.packExport }}
      </button>
      <button
        type="button"
        class="btn"
        data-testid="sound-pack-import"
        :aria-disabled="busy ? 'true' : undefined"
        @click="importSounds"
      >
        {{ c.packImport }}
      </button>
    </div>
    <p class="pack-note">
      {{ c.packCommunity }}
      <a class="pack-link" :href="COMMUNITY_SOUNDS_URL" target="_blank" rel="noopener noreferrer" data-testid="community-sounds-link">
        {{ c.packCommunityLink }} <span class="sr-only">{{ c.opensExternally }}</span>
      </a>
    </p>
  </div>
</template>

<style scoped>
.pack {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
  border-top: 1px solid var(--border);
  padding-top: var(--sp-3);
}
.pack-title {
  margin: 0;
  font-size: var(--fs-md);
  color: var(--text);
}
.pack-note {
  margin: 0;
  font-size: var(--fs-sm);
  color: var(--text-muted);
}
.pack-check {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  min-height: var(--tap);
  color: var(--text);
  cursor: pointer;
}
.pack-check input {
  flex: none;
  width: 1.25rem;
  height: 1.25rem;
  accent-color: var(--accent);
}
.pack-check input:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}
.pack-link {
  color: var(--accent);
  font-weight: 600;
  text-underline-offset: 0.2em;
}
.pack-link:focus-visible {
  outline: none;
  border-radius: var(--radius-sm);
  box-shadow: var(--focus-ring);
}
.pack-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-2);
}
.pack-actions .btn[aria-disabled='true'] {
  opacity: 0.6;
  cursor: not-allowed;
}
</style>
