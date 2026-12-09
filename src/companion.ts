// How the chosen character is named in a sentence ("Il gatto è pronto", "La volpe è pronta").
// The noun is the name in the character's own manifest; its article and gender are Italian
// grammar and live with the copy, in src/i18n/it/common.ts.
import { getCharacter } from '@/characters/registry';
import { t } from '@/i18n';

export interface Companion {
  /** Character id as shown on screen (the registry's fallback when the stored id is unknown). */
  id: string;
  /** Article and noun, ready to start a sentence: "Il gatto", "La volpe", "L’orso". */
  subject: string;
  feminine: boolean;
}

/** The companion with this id, or `null` for a character the copy has no article for. */
export function companionOf(characterId: string): Companion | null {
  const { manifest } = getCharacter(characterId);
  const grammar = t.common.companions[manifest.id];
  if (grammar === undefined) return null;
  return {
    id: manifest.id,
    subject: `${grammar.article}${manifest.name.toLocaleLowerCase('it')}`,
    feminine: grammar.feminine,
  };
}

/** The greeting under an idle timer on a day with no pomodoros yet. */
export function emptyStateFor(characterId: string): string {
  const companion = companionOf(characterId);
  if (companion === null) return t.timer.emptyStateOther;
  // For the cat the sentence is a fixed one: it never depends on what a manifest says.
  if (companion.id === 'cat') return t.timer.emptyState;
  return t.timer.emptyStateFor(companion.subject, companion.feminine);
}

/** The empty state of today in the history. */
export function emptyTodayFor(characterId: string): string {
  const companion = companionOf(characterId);
  if (companion === null) return t.history.emptyTodayOther;
  return companion.id === 'cat' ? t.history.emptyToday : t.history.emptyTodayFor(companion.subject);
}
