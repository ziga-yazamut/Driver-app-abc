// The 13-Dec-2026 changes asked by the office manager (no signature / receiver name / receipt; "no payment" with who
// approved; no reason asked when the customer pays more; one driver on a general link goes straight in), on a phone and on a desktop, with real clicks,
// against the fake main system in test/devserver.mjs. Checks the screen and what the main system received.
const { test, expect, devices } = require('@playwright/test');
const NO_SIGNATURE = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC';   // netlify/lib/abc.mjs
const path = require('path'), fs = require('fs'), os = require('os');
const PHOTO = path.join(os.tmpdir(), 'abc-driver-test.jpg');
fs.writeFileSync(PHOTO, Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==', 'base64'));
const newList = async request => (await (await request.post('/test/new-list', { data: { person: 'Moshe' } })).json()).guid;
const main = async (request, guid) => (await request.get('/test/main?guid=' + guid)).json();
const sent = page => expect(page.locator('.q-wait:not(:has-text("No payment"))')).toHaveCount(0, { timeout: 15000 });
async function start(page, guid) {
  await page.goto('/d/' + guid);
  await page.getByRole('button', { name: 'EN' }).click();
  for (const r of await page.locator('label.rule').all()) await r.click();
  await page.getByRole('button', { name: 'I confirm, start working' }).click();
  await expect(page.locator('.stop')).toHaveCount(4);
}

for (const [name, dev] of [['phone', (({ defaultBrowserType, ...d }) => d)(devices['iPhone 13'])], ['desktop', { viewport: { width: 1280, height: 800 } }]]) {
  test.describe(name, () => {
    test.use(dev);
    test.beforeEach(async ({ context }) => { await context.route(/cdnjs|fonts\.g/, r => r.abort()); });

    test('one driver on the general link goes straight to the list; two drivers still pick', async ({ page }) => {
      await page.goto('/d/cccccccc-1111-4222-8333-dddddddddddd');
      await expect(page).toHaveURL(/\/d\/aaaaaaaa-1111-4222-8333-bbbbbbbbbbbb$/);
      await expect(page.getByText('מי הנהג?')).toHaveCount(0);
      await expect(page.locator('.ph-head .t')).toContainText('Main driver');
      await page.goto('/d/eeeeeeee-1111-4222-8333-ffffffffffff');
      await expect(page.getByText('מי הנהג?')).toBeVisible();
      await page.getByText('Roni · 4').click();
      await expect(page.locator('.ph-head .t')).toContainText('Roni');
    });

    test('delivery step: no signature, no receiver name, no receipt; the package photo is the only proof', async ({ page, request }) => {
      const errors = []; page.on('pageerror', e => errors.push(e.message));
      const guid = await newList(request); await start(page, guid);
      await page.getByText('Sample customer B').click();
      await expect(page.locator('.dots')).toContainText('Delivery');
      await expect(page.locator('.dots')).not.toContainText('signature');
      for (const gone of ['Customer signature', 'Receiver name', 'Receipt photo']) await expect(page.getByText(gone)).toHaveCount(0);
      await expect(page.locator('canvas')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
      await page.locator('#f-photo').setInputFiles(PHOTO); await expect(page.locator('.thumbs img')).toHaveCount(1);
      await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled();
      expect(errors).toEqual([]);
    });

    test('no payment: needs who approved (typed), skips the payment step, is shown afterwards; nothing paid in the main system', async ({ page, request }) => {
      const guid = await newList(request); await start(page, guid);
      await page.getByText('Sample customer B').click();   // 890 to collect
      await page.locator('#f-photo').setInputFiles(PHOTO); await expect(page.locator('.thumbs img')).toHaveCount(1);
      await page.getByText('No payment', { exact: true }).click();
      await expect(page.getByText('Write who approved it to continue.')).toBeVisible();   // says why Next waits
      await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
      await page.getByLabel('Who approved it?').click(); await page.keyboard.type('   ');
      await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();             // spaces are not a name
      await page.getByLabel('Who approved it?').fill(''); await page.getByLabel('Who approved it?').click(); await page.keyboard.type('Stav');
      await expect(page.getByText('Write who approved it to continue.')).toHaveCount(0);
      await expect(page.locator('.dots span')).toHaveText(['Delivery', 'Returns']);
      await page.getByRole('button', { name: 'Next' }).click();
      await expect(page.getByText('Anything coming back?')).toBeVisible();               // returns unchanged
      await page.getByRole('button', { name: 'Finish delivery' }).click();
      await sent(page);
      await expect(page.locator('.stop.done')).toContainText('No payment · approved by Stav');
      const m = await main(request, guid);
      expect(m.deliveries[1]).toMatchObject({ Completed: true, AmountPaid: 0, BoxDelivered: 1, FailedDelivery: false, DifferenceReason: 'No payment, approved by: Stav' });
      expect(m.deliveries[1].DeliveryPackagePhoto).toBeTruthy();
      // no signature: the main system still requires one, so it gets the fixed placeholder (a 1x1 white PNG)
      const sig = await request.get('/main/Data/Signatures' + m.deliveries[1].RecipientSignatureFile);
      expect((await sig.body()).toString('base64')).toBe(NO_SIGNATURE);
      expect(m.payments).toHaveLength(0);
      // after a reload, on the delivery itself and in the day summary
      await page.reload();
      await page.locator('.stop.done').click();
      await expect(page.locator('.info')).toContainText('No payment · approved by Stav');
      await page.getByRole('button', { name: /Back/ }).click();
      await page.getByRole('button', { name: 'Interim summary' }).click();
      await expect(page.locator('.info')).toContainText('Sample customer B (Stav)');
    });

    test('no payment unticked: the name is cleared and the payment step comes back', async ({ page, request }) => {
      const guid = await newList(request); await start(page, guid);
      await page.getByText('Sample customer A').click();
      await page.locator('#f-photo').setInputFiles(PHOTO); await expect(page.locator('.thumbs img')).toHaveCount(1);
      await page.getByText('No payment', { exact: true }).click();
      await page.getByLabel('Who approved it?').click(); await page.keyboard.type('Stav');
      await page.getByText('No payment', { exact: true }).click();
      await expect(page.getByLabel('Who approved it?')).toHaveCount(0);
      await expect(page.locator('.dots span')).toHaveText(['Delivery', 'Payment', 'Returns']);
      await page.getByText('No payment', { exact: true }).click();
      await expect(page.getByLabel('Who approved it?')).toHaveValue('');
    });

    test('prepaid delivery: no "no payment" box', async ({ page, request }) => {
      const guid = await newList(request); await start(page, guid);
      await page.getByText('Sample customer C').click();
      await expect(page.getByText('No payment', { exact: true })).toHaveCount(0);
    });

    test('pays more: no reason asked, saved with the higher amount; pays less still needs a reason', async ({ page, request }) => {
      const errors = []; page.on('pageerror', e => errors.push(e.message));
      const guid = await newList(request); await start(page, guid);
      await page.getByText('Sample customer A').click();   // 1250
      await page.locator('#f-photo').setInputFiles(PHOTO); await expect(page.locator('.thumbs img')).toHaveCount(1);
      await page.getByRole('button', { name: 'Next' }).click();
      await page.getByRole('button', { name: 'Cash' }).click();
      await page.locator('#lp-0').setInputFiles(PHOTO);
      await expect(page.locator('.pl-ph img')).toHaveCount(1);   // the photo is in before typing, as a person sees it
      await page.locator('[data-f="amount"]').fill('1400');
      await expect(page.getByText('₪150 extra')).toBeVisible();
      await expect(page.getByText(/pays more/i)).toHaveCount(0);
      await expect(page.locator('[data-diff]')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled();
      await page.locator('[data-f="amount"]').fill('1000');
      await expect(page.getByText('Customer pays less? Why:')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
      await page.locator('[data-f="amount"]').fill('1400');
      await page.getByRole('button', { name: 'Next' }).click();
      await expect(page.getByText('Anything coming back?')).toBeVisible();
      await page.getByRole('button', { name: 'Finish delivery' }).click();
      await expect(page.locator('.stop.done')).toHaveCount(1);
      await sent(page);
      const m = await main(request, guid);
      expect(m.deliveries[0]).toMatchObject({ Completed: true, AmountPaid: 1400, DifferenceReason: null });
      expect(m.payments[0]).toMatchObject({ MethodType: 'CASH', Total: 1400 });
      expect(errors).toEqual([]);
    });

    test('no signal: a no-payment delivery waits on the phone and sends later', async ({ page, context, request }) => {
      const guid = await newList(request); await start(page, guid);
      await context.setOffline(true);
      await page.getByText('Sample customer D').click();
      await page.locator('#f-photo').setInputFiles(PHOTO); await expect(page.locator('.thumbs img')).toHaveCount(1);
      await page.getByText('No payment', { exact: true }).click();
      await page.getByLabel('Who approved it?').click(); await page.keyboard.type('Yonatan');
      await page.getByRole('button', { name: 'Next' }).click();
      await page.getByRole('button', { name: 'Finish delivery' }).click();
      await expect(page.locator('.stop.done')).toContainText('No payment · approved by Yonatan');
      expect((await main(request, guid)).deliveries[3].Completed).toBe(false);
      await context.setOffline(false);
      await page.reload();
      await expect.poll(async () => (await main(request, guid)).deliveries[3].Completed, { timeout: 15000 }).toBe(true);
      expect((await main(request, guid)).deliveries[3].DifferenceReason).toBe('No payment, approved by: Yonatan');
      await expect(page.locator('.stop.done')).toContainText('No payment · approved by Yonatan');
    });

    test('reopen a no-payment delivery: the box and the name come back', async ({ page, request }) => {
      const guid = await newList(request); await start(page, guid);
      await page.getByText('Sample customer B').click();
      await page.locator('#f-photo').setInputFiles(PHOTO); await expect(page.locator('.thumbs img')).toHaveCount(1);
      await page.getByText('No payment', { exact: true }).click();
      await page.getByLabel('Who approved it?').click(); await page.keyboard.type('Stav');
      await page.getByRole('button', { name: 'Next' }).click();
      await page.getByRole('button', { name: 'Finish delivery' }).click();
      await sent(page);
      await page.locator('.stop.done').click();
      await page.getByRole('button', { name: /My mistake/ }).click();
      await expect(page.getByLabel('Who approved it?')).toHaveValue('Stav');
    });

    test('another phone sees the approval: read back from the main system', async ({ page, browser, request }) => {
      const guid = await newList(request); await start(page, guid);
      await page.getByText('Sample customer B').click();
      await page.locator('#f-photo').setInputFiles(PHOTO); await expect(page.locator('.thumbs img')).toHaveCount(1);
      await page.getByText('No payment', { exact: true }).click();
      await page.getByLabel('Who approved it?').click(); await page.keyboard.type('Stav');
      await page.getByRole('button', { name: 'Next' }).click();
      await page.getByRole('button', { name: 'Finish delivery' }).click();
      await sent(page);
      const other = await browser.newContext({ ...dev, baseURL: 'http://localhost:8898' }); const p2 = await other.newPage();
      await p2.route(/cdnjs|fonts\.g/, r => r.abort());
      await p2.goto('/d/' + guid);
      await p2.getByRole('button', { name: 'EN' }).click();
      await expect(p2.locator('.stop.done')).toContainText('No payment · approved by Stav');
      await p2.locator('.stop.done').click();
      await expect(p2.locator('.info')).toContainText('No payment · approved by Stav');
      await other.close();
    });

    test('Hebrew: the new texts', async ({ page, request }) => {
      const guid = await newList(request);
      await page.goto('/d/' + guid);
      await expect(page.locator('label.rule')).toHaveCount(3);
      for (const r of await page.locator('label.rule').all()) await r.click();
      await page.getByRole('button', { name: 'מאשר, להתחיל לעבוד' }).click();
      await page.getByText('Sample customer B').click();
      await expect(page.locator('.dots span')).toHaveText(['מסירה', 'תשלום', 'חזרות']);
      await page.getByText('ללא תשלום', { exact: true }).click();
      await expect(page.getByText('כדי להמשיך, כתוב מי אישר.')).toBeVisible();
    });
  });
}
