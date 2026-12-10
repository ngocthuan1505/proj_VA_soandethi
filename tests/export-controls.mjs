// Mở các nhóm tùy chọn bằng thao tác người dùng trước khi kiểm tra nút bên trong.
export async function revealExportControl(page, selector) {
  const control = page.locator(selector).first();
  await control.waitFor({state: 'attached'});
  const groups = await control.locator('xpath=ancestor::details').all();
  for (const group of groups) {
    if (await group.getAttribute('open') === null) await group.locator(':scope > summary').click();
  }
  return control;
}

export async function openExportWithPreflight(page) {
  const response = page.waitForResponse(r => r.url().includes('/api/exports/preflight') && r.request().method() === 'POST');
  await page.locator('header.top [data-menu="file"]').click();
  await page.locator('.document-menu [data-action="export"]').click();
  const report = await response;
  if (!report.ok()) throw Error(`Preflight HTTP ${report.status()}`);
  await page.locator('#export-preflight-panel[data-preflight-loaded="true"]').waitFor({state:'attached'});
  return report.json();
}
