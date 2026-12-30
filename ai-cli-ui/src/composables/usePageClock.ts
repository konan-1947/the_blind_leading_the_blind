import { onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue';

/** The editor that shows this page says it went to the background (another tab in front of it) */
let editorHidden = false;

/**
 * The user can see this page. The editor keeps a chat alive behind other tabs, where the document still counts as
 * visible, so it says so itself (claudeFrame.js `setVisible`). What only draws (clocks, spinners) stops meanwhile.
 */
export const pageVisible = ref(true);

function update() {
  pageVisible.value = !editorHidden && !document.hidden;
  document.documentElement.classList.toggle('page-hidden', !pageVisible.value);
}

window.addEventListener('message', (event: MessageEvent) => {
  if (event.source !== window.parent || event.data?.type !== 'page-visibility') return;
  editorHidden = event.data.visible === false;
  update();
});
document.addEventListener('visibilitychange', update);

/** Calls `tick` every `ms` while the component is mounted, `active` and the page visible; at once when it comes back */
export function useTicker(tick: () => void, ms: number, active: () => boolean = () => true): void {
  let timer: ReturnType<typeof setInterval> | undefined;
  const stop = () => {
    clearInterval(timer);
    timer = undefined;
  };
  onMounted(() => {
    watch(
      () => pageVisible.value && active(),
      (run) => {
        stop();
        if (!run) return;
        tick();
        timer = setInterval(tick, ms);
      },
      { immediate: true }
    );
  });
  onBeforeUnmount(stop);
}

/** The time, updated every `ms` under the same conditions as useTicker */
export function useNow(ms: number, active?: () => boolean): Ref<number> {
  const now = ref(Date.now());
  useTicker(() => { now.value = Date.now(); }, ms, active);
  return now;
}

/** The time for "5m ago" labels: one clock for all of them */
export const coarseNow = ref(Date.now());
let coarseTimer: ReturnType<typeof setInterval> | undefined;
watch(
  pageVisible,
  (visible) => {
    clearInterval(coarseTimer);
    if (!visible) return;
    const tick = () => { coarseNow.value = Date.now(); };
    tick();
    coarseTimer = setInterval(tick, 30_000);
  },
  { immediate: true }
);
