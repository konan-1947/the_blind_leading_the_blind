import { shallowRef, type VNodeChild } from 'vue';

export interface TooltipProps {
  content?: string;
  side?: 'top' | 'right' | 'bottom' | 'left';
  sideOffset?: number;
  align?: 'start' | 'center' | 'end';
  delayDuration?: number;
}

export interface OpenTooltip {
  /** A new one each time it opens, so that the fade-in plays again */
  id: number;
  anchor: HTMLElement;
  props: Readonly<TooltipProps>;
  content: () => VNodeChild;
  close: () => void;
}

/** The tooltip on screen, drawn by TooltipHost */
export const openTooltip = shallowRef<OpenTooltip>();
