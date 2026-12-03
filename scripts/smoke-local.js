'use strict';

/**
 * Local smoke test without upstream DataMatcherAPI.
 * Starts no server — expects NeoTarget already listening on PORT (default 3000).
 *
 * Usage: node scripts/smoke-local.js
 */
require('dotenv').config();

const port = Number(process.env.PORT) || 3000;
const base = `http://127.0.0.1:${port}`;
const password = process.env.APP_PASSWORD || '';

function fail(msg) {
  console.error(`FAIL: ${msg}`);
  process.exit(1);
}

function ok(msg) {
  console.log(`OK: ${msg}`);
}

async function main() {
  console.log('NeoTarget local smoke');
  console.log('---------------------');

  const health = await fetch(`${base}/health`);
  if (!health.ok) fail(`/health HTTP ${health.status}`);
  const healthBody = await health.json();
  if (healthBody.status !== 'ok' || healthBody.service !== 'neotarget') {
    fail('/health unexpected payload');
  }
  ok('/health');

  const unauth = await fetch(`${base}/api/doctors`);
  if (unauth.status !== 401) fail(`/api/doctors expected 401, got ${unauth.status}`);
  ok('/api/doctors rejects unauthenticated');

  const loginRedirect = await fetch(`${base}/`, { redirect: 'manual' });
  if (![302, 301, 303, 307, 308].includes(loginRedirect.status)) {
    fail(`GET / expected redirect when logged out, got ${loginRedirect.status}`);
  }
  ok('GET / redirects to login when logged out');

  const loginPage = await fetch(`${base}/login`);
  if (!loginPage.ok) fail(`/login HTTP ${loginPage.status}`);
  const loginHtml = await loginPage.text();
  if (!loginHtml.includes('NeoTarget')) fail('login page missing NeoTarget brand');
  const loginCss = await fetch(`${base}/login.css`);
  if (!loginCss.ok) fail(`/login.css HTTP ${loginCss.status}`);
  const loginCssText = await loginCss.text();
  if (!loginCssText.includes('login-hero-evoedge.jpg')) {
    fail('login CSS missing EvoEdge hero background');
  }
  if (loginCssText.includes('datadominance-login-hero.jpg')) {
    fail('login CSS still references old DataDominance hero');
  }
  ok('/login renders with EvoEdge full-bleed hero');

  if (!password) fail('APP_PASSWORD not set for login smoke');

  const badLogin = await fetch(`${base}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ password: 'wrong-password' }),
  });
  if (badLogin.status !== 401) fail(`bad login expected 401, got ${badLogin.status}`);
  const badBody = await badLogin.json().catch(() => ({}));
  if (JSON.stringify(badBody).includes('wrong-password') || JSON.stringify(badBody).includes(password)) {
    fail('login error response leaked a password');
  }
  ok('bad password rejected');

  const goodLogin = await fetch(`${base}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ password }),
  });
  if (!goodLogin.ok) fail(`good login HTTP ${goodLogin.status}`);
  const goodBody = await goodLogin.json().catch(() => ({}));
  if (goodBody.password != null || JSON.stringify(goodBody).includes(password)) {
    fail('login success response leaked a password');
  }
  const setCookie = goodLogin.headers.getSetCookie?.() || [];
  const rawSetCookie =
    setCookie.length > 0
      ? setCookie.join('\n')
      : goodLogin.headers.get('set-cookie') || '';
  if (!/neotarget_session=/i.test(rawSetCookie)) fail('login missing session cookie');
  if (!/HttpOnly/i.test(rawSetCookie)) fail('session cookie missing HttpOnly');
  if (!/SameSite=Lax/i.test(rawSetCookie)) fail('session cookie missing SameSite=Lax');
  const cookieHeader =
    setCookie.length > 0
      ? setCookie.map((c) => c.split(';')[0]).join('; ')
      : rawSetCookie.split(',').map((c) => c.split(';')[0].trim()).join('; ');
  ok('login sets HttpOnly session cookie (no password in body)');

  const appPage = await fetch(`${base}/`, { headers: { Cookie: cookieHeader }, redirect: 'manual' });
  if (appPage.status !== 200) fail(`authenticated GET / expected 200, got ${appPage.status}`);
  const appHtml = await appPage.text();
  if (!appHtml.includes('evoedge-logo.jpg')) {
    fail('app page missing EvoEdge logo');
  }
  if (!appHtml.includes('Fokus: Poractant alfa')) {
    fail('app page missing Fokus: Poractant alfa label');
  }
  if (!appHtml.includes('Fokus: Tacrolimus')) {
    fail('app page missing Fokus: Tacrolimus label');
  }
  if (!appHtml.includes('/marken.html')) {
    fail('app page missing Marken nav link');
  }
  if (appHtml.includes('Data Compliance Analytics')) {
    fail('app header still shows Data Compliance Analytics');
  }
  ok('authenticated app shell + EvoEdge logo');

  const markenPage = await fetch(`${base}/marken.html`, {
    headers: { Cookie: cookieHeader },
    redirect: 'manual',
  });
  if (markenPage.status !== 200) fail(`authenticated GET /marken.html expected 200, got ${markenPage.status}`);
  const markenHtml = await markenPage.text();
  if (!markenHtml.includes('marken-table') || !markenHtml.includes('marken.js') || !markenHtml.includes('data-sort="score"')) {
    fail('marken page missing brand table or script');
  }
  ok('authenticated /marken.html shell');

  const doctors = await fetch(`${base}/api/doctors`, {
    headers: { Cookie: cookieHeader, Accept: 'application/json' },
  });
  // Without API URL: 503, or 200 mock fixtures when USE_MOCK_DATA=1; with live API: 200
  if (![200, 503].includes(doctors.status)) {
    fail(`/api/doctors unexpected status ${doctors.status}`);
  }
  const doctorsBody = await doctors.json();
  if (doctors.status === 503) {
    if (!doctorsBody.error) fail('503 without error message');
    ok('/api/doctors returns clear 503 when API not configured');
  } else {
    if (!doctorsBody.success) fail('200 doctors payload not success');
    if (!Array.isArray(doctorsBody.doctors)) fail('doctors array missing');
    ok(`/api/doctors returned ${doctorsBody.total ?? doctorsBody.doctors.length} doctors`);
    if (doctorsBody.focus !== 'Neonatologie und Pädiatrische Intensivmedizin') {
      fail(`unexpected focus: ${doctorsBody.focus}`);
    }
    ok('focus Zusatzfach present in payload');
  }

  const logout = await fetch(`${base}/api/logout`, {
    method: 'POST',
    headers: { Cookie: cookieHeader, Accept: 'application/json' },
  });
  if (!logout.ok) fail(`logout HTTP ${logout.status}`);
  ok('logout');

  console.log('PASS');
}

main().catch((err) => fail(err.message || String(err)));
