export async function openWorkspaceFileMenu(page) {
  const dialog = page.locator('#dialog[open]');
  if (await dialog.count()) await dialog.locator('[data-action="close"]').first().click();
  let menu = page.locator('.menubar [data-menu="file"]');
  if (!await menu.isVisible()) {
    await page.goto(new URL('/#workspace', page.url()).href);
    menu = page.locator('.menubar [data-menu="file"]');
  }
  await menu.click();
}
