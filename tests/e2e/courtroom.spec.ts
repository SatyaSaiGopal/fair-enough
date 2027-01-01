import { test, expect } from '@playwright/test';

test.describe('Fair Enough — two-session courtroom flow & accessibility', () => {
  test('two independent browser contexts join, submit privately, and stay synced (reduced motion)', async ({
    browser,
  }) => {
    const ctxA = await browser.newContext({ reducedMotion: 'reduce' });
    const ctxB = await browser.newContext({ reducedMotion: 'reduce' });
    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();

    // Landing page renders cleanly with minimal controls (no intro blocking in reduced motion)
    await pageA.goto('/');
    await expect(pageA.getByRole('heading', { name: /Fair Enough/i })).toBeVisible();
    await expect(pageA.getByText('Two sides. One verdict.')).toBeVisible();

    // Participant A creates room
    await pageA.getByRole('button', { name: 'Create Room' }).click();
    const codeLocator = pageA.getByTestId('room-code-value');
    await expect(codeLocator).toBeVisible();
    const roomCode = (await codeLocator.textContent())?.trim() ?? '';
    expect(roomCode).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);

    // Participant B joins via room code modal
    await pageB.goto('/');
    await pageB.getByRole('button', { name: 'Join Room' }).click();
    await pageB.getByLabel('Room Code').fill(roomCode);
    await pageB.getByRole('button', { name: 'Enter Room' }).click();
    await expect(pageB.getByTestId('room-code-value')).toHaveText(roomCode);

    // Participant A submits a private argument
    const secretA = 'ALPHA_PRIVATE_SUBMISSION_CHECK';
    await pageA.locator('textarea').fill(`${secretA} — we agreed to wash dishes after dinner.`);
    await pageA.getByRole('button', { name: 'Submit' }).click();
    await expect(pageA.getByText('Your perspective is sealed')).toBeVisible();

    // Participant B sees "Submitted" status chip, NEVER Participant A's text
    await expect(pageB.getByText('A Submitted')).toBeVisible({ timeout: 10_000 });
    await expect(pageB.content()).resolves.not.toContain(secretA);

    // Cleanly handle either live verdict OR retryable unconfigured AI banner
    await pageB.locator('textarea').fill('I was exhausted and thought morning would be fine.');
    await pageB.getByRole('button', { name: 'Submit' }).click();
    await expect(
      pageB.getByText(/Verdict|Care Notice|not configured|temporarily/i).first()
    ).toBeVisible({ timeout: 12_000 });

    await ctxA.close();
    await ctxB.close();
  });

  test('mobile viewport layout stays readable without horizontal overflow', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Fair Enough/i })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflow).toBe(false);
    await context.close();
  });
});
