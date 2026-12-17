// Định dạng chung cho xác nhận xóa; giữ nguyên hành động và nội dung từng luồng.
export function formatDeleteConfirmation(dialog, title) {
  const destructive = /^(xóa|chuyển .+thùng rác|dọn .+thùng rác)/i.test(title.trim());
  dialog.classList.toggle('delete-confirm-dialog', destructive);
  if (!destructive) return;
  const actions = dialog.querySelector('.modal-foot,.matrix-delete-actions');
  if (!actions) return;
  actions.classList.add('delete-confirm-actions');
  const danger = actions.querySelector('button.danger,.matrix-delete-danger');
  if (danger) danger.classList.add('delete-confirm-danger');
  if (![...actions.querySelectorAll('button')].some(button => button.textContent.trim() === 'Hủy')) {
    const cancel = document.createElement('button');
    cancel.type = 'button'; cancel.textContent = 'Hủy';
    cancel.addEventListener('click', event => { event.stopPropagation(); dialog.close(); });
    actions.insertBefore(cancel, danger || actions.firstChild);
  }
  const cancel = [...actions.querySelectorAll('button')].find(button => button.textContent.trim() === 'Hủy');
  cancel?.setAttribute('autofocus', '');
}
