export async function openWorkspaceLibrary(page) {
  if (await page.locator('.library-page').isVisible()) return;
  const summary=page.locator('.library-nav summary');
  if (await summary.isVisible()) {
    await summary.click();
    await page.locator('.library-nav [data-action="library"]').click();
  } else {
    await page.goto(new URL('/#library',page.url()).href);
  }
  await page.locator('.library-page').waitFor();
}

export async function openLibraryExam(page,id) {
  const card=page.locator('.wb-library-card[data-exam-id='+JSON.stringify(id)+']');
  await card.locator('.library-card-menu summary').click();
  await card.locator('[data-action="open-exam"]').click();
}
