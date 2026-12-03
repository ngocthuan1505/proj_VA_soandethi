import {spawn, spawnSync} from 'node:child_process';
import {mkdir, writeFile} from 'node:fs/promises';
import path from 'node:path';

const output = path.resolve('outputs/button-audit');
await mkdir(output, {recursive: true});
const suites = ['docs-controls', 'editor-tools', 'media-menu', 'ruler-toolbar', 'responsive-workspace',
  'home-animation', 'teaching-matrix', 'server-ai', 'teaching-tools-menu'];
if (process.env.AUDIT_LEGACY) suites.push('selection', 'mvp', 'studio', 'curriculum', 'usability');

async function runSuite(suite) {
  const started = Date.now();
  const windows = process.platform === 'win32';
  const child = spawn(process.execPath, [`tests/${suite}-browser.mjs`], {
    windowsHide: true, detached: !windows, env: {...process.env, QA_OUTPUT: output}, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '', timedOut = false;
  child.stdout.on('data', chunk => { log += chunk; });
  child.stderr.on('data', chunk => { log += chunk; });
  const limit = setTimeout(() => {
    timedOut = true;
    if (!child.pid) return;
    if (windows) {
      spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], {windowsHide: true, stdio: 'ignore'});
    } else {
      try { process.kill(-child.pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    }
  }, 120_000);
  let code;
  try {
    code = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    });
  } catch (error) {
    log += error.message;
    code = -1;
  } finally {
    clearTimeout(limit);
  }
  if (timedOut) log += '\nQuá 120 giây, đã dừng nhóm tiến trình kiểm thử.\n';
  await writeFile(path.join(output, suite + '.log'), log);
  const result = {suite, code: timedOut ? 124 : (code ?? -1), seconds: Math.round((Date.now() - started) / 1000),
    checks: log.split('\n').filter(line => line.startsWith('PASS'))};
  console.log(result.code === 0 ? 'PASS' : 'FAIL', suite, result.seconds + 's', result.checks.length + ' checks');
  return result;
}

const results = [];
for (const suite of suites) {
  results.push(await runSuite(suite));
  await writeFile(path.join(output, 'results.json'), JSON.stringify(results, null, 2));
}
console.log('REPORT', path.join(output, 'results.json'));
process.exitCode = results.some(result => result.code !== 0) ? 1 : 0;
