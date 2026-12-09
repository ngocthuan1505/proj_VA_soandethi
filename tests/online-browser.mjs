// Disposable FastAPI team-mode TLS proxy fixture only; never modifies OS trust store or live hosts.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createSign, generateKeyPairSync} from 'node:crypto';
import {once} from 'node:events';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromePath, dependency} from '../runtime.mjs';

function makeSelfSignedCert(commonName = 'localhost') {
  const derLen = (n) => {
    if (n < 128) return Buffer.from([n]);
    const bytes = [];
    for (let v = n; v > 0; v >>= 8) bytes.unshift(v & 0xff);
    return Buffer.from([0x80 | bytes.length, ...bytes]);
  };
  const tlv = (tag, ...parts) => {
    const body = Buffer.concat(parts);
    return Buffer.concat([Buffer.from([tag]), derLen(body.length), body]);
  };
  const utc = (d) =>
    tlv(
      0x17,
      Buffer.from(
        d.toISOString().replace(/[-:T]/g, '').slice(2, 14) + 'Z',
        'ascii',
      ),
    );
  const {privateKey, publicKey} = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: {type: 'spki', format: 'der'},
    privateKeyEncoding: {type: 'pkcs8', format: 'pem'},
  });
  const algId = tlv(
    0x30,
    tlv(0x06, Buffer.from('2a864886f70d01010b', 'hex')),
    tlv(0x05),
  );
  const name = tlv(
    0x30,
    tlv(
      0x31,
      tlv(
        0x30,
        tlv(0x06, Buffer.from('550403', 'hex')),
        tlv(0x0c, Buffer.from(commonName, 'utf8')),
      ),
    ),
  );
  const now = Date.now();
  const tbs = tlv(
    0x30,
    tlv(0x02, Buffer.from([0x01])),
    algId,
    name,
    tlv(0x30, utc(new Date(now - 60_000)), utc(new Date(now + 2 * 3600_000))),
    name,
    publicKey,
  );
  const sig = createSign('SHA256').update(tbs).sign(privateKey);
  const certDer = tlv(
    0x30,
    tbs,
    algId,
    tlv(0x03, Buffer.concat([Buffer.from([0x00]), sig])),
  );
  const cert = `-----BEGIN CERTIFICATE-----\n${certDer.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;
  return {key: privateKey, cert};
}

const root = fileURLToPath(new URL('../', import.meta.url));
const dir = await mkdtemp(path.join(os.tmpdir(), 'mach-online-browser-'));
const keepOutput = Boolean(process.env.QA_OUTPUT);
const output = process.env.QA_OUTPUT || dir;
await mkdir(output, {recursive: true});

const python =
  process.env.QA_PYTHON ||
  path.join(root, process.platform === 'win32' ? 'backend/.venv/Scripts/python.exe' : 'backend/.venv/bin/python');
const reports = [];
const errors = [];
const pass = (text) => {
  reports.push(text);
  console.log('PASS', text);
};

let browser;
let child;
let proxy;

try {
  const {key, cert} = makeSelfSignedCert('localhost');
  await writeFile(path.join(dir, 'key.pem'), key);
  await writeFile(path.join(dir, 'cert.pem'), cert);

  const probe = http.createServer();
  await new Promise((r) => probe.listen(0, '127.0.0.1', r));
  const port = probe.address().port;
  await new Promise((r) => probe.close(r));

  proxy = https.createServer(
    {
      key: await readFile(path.join(dir, 'key.pem')),
      cert: await readFile(path.join(dir, 'cert.pem')),
    },
    (req, res) => {
      const upstream = http.request(
        {host: '127.0.0.1', port, path: req.url, method: req.method, headers: req.headers},
        (r) => {
          res.writeHead(r.statusCode, r.headers);
          r.pipe(res);
        },
      );
      upstream.on('error', () => {
        if (!res.headersSent) res.writeHead(502);
        res.end();
      });
      req.pipe(upstream);
    },
  );
  await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
  const origin = `https://localhost:${proxy.address().port}`;
  const dataDir = path.join(dir, 'team-data');

  child = spawn(
    python,
    ['backend/tests/_qa_browser_fixture_server.py', '--mode', 'team', '--port', String(port), '--data-dir', dataDir],
    {
      cwd: root,
      env: {
        ...process.env,
        MACH_TEAM_HTTPS: '1',
        MACH_TEAM_BOOTSTRAP_ADMIN: '1',
        MACH_TEAM_ALLOWED_HOSTS: 'localhost',
        MACH_SECRETS_FILE: path.join(dir, 'absent.json'),
        PYTHONDONTWRITEBYTECODE: '1',
      },
      stdio: 'ignore',
      windowsHide: true,
    },
  );
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/api/team/health`)).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }

  const bootstrapInvite = (await readFile(path.join(dataDir, 'bootstrap-invite.txt'), 'utf8')).trim();
  assert.ok(bootstrapInvite.length >= 20, 'Bootstrap admin invite should be generated');

  browser = await dependency('playwright-core').chromium.launch({
    headless: true,
    executablePath: chromePath(),
  });
  const context = await browser.newContext({ignoreHTTPSErrors: true, viewport: {width: 1366, height: 768}});
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(15000);

  await page.goto(origin);
  await page.locator('#team-login').waitFor();
  assert.match(page.url(), /\/login$/);
  assert.equal(await page.title(), 'Đăng nhập · Soạn đề thi');
  assert.equal(await page.locator('.brand img').getAttribute('src'), '/assets/exam-icon.svg');
  pass('Anonymous visits open the FastAPI team login screen over the TLS fixture');

  await page.locator('[data-mode="register"]').click();
  await page.locator('[name="name"]').fill('Chủ nhóm');
  await page.locator('[name="email"]').fill('owner@example.test');
  await page.locator('[name="password"]').fill('fixture-owner-password-2026');
  await page.locator('[name="inviteCode"]').fill('wrong-invitation-code-123456');
  await page.locator('#team-login button[type="submit"]').click();
  await page.locator('#login-feedback').waitFor({state: 'visible'});
  assert.match(await page.locator('#login-feedback').innerText(), /Lời mời|không đúng|hết hạn/i);
  assert.match(page.url(), /\/login$/);
  pass('Wrong invitation is rejected without leaving the form');

  await page.locator('[name="inviteCode"]').fill(bootstrapInvite);
  await page.locator('#team-login button[type="submit"]').click();
  await page.locator('.paper').waitFor();
  assert.ok((await context.cookies()).find((c) => c.name === 'soande_team_session')?.secure);
  await page.locator('[data-action="connections"]').first().waitFor({state: 'attached'});
  pass('Owner registration opens the editor with a Secure session and AI settings access');

  const kvRes = await page.request.get(`${origin}/api/kv?key=state`);
  assert.equal(kvRes.status(), 200);
  const kvPayload = await kvRes.json();
  const state = kvPayload.value;
  assert.ok(state.exams.length);
  const exam = state.exams[0];
  exam.title = 'Đề lưu trên máy chủ FastAPI nhóm';
  const saved = await page.request.put(`${origin}/api/kv`, {
    headers: {Origin: origin, 'If-Match': String(kvPayload.revision)},
    data: {key: 'state', value: state},
  });
  assert.ok(saved.ok(), await saved.text());
  await page.reload({waitUntil: 'domcontentloaded'});
  await page.locator('.paper').waitFor();
  assert.ok(
    (await (await page.request.get(`${origin}/api/kv?key=state`)).json()).value.exams.some(
      (e) => e.title === exam.title,
    ),
  );
  pass('Authenticated editor loads and keeps the saved exam after reload');

  for (const format of ['docx', 'pdf']) {
    const exported = await page.request.post(`${origin}/api/save-export`, {
      headers: {Origin: origin},
      data: {type: 'exam', exam, format, teacher: false},
    });
    assert.ok(exported.ok(), await exported.text());
    const data = await exported.json();
    const file = await page.request.get(`${origin}${data.url}`);
    assert.ok(file.ok());
    assert.ok((await file.body()).length > 1000);
  }
  pass('Authenticated Word and PDF exports download through private routes');

  const inviteRes = await page.request.post(`${origin}/api/account/invitations`, {
    headers: {Origin: origin},
    data: {email: 'member@example.test'},
  });
  assert.ok(inviteRes.ok(), await inviteRes.text());
  const memberInvite = (await inviteRes.json()).inviteCode;
  assert.ok(memberInvite.length >= 20);

  await page.request.post(`${origin}/api/account/logout`, {headers: {Origin: origin}, data: {}});
  await page.reload();
  await page.locator('#team-login').waitFor();
  pass('Logout returns to login; editor cannot be opened anonymously');

  await page.locator('[data-mode="register"]').click();
  await page.locator('[name="name"]').fill('Giáo viên thử');
  await page.locator('[name="email"]').fill('member@example.test');
  await page.locator('[name="password"]').fill('fixture-member-password-2026');
  await page.locator('[name="inviteCode"]').fill(memberInvite);
  await page.locator('#team-login button[type="submit"]').click();
  await page.locator('.paper').waitFor();
  assert.equal(await page.locator('[data-action="connections"]:visible').count(), 0);
  assert.equal(
    (await page.request.post(`${origin}/api/config`, {headers: {Origin: origin}, data: {}})).status(),
    403,
  );
  const own = (await (await page.request.get(`${origin}/api/kv?key=state`)).json()).value;
  assert.ok(!own.exams.some((e) => e.title === exam.title));
  pass('Member has a separate library and cannot view or change shared AI connections');

  await page.request.post(`${origin}/api/account/logout`, {headers: {Origin: origin}, data: {}});
  await page.reload();
  await page.locator('#team-login [name="email"]').fill('member@example.test');
  await page.locator('#team-login [name="password"]').fill('fixture-member-password-2026');
  await page.locator('#team-login button[type="submit"]').click();
  await page.locator('.paper').waitFor();
  pass('Existing member can sign in again');

  await page.request.post(`${origin}/api/account/logout`, {headers: {Origin: origin}, data: {}});
  await page.setViewportSize({width: 390, height: 844});
  await page.goto(`${origin}/login`);
  await page.waitForLoadState('networkidle');
  await page.locator('[data-mode="register"]').click();
  assert.ok(await page.locator('#team-login button[type="submit"]').isVisible());
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  await page.screenshot({path: path.join(output, 'Mach_Dang_nhap_online.png'), fullPage: true});
  pass('Mobile login and registration fit the screen without horizontal overflow');

  assert.deepEqual(errors, []);
  await writeFile(
    path.join(output, 'kiem_thu_online_UI.json'),
    JSON.stringify(
      {
        at: new Date().toISOString(),
        transport: 'Disposable FastAPI team TLS proxy; not the production host',
        checks: reports.length,
        reports,
        errors,
      },
      null,
      2,
    ),
  );
} finally {
  await browser?.close();
  proxy?.closeAllConnections?.();
  if (proxy) await new Promise((r) => proxy.close(r)).catch(() => {});
  if (child && child.exitCode === null) {
    if (process.platform === 'win32' && child.pid) {
      spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], {stdio: 'ignore', windowsHide: true});
    } else {
      child.kill('SIGTERM');
    }
    await once(child, 'exit').catch(() => {});
  }
  if (!keepOutput) await rm(dir, {recursive: true, force: true}).catch(() => {});
}
