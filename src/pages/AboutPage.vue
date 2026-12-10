<script setup lang="ts">
import { computed } from 'vue';
import { listBundledCharacters, listImportedCharacters } from '@/characters/registry';
import { APP_NAME, APP_VERSION, AUTHOR, REPO_URL } from '@/config';
import { t } from '@/i18n';
import { miniSupported } from '@/mini';
import { updatesSupported } from '@/updates';
import logoLight from '@/assets/logo-mark.svg';
import logoDark from '@/assets/logo-mark-dark.svg';

const a = t.about;
const bundled = listBundledCharacters();
/** Characters the user added: credited apart (they are not ours), and kept current while the page is open. */
const imported = computed(() => listImportedCharacters());
/** The same shortcuts the shell answers to: M only where a mini window exists. */
const mini = miniSupported();
const shortcuts = a.shortcuts.filter((shortcut) => !('mini' in shortcut) || mini);
/** The desktop app checks for updates: its privacy note says so. */
const privacy = updatesSupported() ? a.privacyDesktop : a.privacy;
</script>

<template>
  <main class="page about">
    <header class="head">
      <!-- Decorative: the product name is the heading. Light and dark marks swap on the theme attribute. -->
      <img class="logo logo-light" :src="logoLight" alt="" width="96" height="96" />
      <img class="logo logo-dark" :src="logoDark" alt="" width="96" height="96" />
      <h1 class="page-title">{{ APP_NAME }}</h1>
      <p class="muted version">{{ a.version(APP_VERSION) }}</p>
    </header>

    <section class="card section" :aria-label="a.title">
      <p v-for="line in a.what" :key="line">{{ line }}</p>
    </section>

    <section class="card section" aria-labelledby="about-principles">
      <h2 id="about-principles" class="section-title">{{ a.principlesTitle }}</h2>
      <ul class="list">
        <li v-for="line in a.principles" :key="line">{{ line }}</li>
      </ul>
    </section>

    <section class="card section" aria-labelledby="about-shortcuts">
      <h2 id="about-shortcuts" class="section-title">{{ a.shortcutsTitle }}</h2>
      <table class="shortcuts">
        <thead class="vh">
          <tr>
            <th scope="col">{{ a.shortcutKey }}</th>
            <th scope="col">{{ a.shortcutAction }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="shortcut in shortcuts" :key="shortcut.key">
            <th scope="row"><kbd>{{ shortcut.key }}</kbd></th>
            <td>{{ shortcut.action }}</td>
          </tr>
        </tbody>
      </table>
    </section>

    <section class="card section" aria-labelledby="about-privacy">
      <h2 id="about-privacy" class="section-title">{{ a.privacyTitle }}</h2>
      <ul class="list">
        <li v-for="line in privacy" :key="line">{{ line }}</li>
      </ul>
    </section>

    <section class="card section" aria-labelledby="about-credits">
      <h2 id="about-credits" class="section-title">{{ a.creditsTitle }}</h2>
      <p>{{ a.credits }}</p>
      <p>{{ a.author(AUTHOR) }}</p>
      <h3 class="sub-title">{{ a.charactersTitle }}</h3>
      <ul class="list" data-testid="character-credits">
        <li v-for="character in bundled" :key="character.id">
          {{ a.characterCredit(character.name, character.author, character.license) }}
        </li>
      </ul>
      <template v-if="imported.length > 0">
        <h3 class="sub-title">{{ a.importedCharactersTitle }}</h3>
        <p>{{ a.importedCharactersIntro }}</p>
        <ul class="list" data-testid="imported-character-credits">
          <li v-for="character in imported" :key="character.id">
            {{ a.characterCredit(character.name, character.author, character.license) }}
          </li>
        </ul>
      </template>
    </section>

    <section class="card section" aria-labelledby="about-licenses">
      <h2 id="about-licenses" class="section-title">{{ a.licensesTitle }}</h2>
      <p>{{ a.licensesIntro }}</p>
      <ul class="list" data-testid="libraries">
        <li v-for="library in a.libraries" :key="library.name">
          <strong>{{ library.name }}</strong> — {{ library.license }}
        </li>
      </ul>
    </section>

    <section class="card section" aria-labelledby="about-source">
      <h2 id="about-source" class="section-title">{{ a.sourceTitle }}</h2>
      <p>{{ a.sourceIntro }}</p>
      <p>
        <a class="link" :href="REPO_URL" target="_blank" rel="noopener noreferrer" data-testid="repo-link">
          {{ a.sourceLink }}
          <span class="muted">{{ a.opensExternally }}</span>
        </a>
      </p>
    </section>
  </main>
</template>

<style scoped>
.logo {
  display: block;
  width: 96px;
  height: 96px;
  margin-bottom: var(--sp-3);
}
.logo-dark {
  display: none;
}
:global(:root[data-theme='dark']) .logo-light {
  display: none;
}
:global(:root[data-theme='dark']) .logo-dark {
  display: block;
}
.head {
  margin-bottom: var(--sp-4);
}
.head .page-title {
  margin-bottom: var(--sp-1);
}
.version {
  margin: 0;
  font-variant-numeric: tabular-nums;
}
.section {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
  margin-bottom: var(--sp-5);
}
.section > * {
  margin-block: 0;
}
.sub-title {
  font-size: var(--fs-md);
  color: var(--text);
}
.list {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
  padding-inline-start: var(--sp-5);
  /* Names and authors of added characters come from their files: a long word must not widen the card. */
  overflow-wrap: anywhere;
}
.shortcuts {
  border-collapse: collapse;
  width: 100%;
}
.shortcuts th,
.shortcuts td {
  padding: var(--sp-2) 0;
  text-align: start;
  vertical-align: baseline;
  font-weight: 400;
}
/* The key column is as wide as its widest key; the action takes the rest and may break anywhere
   rather than push the table out of the card (small phones with large text). */
.shortcuts tbody th {
  width: 1%;
  padding-inline-end: var(--sp-4);
  white-space: nowrap;
}
.shortcuts td {
  overflow-wrap: anywhere;
}
.shortcuts tbody tr + tr {
  border-top: 1px solid var(--border);
}
kbd {
  display: inline-block;
  min-width: 2rem;
  padding: var(--sp-1) var(--sp-2);
  border: 1px solid var(--border);
  border-bottom-width: 3px;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  color: var(--text);
  font: inherit;
  font-size: var(--fs-sm);
  font-weight: 600;
  text-align: center;
}
.vh {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.link {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2);
  min-height: var(--tap);
  color: var(--accent);
  font-weight: 600;
  text-underline-offset: 0.2em;
}
.link:focus-visible {
  outline: none;
  border-radius: var(--radius-sm);
  box-shadow: var(--focus-ring);
}
</style>
