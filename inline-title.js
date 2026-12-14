// Đổi tên tại chỗ; chặn thao tác mở thẻ khi sửa tên.
export function bindInlineTitles(root, resolve, persist, notify) {
  root?.querySelectorAll('[data-inline-title]').forEach(node => {
    if (node.dataset.titleBound) return;
    node.dataset.titleBound = '1';
    let before = '', saving = false;
    node.addEventListener('click', event => event.stopPropagation());
    node.addEventListener('focus', () => { before = node.textContent; });
    node.addEventListener('paste', event => { event.preventDefault(); document.execCommand('insertText', false, event.clipboardData.getData('text/plain').replace(/\s+/g, ' ')); });
    node.addEventListener('keydown', event => {
      event.stopPropagation();
      if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); node.blur(); }
      if (event.key === 'Escape') { event.preventDefault(); node.textContent = before; node.blur(); }
    });
    node.addEventListener('blur', async () => {
      const title = node.textContent.trim().slice(0, 180), item = resolve(node.dataset.inlineTitle);
      if (!item || !title || saving) { node.textContent = item?.title || before; return; }
      node.textContent = title;
      if (title === item.title) return;
      const previous = item.title;
      item.title = title; item.updated = Date.now(); item.revision = (Number(item.revision) || 0) + 1;
      saving = true; node.contentEditable = 'false';
      try { await persist(); node.title = title; }
      catch (error) { item.title = previous; node.textContent = previous; notify?.(error.message || 'Chưa lưu được tên.'); }
      finally { saving = false; node.contentEditable = 'true'; }
    });
  });
}
