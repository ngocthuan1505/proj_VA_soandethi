import { randomUUID } from './uuid.js';

// Keep POST alive while cancellation is acknowledged: the worker may still be writing.
export async function runExportRequest(payload, { send, headers, host, fetcher = fetch, interval = 1000 }) {
  const id = randomUUID();
  let cancelled = false, stopped = false, timer;
  const label = host?.querySelector('[role="status"]');
  const button = host?.querySelector('[data-cancel-export]');
  const cancel = () => { cancelled = true; if (button) button.disabled = true; if (label) label.textContent = 'Đang dừng sau bước xử lý hiện tại…'; };
  button?.addEventListener('click', cancel);
  const poll = async () => {
    try {
      const response = await fetcher(`/api/export-jobs/${id}`, { method: cancelled ? 'DELETE' : 'GET', headers, cache: 'no-store' });
      if (response.ok) {
        const job = await response.json();
        if (!stopped && label) label.textContent = cancelled ? 'Đang dừng sau bước xử lý hiện tại…' : `${job.phase} · ${Math.floor(job.elapsedSeconds || 0)} giây`;
        if (button && ['complete', 'blocked', 'failed', 'cancelled'].includes(job.state)) button.disabled = true;
      }
    } catch { /* POST remains the authoritative result; polling is best effort. */ }
    finally { if (!stopped) timer = setTimeout(poll, interval); }
  };
  timer = setTimeout(poll, 0);
  try {
    const result = await send(payload, { 'X-Export-Request-ID': id });
    if (cancelled) throw Object.assign(Error('Đã dừng nhận tệp xuất.'), { code: 'export_cancelled' });
    return result;
  } finally {
    stopped = true; clearTimeout(timer); button?.removeEventListener('click', cancel);
  }
}
