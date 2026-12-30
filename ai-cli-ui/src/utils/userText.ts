import type { Message } from '../models/Message';

/** Sent with the instruction to split the work into sub sessions */
export function isSplitMessage(message: Message): boolean {
  const content = message.message.content;
  return Array.isArray(content) && content.some(wrapper => wrapper.content.type === 'split_sub_sessions');
}

/** Plain text of a user message: text blocks joined, images and other blocks dropped */
export function userMessageText(message: Message): string {
  const content = message.message.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .flatMap(wrapper => {
        const block = wrapper.content;
        return block.type === 'text' ? [block.text] : [];
      })
      .join(' ');
  }
  return '';
}
