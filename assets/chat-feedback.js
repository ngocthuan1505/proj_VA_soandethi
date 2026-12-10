// Trạng thái trình bày của ô chat, không thay đổi lịch sử hay yêu cầu AI.
const mounted = new WeakSet();
export function mountChatFeedback(assistant, opts = {}) {
  if (!assistant) return;
  const { busy = false } = opts || {};
  assistant.classList.toggle('is-processing', busy);
  assistant.querySelector('.assistant-body')?.setAttribute('aria-busy', String(busy));
  const sync = () => {
    const input = assistant.querySelector('#chat-input');
    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    const focused = Boolean(
      activeEl &&
      assistant.contains(activeEl) &&
      activeEl.closest?.('.chat-compose') &&
      !activeEl.closest?.('#workbench-quick-chips')
    );
    assistant.classList.toggle('is-composing', focused || !!input?.value?.trim());
  };
  if (!mounted.has(assistant)) {
    mounted.add(assistant);
    assistant.addEventListener('focusin', sync);
    assistant.addEventListener('focusout', () => queueMicrotask(sync));
    assistant.addEventListener('input', sync);
    assistant.addEventListener('pointerdown', event => {
      if (
        event.target?.closest?.('.compose-box') &&
        !event.target?.closest?.('#workbench-quick-chips')
      ) assistant.classList.add('is-composing');
    });
  }
  sync();
}
export const chatLoadingHTML = '<span class="chat-processing-spinner" aria-hidden="true"></span>';
