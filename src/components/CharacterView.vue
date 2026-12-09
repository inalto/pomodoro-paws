<!-- CONTRACT (props). TODO(Task 5): render the character SVG inline and drive it with CharacterEngine. -->
<script setup lang="ts">
import type { CharacterConfig, CharacterState } from '@/types';

withDefaults(defineProps<{
  /** Which character and how it is customized. */
  config: CharacterConfig;
  /** What the character is doing. */
  state?: CharacterState;
  /** Rendered width and height in CSS pixels. */
  size?: number;
  /** Eyes follow the pointer. */
  interactive?: boolean;
  /** Accessible name; decorative (aria-hidden) when omitted. */
  label?: string;
}>(), { state: 'idle', size: 200, interactive: true, label: undefined });
</script>

<template>
  <div />
</template>
