import { describe, expect, it } from 'vitest';
import doc from '../../../docs/character-format.md?raw';
import { PKC_ANIMS, PKC_STATES } from '../engine';
import { DERIVED_SUFFIXES } from '../palette';
import { validateCharacter } from '../validate';

/** The first fenced block of a language after the "Esempio completo" heading. */
function exampleBlock(language: string): string {
  const section = doc.slice(doc.indexOf('## Esempio completo'));
  const fence = '```';
  const start = section.indexOf(`${fence}${language}\n`);
  expect(start, `no ${language} block in the worked example`).toBeGreaterThan(-1);
  const from = start + fence.length + language.length + 1;
  return section.slice(from, section.indexOf(fence, from));
}

describe('docs/character-format.md', () => {
  it('has a worked example that is a valid PKC v1 character', () => {
    const svg = exampleBlock('xml');
    const manifest: unknown = JSON.parse(exampleBlock('json'));
    expect(validateCharacter(svg, manifest)).toEqual([]);
  });

  it('shows every pillar of the format in the worked example', () => {
    const svg = exampleBlock('xml');
    for (const attribute of [
      'data-pk="1"',
      'data-pk-fill=',
      'data-pk-stroke=',
      'data-pk-eye=',
      'data-pk-eye-range=',
      'data-pk-pupil=',
      'data-pk-blink=',
      'data-pk-state=',
      'data-pk-variant-group=',
      'data-pk-variant=',
      'data-pk-anim=',
      'data-pk-origin=',
      'data-pk-speed=',
      'data-pk-phase=',
    ]) {
      expect(svg, attribute).toContain(attribute);
    }
  });

  it('documents every state, animation and derived shade the engine knows', () => {
    for (const state of PKC_STATES) expect(doc).toContain(`\`${state}\``);
    for (const anim of PKC_ANIMS) expect(doc).toContain(`\`${anim}\``);
    for (const suffix of DERIVED_SUFFIXES) expect(doc).toContain(`\`<slot>-${suffix}\``);
  });
});
