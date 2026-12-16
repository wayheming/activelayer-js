import { expect, test, type Page } from '@playwright/test';

const HONEYPOT = 'al_hp_email';
const BEHAVIORAL = 'activelayer_behavioral_signals';
const ENVIRONMENT = 'activelayer_env_signals';

type Posted = Record<string, string>;

/** Fill in the form like a person would, submit it, and return what the server received. */
async function fillAndSubmit(page: Page): Promise<Posted> {
  await page.mouse.move(40, 40);
  await page.mouse.move(120, 90, { steps: 8 });
  await page.locator('#contact input[name="email"]').click();
  await page.keyboard.type('jane@example.com', { delay: 15 });
  await page.locator('#contact textarea[name="message"]').click();
  await page.keyboard.type('Hello there', { delay: 15 });

  const [response] = await Promise.all([
    page.waitForResponse((res) => res.url().endsWith('/submit')),
    page.locator('#contact button[type="submit"]').click(),
  ]);
  return (await response.json()) as Posted;
}

function expectSignals(posted: Posted): void {
  expect(posted[HONEYPOT]).toBe('');

  const behavioral = JSON.parse(posted[BEHAVIORAL] ?? '') as Record<string, unknown>;
  expect(behavioral.keypress_count).toBe('jane@example.com'.length + 'Hello there'.length);
  expect(behavioral.focus_count).toBeGreaterThanOrEqual(2);
  expect(behavioral.click_count).toBeGreaterThanOrEqual(2);
  expect(behavioral.move_count).toBeGreaterThan(0);
  expect(behavioral.input_begin).toBeGreaterThan(0);
  expect(behavioral.form_submit).toBeGreaterThanOrEqual(behavioral.input_begin as number);
  expect((behavioral.keypress_timings as unknown[]).length).toBeGreaterThan(0);
  expect(behavioral.screen_info).toMatchObject({ width: expect.any(Number) });
  // Timings and counts only: what was typed never leaves the form fields.
  expect(posted[BEHAVIORAL]).not.toContain('jane');
  expect(posted[BEHAVIORAL]).not.toContain('Hello');

  const environment = JSON.parse(posted[ENVIRONMENT] ?? '') as Record<string, unknown>;
  expect(environment.check_timestamp).toBeGreaterThan(0);
  // The full set of checks ran in a real browser.
  for (const key of [
    'webdriver',
    'headless_ua',
    'canvas_hash',
    'fonts_detected_count',
    'worker_ua_available',
    'emoji_rendered',
    'webgl_rendering_suspicious',
  ]) {
    expect(environment, key).toHaveProperty(key);
  }
  expect(typeof environment.canvas_hash).toBe('string');
  // Playwright drives the browser through WebDriver, and the collector sees it.
  expect(environment.webdriver).toBe(true);
}

test('a form that opted in with data-activelayer gets its fields and signals', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/opt-in.html');
  await expect(page.locator(`#contact input[name="${HONEYPOT}"]`)).toBeAttached();
  await expect(page.locator(`#contact input[name="${BEHAVIORAL}"]`)).toBeAttached();
  await expect(page.locator(`#contact input[name="${ENVIRONMENT}"]`)).toBeAttached();
  await expect(page.locator(`#contact input[name="${HONEYPOT}"]`)).not.toBeInViewport();

  // A form that did not opt in is left alone.
  await expect(page.locator('#untouched input')).toHaveCount(1);

  // The environment field fills in on its own once detection finishes.
  await expect(page.locator(`#contact input[name="${ENVIRONMENT}"]`)).toHaveValue(/canvas_hash/);

  expectSignals(await fillAndSubmit(page));
  expect(errors).toEqual([]);
});

test('server-rendered fields are filled in by the standalone script', async ({ page }) => {
  await page.goto('/server-rendered.html');
  await expect(page.locator(`#contact input[name="${ENVIRONMENT}"]`)).toHaveValue(/canvas_hash/);
  await expect(page.locator('#contact input')).toHaveCount(4);

  expectSignals(await fillAndSubmit(page));
});

