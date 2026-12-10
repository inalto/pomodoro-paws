<!-- Main navigation. Phones: a bottom tab bar (icons only below 30em, where six labels cannot fit;
     the links keep their accessible names). Wide screens: a side rail with the product name.
     The `end` slot holds small extras such as the keyboard-shortcuts button. -->
<script setup lang="ts">
import logoLight from '@/assets/logo-mark.svg';
import logoDark from '@/assets/logo-mark-dark.svg';
import { APP_NAME } from '@/config';
import { t } from '@/i18n';

type IconId = 'timer' | 'history' | 'stats' | 'customize' | 'settings' | 'about';

const items: { name: IconId; label: string }[] = [
  { name: 'timer', label: t.common.nav.timer },
  { name: 'history', label: t.common.nav.history },
  { name: 'stats', label: t.common.nav.stats },
  { name: 'customize', label: t.common.nav.customize },
  { name: 'settings', label: t.common.nav.settings },
  { name: 'about', label: t.common.nav.about },
];
</script>

<template>
  <nav class="nav" :aria-label="t.common.nav.label">
    <p class="brand" aria-hidden="true">
      <img class="brand-mark brand-light" :src="logoLight" alt="" width="28" height="28" />
      <img class="brand-mark brand-dark" :src="logoDark" alt="" width="28" height="28" />
      <span>{{ APP_NAME }}</span>
    </p>

    <ul class="links" role="list">
      <li v-for="item in items" :key="item.name" class="item">
        <RouterLink class="link" :to="{ name: item.name }" :title="item.label" :data-test="`nav-${item.name}`">
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <template v-if="item.name === 'timer'">
              <circle cx="12" cy="13.5" r="7.5" />
              <path d="M12 9.5v4l2.6 1.8M9.5 3h5M12 3v3" />
            </template>
            <template v-else-if="item.name === 'history'">
              <rect x="3.5" y="3.5" width="4.5" height="4.5" rx="1.2" />
              <rect x="9.75" y="3.5" width="4.5" height="4.5" rx="1.2" />
              <rect x="16" y="3.5" width="4.5" height="4.5" rx="1.2" />
              <rect x="3.5" y="9.75" width="4.5" height="4.5" rx="1.2" />
              <rect class="fill" x="9.75" y="9.75" width="4.5" height="4.5" rx="1.2" />
              <rect x="16" y="9.75" width="4.5" height="4.5" rx="1.2" />
              <rect class="fill" x="3.5" y="16" width="4.5" height="4.5" rx="1.2" />
              <rect x="9.75" y="16" width="4.5" height="4.5" rx="1.2" />
            </template>
            <template v-else-if="item.name === 'stats'">
              <path d="M3.5 20.5h17" />
              <rect x="5" y="12" width="3.6" height="6" rx="1.2" />
              <rect x="10.2" y="5" width="3.6" height="13" rx="1.2" />
              <rect x="15.4" y="9" width="3.6" height="9" rx="1.2" />
            </template>
            <template v-else-if="item.name === 'customize'">
              <ellipse cx="12" cy="15.6" rx="4.6" ry="3.9" />
              <ellipse cx="5.6" cy="11.4" rx="1.7" ry="2.2" />
              <ellipse cx="9.6" cy="6.6" rx="1.7" ry="2.3" />
              <ellipse cx="14.4" cy="6.6" rx="1.7" ry="2.3" />
              <ellipse cx="18.4" cy="11.4" rx="1.7" ry="2.2" />
            </template>
            <template v-else-if="item.name === 'settings'">
              <path d="M3.5 7h9.2M17.8 7h2.7M3.5 17h2.7M11.3 17h9.2" />
              <circle cx="15.2" cy="7" r="2.5" />
              <circle cx="8.8" cy="17" r="2.5" />
            </template>
            <template v-else>
              <circle cx="12" cy="12" r="8.5" />
              <path d="M12 11v5.5" />
              <circle class="fill" cx="12" cy="7.6" r="0.6" />
            </template>
          </svg>
          <span class="text">{{ item.label }}</span>
        </RouterLink>
      </li>
    </ul>

    <div v-if="$slots.end" class="end">
      <slot name="end" />
    </div>
  </nav>
</template>

<style scoped>
.nav {
  display: flex;
  align-items: stretch;
  min-height: var(--nav-h);
  padding: 0 max(var(--sp-1), env(safe-area-inset-right)) env(safe-area-inset-bottom)
    max(var(--sp-1), env(safe-area-inset-left));
  border-top: 1px solid var(--border);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
}

