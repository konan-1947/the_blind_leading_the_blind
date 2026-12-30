<script lang="ts">
/**
 * A tooltip on the element in its slot. The slot is rendered as it is, with only a few listeners added: the bubble and
 * its positioning (reka-ui) are mounted by TooltipHost while a tooltip is open. A chat has hundreds of these, and a
 * reka-ui stack for each took about half of the chat's memory.
 */
import { cloneVNode, Comment, defineComponent, Fragment, onBeforeUnmount, type PropType, type VNode } from 'vue';
import { openTooltip, type OpenTooltip, type TooltipProps } from './openTooltip';

/** A tooltip that closed less than this ago opens again at once */
const SKIP_DELAY = 300;
let lastId = 0;

function firstElement(nodes: VNode[] | undefined): VNode | undefined {
  for (const node of nodes ?? []) {
    if (node.type === Comment) continue;
    if (node.type !== Fragment) return node;
    const inner = Array.isArray(node.children) ? firstElement(node.children as VNode[]) : undefined;
    if (inner) return inner;
  }
  return undefined;
}

export default defineComponent({
  name: 'Tooltip',
  inheritAttrs: false,
  props: {
    content: { type: String, default: '' },
    side: { type: String as PropType<TooltipProps['side']>, default: 'top' },
    sideOffset: { type: Number, default: 7 },
    align: { type: String as PropType<TooltipProps['align']>, default: 'center' },
    delayDuration: { type: Number, default: 400 },
  },
  setup(props, { slots, attrs }) {
    let mine: OpenTooltip | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let hovered = false;
    let pointerDown = false;
    let closedAt = -SKIP_DELAY;

    const onScroll = (event: Event) => {
      if (mine && (event.target as Node | null)?.contains?.(mine.anchor)) close();
    };

    function open(anchor: HTMLElement) {
      clearTimeout(timer);
      if (mine || !anchor.isConnected) return;
      openTooltip.value?.close();
      mine = { id: ++lastId, anchor, props, content: () => (slots.content ? slots.content() : props.content), close };
      openTooltip.value = mine;
      window.addEventListener('scroll', onScroll, true);
    }

    function close() {
      clearTimeout(timer);
      if (!mine) return;
      if (openTooltip.value === mine) openTooltip.value = undefined;
      mine = undefined;
      closedAt = performance.now();
      window.removeEventListener('scroll', onScroll, true);
    }

    // After the focus event that the press causes
    const onPointerUp = () => setTimeout(() => (pointerDown = false), 1);

    const listeners = {
      onPointermove(event: PointerEvent) {
        if (event.pointerType === 'touch' || hovered) return;
        hovered = true;
        const anchor = event.currentTarget as HTMLElement;
        if (performance.now() - closedAt < SKIP_DELAY) return open(anchor);
        clearTimeout(timer);
        timer = setTimeout(() => open(anchor), props.delayDuration);
      },
      onPointerleave() {
        hovered = false;
        close();
      },
      onPointerdown() {
        close();
        pointerDown = true;
        document.addEventListener('pointerup', onPointerUp, { once: true });
      },
      onFocus(event: FocusEvent) {
        if (!pointerDown) open(event.currentTarget as HTMLElement);
      },
      onBlur: close,
      onClick: close,
    };

    onBeforeUnmount(() => {
      close();
      document.removeEventListener('pointerup', onPointerUp);
    });

    return () => {
      const trigger = firstElement(slots.default?.());
      return trigger && cloneVNode(trigger, { ...attrs, ...listeners }, true);
    };
  },
});
</script>
