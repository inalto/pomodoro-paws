<!-- Draws its content when its turn comes (see lib/paced.ts). Until then it draws nothing: the
     parent gives the box its size, so nothing moves when the picture arrives. -->
<script setup lang="ts">
import { usePaced } from '@/lib/paced';

const props = defineProps<{
  /** Draw at once, without waiting for a turn. Read when the component is created. */
  first?: boolean;
}>();

const ready = usePaced(props.first);
</script>

<template>
  <slot v-if="ready" />
</template>
