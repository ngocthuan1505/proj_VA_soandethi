export async function toggleWorkspaceAssistant(page) {
  if (!await page.locator('.workspace').count()) {
    await page.goto(new URL('/#workspace', page.url()).href);
    await page.locator('.paper').waitFor();
  }
  const wasHidden=await page.locator('.workspace').evaluate(n=>n.classList.contains('chat-hidden'));
  const close=page.locator('.assistant-head [aria-label="Đóng trợ lý"]:visible').first();
  const mobile=page.locator('.ux-view-tabs [data-action="toggle-ai"]:visible').first();
  if(!wasHidden&&await close.count()) await close.click();
  else if(await mobile.count()) await mobile.click();
  else {
    await page.locator('.menubar [data-menu="view"]').click();
    await page.locator('.document-menu [data-action="toggle-ai"]').click();
  }
  await page.waitForFunction(hidden=>document.querySelector('.workspace').classList.contains('chat-hidden')!==hidden,wasHidden);
}
