<template>
  <span class="k-spinner">
    <span v-if="frames" class="k-spinchar">{{ frames[tick % frames.length] }}</span>
    <span v-else class="codicon codicon-loading codicon-modifier-spin" />
    <Spans v-if="node.p.label" :value="node.p.label" />
  </span>
</template>

<script setup lang="ts">
/** spinner: omp's frame set (style), advanced every 100ms; still under reduced motion */
import { computed, ref } from 'vue';
import Spans from '../Spans.vue';
import type { TspNode } from '../doc';
import { SPINNER_FRAMES } from '../format';
import { useTicker } from '../../composables/usePageClock';

const props = defineProps<{ node: TspNode }>();
const frames = computed(() => SPINNER_FRAMES[props.node.p.style] || null);
const tick = ref(0);
const still = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
useTicker(() => { tick.value++; }, 100, () => !still);
</script>

<style scoped>
.k-spinner {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--app-spinner-foreground);
}
.k-spinner .codicon {
  font-size: 13px;
}
.k-spinchar {
  display: inline-block;
  min-width: 1em;
  text-align: center;
}
</style>
