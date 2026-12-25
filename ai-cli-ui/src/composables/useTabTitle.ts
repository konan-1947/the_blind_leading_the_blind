import { computed, ref, type ComputedRef } from 'vue';

const DEFAULT_TITLE = 'Claude Code';

/** The title the page reports for its tab: the conversation's, cut to 25 characters */
export function reportedTitle(summary: string | undefined): string {
  if (!summary) return DEFAULT_TITLE;
  return summary.length > 25 ? `${summary.slice(0, 24)}…` : summary;
}

// The host decides the title (the user's or an automatic name may replace the reported one)
// and sends every change. Listened to from the start, not per page: it is sent once.
const hostTitle = ref('');
window.addEventListener('message', (event: MessageEvent) => {
  const data = event.data;
  if (data?.type === 'tab_title' && typeof data.title === 'string') {
    hostTitle.value = data.title;
  }
});

/** The chat's title, uncut when it is the conversation's own */
export function useTabTitle(summary: () => string | undefined): ComputedRef<string> {
  return computed(() => {
    const own = summary();
    return own && (!hostTitle.value || hostTitle.value === reportedTitle(own)) ? own : hostTitle.value || DEFAULT_TITLE;
  });
}
