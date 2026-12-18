import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

const password = 'BlanketRunDemo2026!';
const accounts = {
  requester: process.env.BR_DEMO_REQUESTER_EMAIL ?? 'demo-a-1@example.test',
  provider: process.env.BR_DEMO_PROVIDER_EMAIL ?? 'demo-b-1@example.test',
  volunteer: process.env.BR_DEMO_VOLUNTEER_EMAIL ?? 'volunteer1@example.test',
};

async function loggedInPage(browser: Browser, email: string): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/login');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/\/login/);
  return { context, page };
}

function localDateTime(minutesAhead: number) {
  const date = new Date(Date.now() + minutesAhead * 60_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

test('requester, provider and volunteer complete a real delivery', async ({ browser }) => {
  const suffix = Date.now().toString(36);
  const item = `e2e blanket ${suffix}`;
  const contexts: BrowserContext[] = [];
  try {
    const provider = await loggedInPage(browser, accounts.provider);
    contexts.push(provider.context);
    await provider.page.goto('/provider/inventory');
    await provider.page.getByRole('button', { name: 'Add lot' }).click();
    await provider.page.getByLabel('Item', { exact: true }).fill(item);
    await provider.page.getByLabel('Quantity', { exact: true }).fill('2');
    await provider.page.getByRole('button', { name: 'Create lot' }).click();
    await expect(provider.page.getByText(item, { exact: true })).toBeVisible();

    const requester = await loggedInPage(browser, accounts.requester);
    contexts.push(requester.context);
    await requester.page.goto('/requester/requests/new');
    await requester.page.getByLabel('Item type').fill(item);
    await requester.page.getByLabel('Quantity').fill('2');
    await requester.page.getByRole('button', { name: 'Continue' }).click();
    await requester.page.getByLabel('Delivery address').fill(`E2E Shelter ${suffix}, Mumbai`);
    await requester.page.getByLabel('Latitude').fill('19.0760');
    await requester.page.getByLabel('Longitude').fill('72.8777');
    await requester.page.getByRole('button', { name: 'Continue' }).click();
    await requester.page.locator('input[type="datetime-local"]').fill(localDateTime(30));
    await requester.page.getByRole('button', { name: 'Continue' }).click();
    await requester.page.getByRole('button', { name: 'Create request' }).click();
    await expect(requester.page).toHaveURL(/\/requester\/requests\//, { timeout: 15_000 });
    const detailUrl = requester.page.url();

    await provider.page.goto('/provider/allocations');
    await provider.page.getByRole('button', { name: 'Accept reservation' }).click({ timeout: 15_000 });
    await expect(provider.page.getByLabel('Dispatch time')).toBeVisible();
    await provider.page.getByLabel('Dispatch time').fill(localDateTime(20));
    await provider.page.getByRole('button', { name: 'Schedule dispatch' }).click();

    const volunteer = await loggedInPage(browser, accounts.volunteer);
    contexts.push(volunteer.context);
    await volunteer.page.goto('/volunteer/tasks');
    const taskCard = volunteer.page.locator('div').filter({ has: volunteer.page.getByText(item, { exact: true }) }).filter({ has: volunteer.page.getByRole('button', { name: 'Claim task' }) }).first();
    await expect(taskCard.getByRole('button', { name: 'Claim task' })).toBeVisible({ timeout: 15_000 });
    await taskCard.getByRole('button', { name: 'Claim task' }).click();
    await volunteer.page.getByRole('button', { name: 'Confirm pickup' }).click();
    await volunteer.page.getByLabel('Delivered quantity').fill('2');
    volunteer.page.once('dialog', dialog => dialog.accept());
    await volunteer.page.getByRole('button', { name: 'Submit delivery' }).click();
    await expect(volunteer.page.getByText('Delivery submitted for recipient confirmation')).toBeVisible();

    await requester.page.goto(detailUrl);
    await requester.page.getByRole('tab', { name: 'allocations' }).click();
    await requester.page.getByLabel('Actual received quantity').fill('2');
    requester.page.once('dialog', dialog => dialog.accept());
    await requester.page.getByRole('button', { name: 'Confirm' }).click();
    await expect(requester.page.getByText('DELIVERED')).toBeVisible({ timeout: 15_000 });
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
});
