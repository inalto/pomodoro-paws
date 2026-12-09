import { describe, expect, it } from 'vitest';
import { listCharacters } from '@/characters/registry';
import { companionOf, emptyStateFor, emptyTodayFor } from '@/companion';
import { t } from '@/i18n';

describe('companion copy', () => {
  it('keeps the sentence for the cat exactly as the brief wrote it', () => {
    expect(emptyStateFor('cat')).toBe('Il gatto è pronto. Premi Start quando lo sei anche tu.');
    // The fixed sentence and the one built from the manifest name are the same sentence.
    const cat = companionOf('cat');
    expect(cat).toEqual({ id: 'cat', subject: 'Il gatto', feminine: false });
    expect(t.timer.emptyStateFor('Il gatto', false)).toBe(t.timer.emptyState);
    expect(t.history.emptyTodayFor('Il gatto')).toBe(t.history.emptyToday);
  });

  it('changes only the subject for the other companions, from the name in their manifest', () => {
    expect(emptyStateFor('tomato')).toBe('Il pomodoro è pronto. Premi Start quando lo sei anche tu.');
    expect(emptyStateFor('fox')).toBe('La volpe è pronta. Premi Start quando lo sei anche tu.');
    expect(emptyStateFor('bear')).toBe('L’orso è pronto. Premi Start quando lo sei anche tu.');
    expect(emptyStateFor('sunflower')).toBe('Il girasole è pronto. Premi Start quando lo sei anche tu.');
    expect(emptyTodayFor('tomato')).toBe('Ancora nessun pomodoro oggi. Il pomodoro ti aspetta al timer.');
    expect(emptyTodayFor('fox')).toBe('Ancora nessun pomodoro oggi. La volpe ti aspetta al timer.');
    expect(emptyTodayFor('cat')).toBe('Ancora nessun pomodoro oggi. Il gatto ti aspetta al timer.');
  });

  it('knows the article of every character in the app', () => {
    const characters = listCharacters();
    expect(characters.length).toBeGreaterThanOrEqual(10);
    for (const manifest of characters) {
      const companion = companionOf(manifest.id);
      expect(companion, manifest.id).not.toBeNull();
      expect(companion?.subject).toMatch(/^(Il |La |Lo |L’)\p{Ll}/u);
      expect(companion?.subject.endsWith(manifest.name.toLocaleLowerCase('it'))).toBe(true);
      expect(emptyStateFor(manifest.id)).toMatch(/ è pront[oa]\. Premi Start quando lo sei anche tu\.$/);
    }
  });

  it('a stored character that no longer exists is shown, and named, as the cat', () => {
    expect(emptyStateFor('unicorn')).toBe(t.timer.emptyState);
  });

  it('a character the copy has no article for is not named', () => {
    const known = t.common.companions.cat;
    try {
      delete t.common.companions.cat;
      expect(companionOf('cat')).toBeNull();
      expect(emptyStateFor('cat')).toBe('Tutto pronto. Premi Start quando lo sei anche tu.');
      expect(emptyTodayFor('cat')).toBe('Ancora nessun pomodoro oggi. Il tuo compagno ti aspetta al timer.');
    } finally {
      t.common.companions.cat = known;
    }
  });
});
