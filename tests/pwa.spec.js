// @ts-check
import { test, expect } from '@playwright/test';

const BASE_URL = process.env.PWA_TEST_URL || 'http://127.0.0.1:4173';

test.describe('IKIN QMS PWA Verification', () => {
  test('serves valid manifest.webmanifest, icons, meta tags, and passes Chromium CDP installability', async ({
    browser,
    request,
  }) => {
    const context = await browser.newContext();
    const page = await context.newPage();

    const response = await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
    expect(response?.status()).toBe(200);

    const manifestLink = page.locator('link[rel="manifest"]');
    await expect(manifestLink).toHaveAttribute('href', /manifest\.webmanifest$/);

    const themeColorMeta = page.locator('meta[name="theme-color"]');
    await expect(themeColorMeta).toHaveAttribute('content', '#502CB6');

    const appleIcon = page.locator('link[rel="apple-touch-icon"]');
    await expect(appleIcon).toHaveAttribute('href', '/apple-touch-icon-180x180.png');

    const manifestRes = await request.get(`${BASE_URL}/manifest.webmanifest`);
    expect(manifestRes.ok()).toBe(true);
    const manifest = await manifestRes.json();

    expect(manifest.name).toBe('IKIN Quality Management System');
    expect(manifest.short_name).toBe('IKIN QMS');
    expect(manifest.start_url).toBe('/');
    expect(manifest.display).toBe('standalone');
    expect(manifest.orientation).toBe('any');
    expect(manifest.theme_color).toBe('#502CB6');
    expect(manifest.background_color).toBe('#FFFFFF');

    const icon192 = manifest.icons.find((i) => i.sizes === '192x192' && i.purpose === 'any');
    const icon512 = manifest.icons.find((i) => i.sizes === '512x512' && i.purpose === 'any');
    const iconMaskable = manifest.icons.find(
      (i) => i.sizes === '512x512' && String(i.purpose || '').includes('maskable')
    );

    expect(icon192).toBeTruthy();
    expect(icon512).toBeTruthy();
    expect(iconMaskable).toBeTruthy();

    for (const icon of [icon192, icon512, iconMaskable]) {
      const iconUrl = new URL(icon.src, BASE_URL).toString();
      const iconRes = await request.get(iconUrl);
      expect(iconRes.ok()).toBe(true);
      expect(iconRes.headers()['content-type']).toContain('image/png');
      const buf = await iconRes.body();
      expect(buf.byteLength).toBeGreaterThan(1000);
    }

    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload({ waitUntil: 'networkidle' });

    // Chrome DevTools Protocol installability & manifest verification
    const cdp = await context.newCDPSession(page);
    const appManifest = await cdp.send('Page.getAppManifest');
    const installability = await cdp.send('Page.getInstallabilityErrors');
    expect(appManifest.errors).toEqual([]);
    expect(installability.installabilityErrors).toEqual([]);

    await context.close();
  });

  test('registers service worker, supports updates, prevents API/media caching, and serves offline fallback', async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const page = await context.newPage();

    await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });

    const swState = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return { supported: false };
      const reg = await navigator.serviceWorker.ready;
      return {
        supported: true,
        active: Boolean(reg.active),
        scope: reg.scope,
        scriptURL: reg.active?.scriptURL || '',
      };
    });

    expect(swState.supported).toBe(true);
    expect(swState.active).toBe(true);
    expect(swState.scriptURL).toContain('/sw.js');

    // Reload once so SW controls the client
    await page.reload({ waitUntil: 'networkidle' });

    const cacheAudit = await page.evaluate(async () => {
      const names = await caches.keys();
      const allUrls = [];
      for (const name of names) {
        const cache = await caches.open(name);
        const keys = await cache.keys();
        keys.forEach((req) => allUrls.push({ cache: name, url: req.url }));
      }
      return { names, allUrls, controlled: Boolean(navigator.serviceWorker.controller) };
    });

    expect(cacheAudit.controlled).toBe(true);
    const cachedPaths = cacheAudit.allUrls.map((u) => new URL(u.url).pathname);
    expect(cachedPaths.some((p) => p.endsWith('/offline.html'))).toBe(true);
    expect(cachedPaths.some((p) => p.startsWith('/api'))).toBe(false);
    expect(cachedPaths.some((p) => p.startsWith('/media/'))).toBe(false);

    // Live API calls bypass SW cache completely
    await page.evaluate(() => fetch('/api/health').catch(() => {}));
    const apiCached = await page.evaluate(async () => {
      const names = await caches.keys();
      for (const name of names) {
        const cache = await caches.open(name);
        const keys = await cache.keys();
        if (keys.some((k) => new URL(k.url).pathname.startsWith('/api'))) {
          return true;
        }
      }
      return false;
    });
    expect(apiCached).toBe(false);

    // Service Worker update check & QMS_AUTH_RESET message handling do not error
    const swMessageOk = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      await reg.update();
      navigator.serviceWorker.controller?.postMessage({ type: 'QMS_AUTH_RESET' });
      return Boolean(reg.active);
    });
    expect(swMessageOk).toBe(true);

    // Offline banner indicator on already-open page
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await expect(page.getByText(/You are offline/i)).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event('online')));

    // Offline navigation serves safe offline fallback page
    await context.setOffline(true);
    await page.goto(`${BASE_URL}/tasks`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#offline-title')).toHaveText(/You are currently offline/i);
    await expect(page.getByText(/Offline · Connection Required/i)).toBeVisible();

    // Returning online automatically restores normal navigation via offline.html reconnect
    await context.setOffline(false);
    await expect(page.locator('h1.login-title')).toHaveText('Sign In', { timeout: 10000 });

    await context.close();
  });

  test('authenticated QMS workflow, Android drawer, Install App UI, offline recovery, logout & account switch', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 }, // Android mobile dimensions
    });
    const page = await context.newPage();

    // Deterministic mock API session for isolated UI + account-switch + logout verification
    await page.route('**/api/**', async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname;
      const json = (data, status = 200) =>
        route.fulfill({
          status,
          contentType: 'application/json',
          body: JSON.stringify(data),
        });

      const mkUser = (id, name, email, role) => ({
        id,
        name,
        email,
        role,
        hasPassword: true,
        permissions: {
          tasks: { view: true, create: role === 'Administration' },
          users: { view: role === 'Administration', manage: role === 'Administration' },
          approvals: { approve: role === 'Administration' },
          traceability: { view: true },
          rbac: { view: role === 'Administration', manage: role === 'Administration' },
        },
      });

      if (path === '/api/health') {
        return json({ status: 'ok', database: 'connected' });
      }
      if (path === '/api/auth/config') {
        return json({ data: { oauthConfigured: false } });
      }
      if (path === '/api/auth/login') {
        const body = JSON.parse(route.request().postData() || '{}');
        if (String(body.email).includes('inspector')) {
          return json({
            data: {
              token: 'mock-jwt-inspector',
              user: mkUser('user-insp-2', 'QC Inspector 2', 'inspector@sectorqube.com', 'QC Inspector'),
            },
          });
        }
        return json({
          data: {
            token: 'mock-jwt-admin',
            user: mkUser('user-admin-1', 'QA Lead', 'qa@sectorqube.com', 'Administration'),
          },
        });
      }
      if (path === '/api/auth/me') {
        const auth = route.request().headers().authorization || '';
        const isInspector = auth.includes('inspector');
        return json({
          data: {
            user: isInspector
              ? mkUser('user-insp-2', 'QC Inspector 2', 'inspector@sectorqube.com', 'QC Inspector')
              : mkUser('user-admin-1', 'QA Lead', 'qa@sectorqube.com', 'Administration'),
          },
        });
      }
      if (path === '/api/rbac') {
        return json({ data: { permissions: {} } });
      }
      return json({ data: [] });
    });

    await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });

    // Clicking Install App before beforeinstallprompt opens the interactive Android & Windows Guide
    await expect(page.locator('.login-footer-install')).toBeVisible();
    await page.click('.login-footer-install');
    await expect(page.getByText('Android (Phone & Tablet)')).toBeVisible();
    await expect(page.getByText('Windows 10 / 11 (Desktop & Laptop)')).toBeVisible();
    await page.click('.pwa-modal .modal-close');

    // Fire synthetic beforeinstallprompt and confirm Install App becomes 1-click active
    await page.evaluate(() => {
      window.__promptCalled = false;
      const ev = new Event('beforeinstallprompt', { cancelable: true });
      // @ts-ignore
      ev.prompt = async () => {
        window.__promptCalled = true;
      };
      // @ts-ignore
      ev.userChoice = Promise.resolve({ outcome: 'accepted', platform: 'web' });
      window.dispatchEvent(ev);
    });

    await expect(page.locator('.login-footer-install.is-ready')).toBeVisible();

    // Login User 1 (QA Lead)
    await page.fill('#auth-email', 'qa@sectorqube.com');
    await page.fill('#auth-password', 'secret123');
    await page.click('.login-submit-btn');
    await expect(page.locator('.ws-breadcrumb-bar')).toBeVisible({ timeout: 10000 });

    // Install App pill appears in WorkspaceShell header & triggers prompt()
    await expect(page.locator('.pwa-install-pill-btn')).toBeVisible();
    await page.click('.pwa-install-pill-btn');
    expect(await page.evaluate(() => window.__promptCalled)).toBe(true);

    // Seed autosave draft for User 1
    await page.evaluate(() => {
      localStorage.setItem('qms_autosave_v1:task:user1', JSON.stringify({ savedAt: Date.now(), data: { qty: 42 } }));
    });

    // Android mobile navigation drawer opens and navigates to Task Manager & My Account
    await page.click('.ws-mobile-menu-btn');
    await expect(page.locator('.sidebar.is-mobile-open')).toBeVisible();
    await page.locator('.sidebar-item', { hasText: 'Task Manager' }).click();
    await expect(page).toHaveURL(/\/tasks/);

    await page.click('.ws-mobile-menu-btn');
    await page.locator('.sidebar-item', { hasText: 'My Account' }).click();
    await expect(page.getByText('IKIN QMS App (PWA)')).toBeVisible();
    await page.click('button:has-text("Android & Windows Guide")');
    await expect(page.getByText('Android (Phone & Tablet)')).toBeVisible();
    await expect(page.getByText('Windows 10 / 11 (Desktop & Laptop)')).toBeVisible();
    await page.click('.pwa-modal .modal-close');

    // Offline banner shows cleanly inside workspace & restores on online
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await expect(page.locator('.pwa-offline-banner')).toBeVisible();
    await expect(page.locator('.ws-sync-pill')).toHaveText(/Offline/i);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(page.locator('.pwa-offline-banner')).toHaveCount(0);

    // Logout wipes JWT token & User 1 autosave draft
    await page.click('.ws-mobile-menu-btn');
    await page.locator('.sidebar-logout-btn').click();
    await page.locator('.confirm-modal .btn-danger, button:has-text("Sign Out")').last().click();
    await expect(page.locator('h1.login-title')).toHaveText('Sign In');

    const afterLogout = await page.evaluate(() => ({
      token: localStorage.getItem('qualiflow_auth_token'),
      draft: localStorage.getItem('qms_autosave_v1:task:user1'),
    }));
    expect(afterLogout.token).toBeNull();
    expect(afterLogout.draft).toBeNull();

    // Sign in User 2 (QC Inspector 2) and confirm Admin-only sections are unauthorized
    await page.fill('#auth-email', 'inspector@sectorqube.com');
    await page.fill('#auth-password', 'secret123');
    await page.click('.login-submit-btn');
    await expect(page.locator('.sidebar-user-name')).toHaveText('QC Inspector 2', { timeout: 10000 });
    await page.goto(`${BASE_URL}/users`, { waitUntil: 'networkidle' });
    await expect(page.getByText(/Unauthorized/i)).toBeVisible();

    await context.close();
  });
});