.brand { display: none; }

.links {
  display: flex;
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}
.item {
  display: flex;
  flex: 1 1 0;
  min-width: 0;
}

.link {
  position: relative;
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.15rem;
  min-width: var(--tap);
  min-height: var(--tap);
  padding: var(--sp-2) var(--sp-1);
  border-radius: var(--radius-md);
  color: var(--text-muted);
  font-size: var(--fs-xs);
  font-weight: 700;
  line-height: 1.15;
  text-align: center;
  text-decoration: none;
  transition: color var(--dur-fast) var(--ease), background-color var(--dur-fast) var(--ease);
}
.link:hover { color: var(--text); }
.link[aria-current='page'] { color: var(--accent); }
/* The current page is marked by a pill behind the icon as well as by colour. */
.link::before {
  content: '';
  position: absolute;
  top: 50%;
  left: 50%;
  width: 3.25rem;
  max-width: 100%;
  height: 2.25rem;
  border-radius: var(--radius-pill);
  background: var(--accent-soft);
  opacity: 0;
  transform: translate(-50%, -50%) scale(0.85);
  transition: opacity var(--dur) var(--ease), transform var(--dur) var(--ease);
}
.link[aria-current='page']::before {
  opacity: 1;
  transform: translate(-50%, -50%);
}
.link:focus-visible {
  outline: 2px solid transparent;
  box-shadow: inset 0 0 0 3px var(--accent);
}
/* Windows contrast themes drop the pill's tint and give every link the same colour: the page you
   are on would look like the others. There the pill is drawn as an outline in the selection colour. */
@media (forced-colors: active) {
  .link[aria-current='page']::before { border: 2px solid Highlight; }
}

.icon {
  position: relative;
  width: 1.5rem;
  height: 1.5rem;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.icon .fill { fill: currentColor; }

/* Below 30em there is no room for six labels: they stay available to assistive technology. */
.text {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  clip-path: inset(50%);
  white-space: nowrap;
}

.end {
  display: none;
  align-items: center;
  justify-content: center;
  flex: none;
  padding-inline: var(--sp-1);
}
/* Extras such as keyboard help are for devices with a keyboard and a pointer. */
@media (hover: hover) and (pointer: fine) {
  .end { display: flex; }
  /* With a mouse the links may give a little width to the extra button in a very narrow window. */
  .link { min-width: 2.25rem; }
}

@media (min-width: 30em) {
  .link::before {
    top: var(--sp-1);
    height: 2rem;
    transform: translate(-50%, 0) scale(0.85);
  }
  .link[aria-current='page']::before { transform: translate(-50%, 0); }
  .link { justify-content: flex-start; padding-top: calc(var(--sp-1) + 0.25rem); }
  .text {
    position: relative;
    width: auto;
    height: auto;
    margin: 0;
    overflow: visible;
    clip: auto;
    clip-path: none;
    white-space: normal;
    overflow-wrap: anywhere;
  }
}

/* Side rail. */
@media (min-width: 56em) {
  .nav {
    flex-direction: column;
    gap: var(--sp-4);
    width: 14rem;
    height: 100%;
    padding: var(--sp-5) var(--sp-3) max(var(--sp-4), env(safe-area-inset-bottom))
      max(var(--sp-3), env(safe-area-inset-left));
    border-top: 0;
    border-right: 1px solid var(--border);
    box-shadow: none;
    overflow-y: auto;
  }

  .brand {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    margin: 0;
    padding: 0 var(--sp-2);
    color: var(--text);
    font-size: 1.0625rem;
    font-weight: 800;
    line-height: 1.2;
  }
  .brand-mark {
    width: 1.75rem;
    height: 1.75rem;
  }
  .brand-dark { display: none; }
  :global(:root[data-theme='dark']) .brand-light { display: none; }
  :global(:root[data-theme='dark']) .brand-dark { display: block; }

  .links {
    flex: 0 0 auto;
    flex-direction: column;
    gap: var(--sp-1);
  }
  .item { flex: none; }
  .link {
    flex-direction: row;
    justify-content: flex-start;
    gap: var(--sp-3);
    padding: var(--sp-2) var(--sp-3);
    font-size: var(--fs-md);
    text-align: start;
  }
  .link::before,
  .link[aria-current='page']::before {
    inset: 0;
    width: auto;
    max-width: none;
    height: auto;
    border-radius: var(--radius-md);
    transform: none;
  }
  .text { position: relative; }

  .end {
    justify-content: flex-start;
    margin-top: auto;
    padding: 0 var(--sp-2);
  }
}
</style>