test('window.ActiveLayer exposes the collector for JSON submissions', async ({ page }) => {
  await page.goto('/opt-in.html');

  const result = await page.evaluate(async () => {
    const api = (
      window as unknown as {
        ActiveLayer: {
          VERSION: string;
          FIELD_NAMES: Record<string, string>;
          collectSignals(form: HTMLFormElement): Promise<Record<string, string>>;
        };
      }
    ).ActiveLayer;
    const form = document.getElementById('contact') as HTMLFormElement;
    return {
      version: api.VERSION,
      names: api.FIELD_NAMES,
      values: await api.collectSignals(form),
    };
  });

  expect(result.version).toMatch(/^\d+\.\d+\.\d+/);
  expect(result.names.honeypot).toBe(HONEYPOT);
  expect(Object.keys(result.values).sort()).toEqual([BEHAVIORAL, ENVIRONMENT, HONEYPOT].sort());
  expect(JSON.parse(result.values[ENVIRONMENT] ?? '')).toHaveProperty('check_timestamp');
});

test('a bot that fills in the honeypot is visible in the posted fields', async ({ page }) => {
  await page.goto('/opt-in.html');
  await page.locator(`#contact input[name="${HONEYPOT}"]`).evaluate((el) => {
    (el as HTMLInputElement).value = 'bot@example.com';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });

  const [response] = await Promise.all([
    page.waitForResponse((res) => res.url().endsWith('/submit')),
    page.locator('#contact').evaluate((form) => (form as HTMLFormElement).requestSubmit()),
  ]);
  const posted = (await response.json()) as Posted;
  expect(posted[HONEYPOT]).toBe('bot@example.com');
});

test.describe("a Content Security Policy that blocks inline styles (style-src 'self')", () => {
  const WRAPPERS = '.activelayer-hp-wrap, .activelayer-behavioral-wrap, .activelayer-env-wrap';

  /** Every wrapper in the form is positioned off screen and takes up one pixel. */
  async function expectOffScreen(page: Page, form: string): Promise<void> {
    const boxes = await page.locator(`${form} :is(${WRAPPERS})`).evaluateAll((elements) =>
      elements.map((element) => {
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return { right: rect.right, width: rect.width, position: style.position };
      }),
    );
    expect(boxes).toHaveLength(3);
    for (const box of boxes) {
      expect(box.position).toBe('absolute');
      expect(box.right).toBeLessThan(0);
      expect(box.width).toBe(1);
    }
    await expect(page.locator(`${form} input[name="${HONEYPOT}"]`)).not.toBeInViewport();
  }

  test('the stylesheet keeps server-rendered fields off screen without any script', async ({
    page,
  }) => {
    const blocked: string[] = [];
    page.on('console', (message) => {
      if (message.text().includes('Content Security Policy')) blocked.push(message.text());
    });

    await page.goto('/csp-stylesheet.html');
    await expectOffScreen(page, '#contact');
    // Nothing on the page needed an inline style.
    expect(blocked).toEqual([]);
  });

  test('the script hides fields whose inline style was blocked, and the ones it creates', async ({
    page,
  }) => {
    const blocked: string[] = [];
    page.on('console', (message) => {
      if (message.text().includes('Content Security Policy')) blocked.push(message.text());
    });

    await page.goto('/csp-script.html');
    await expect(page.locator(`#injected input[name="${HONEYPOT}"]`)).toBeAttached();

    // The policy really did block the inline styles of the server-rendered markup...
    expect(blocked.filter((text) => text.includes('style')).length).toBeGreaterThan(0);
    // ...and both forms are hidden all the same.
    await expectOffScreen(page, '#contact');
    await expectOffScreen(page, '#injected');

    const posted = await fillAndSubmit(page);
    expect(posted[HONEYPOT]).toBe('');
    expect(JSON.parse(posted[BEHAVIORAL] ?? '')).toHaveProperty('keypress_count');
  });
});
