<!-- "Pacchetto di suoni" (docs/custom-sounds-plan.md, §5): the user's own meows out to a
     `.pks.json` file and back in, apart from the history backup. The import treats the file as
     hostile (pack.ts) and reports "N aggiunti, M già presenti, K scartati". The list above
     reloads by itself: every add is announced by the library. -->
<script setup lang="ts">
import { ref, useId } from 'vue';
import { getSoundLibrary } from '@/audio/library';
import { exportPack, importPack, isPackError, packFileName, parsePack, type PackError } from '@/audio/pack';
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
const busy = ref(false);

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
  busy.value = true;
  try {
    const { text, count } = await exportPack(await getSoundLibrary());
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
    toast(c.packReport(report), report.added > 0 ? 'success' : 'info');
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
