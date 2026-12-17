export async function openWorkspaceNotebook(page) {
  const tab=page.locator('[data-notebook-tab]').first();
  if (!await tab.isVisible()) {
    await page.locator('[data-action="toggle-left"]:visible').first().click();
  }
  await tab.click();
}
