import {spawn, spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

function stopWorkspaceServer(proc) {
  if (!proc.pid || proc.exitCode !== null || proc.signalCode !== null) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(proc.pid), '/t', '/f'], {windowsHide: true, stdio: 'ignore'});
  } else {
    proc.kill('SIGKILL');
  }
}

export async function startWorkspaceServer(data, {ignoreSeedOverride = false} = {}) {
  const python = process.env.QA_PYTHON || path.join(root, 'backend', '.venv',
    process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  const args = ['-m', 'uvicorn', 'mach_backend.local_workspace:app',
    '--app-dir', 'backend/src', '--host', '127.0.0.1', '--port', '0'];
  const useUv = !process.env.QA_PYTHON && !existsSync(python);
  const env = {...process.env, MACH_DATA_DIR: data, MACH_SECRETS_FILE: path.join(data, 'absent.env'),
    MACH_TEXTBOOK_LIBRARY_DIR: path.join(data, 'textbook-library'),
    AI_GATEWAY_API_KEY: '', PYTHONIOENCODING: 'utf-8', NO_PROXY: '127.0.0.1,localhost'};
  if (ignoreSeedOverride) delete env.MACH_DEMO_SEED;
  const proc = spawn(useUv ? 'uv' : python,
    useUv ? ['run', '--project', 'backend', '--frozen', '--no-dev', 'python', ...args] : args, {
      cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      env,
    });
  let logs = '', startError;
  const collect = chunk => { logs = (logs + chunk.toString()).slice(-8192); };
  proc.stderr.on('data', collect);
  proc.stdout.on('data', collect);
  proc.on('error', error => { startError = error; });
  try {
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline && proc.exitCode === null && proc.signalCode === null && !startError) {
      const match = /Uvicorn running on (http:\/\/127\.0\.0\.1:\d+)/.exec(logs);
      if (match) {
        const base = match[1];
        const status = await fetch(base + '/api/status', {signal: AbortSignal.timeout(5000)});
        if (!status.ok || !(await status.json()).matrixPython) throw new Error('Sai trạng thái FastAPI QA.');
        return {base, logs: () => logs, stop: () => stopWorkspaceServer(proc)};
      }
      await delay(100);
    }
    throw new Error(`FastAPI QA chưa sẵn sàng. ${startError?.message || logs || 'Chưa có log khởi động.'}`);
  } catch (error) {
    stopWorkspaceServer(proc);
    throw error;
  }
}

export async function startQaFixtureServer(data, {mode = 'local', extraEnv = {}} = {}) {
  const probe = http.createServer();
  await new Promise((r) => probe.listen(0, '127.0.0.1', r));
  const port = probe.address().port;
  await new Promise((r) => probe.close(r));

  const python = process.env.QA_PYTHON || path.join(root, 'backend', '.venv',
    process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  const args = ['backend/tests/_qa_browser_fixture_server.py', '--mode', mode,
    '--port', String(port), '--data-dir', data];
  const useUv = !process.env.QA_PYTHON && !existsSync(python);
  const env = {...process.env, MACH_DATA_DIR: data, MACH_SECRETS_FILE: path.join(data, 'absent.env'),
    MACH_TEXTBOOK_LIBRARY_DIR: path.join(data, 'textbook-library'),
    AI_GATEWAY_API_KEY: '', PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1',
    NO_PROXY: '127.0.0.1,localhost', ...extraEnv};
  const proc = spawn(useUv ? 'uv' : python,
    useUv ? ['run', '--project', 'backend', '--frozen', '--no-dev', 'python', ...args] : args, {
      cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env,
    });
  let logs = '', startError;
  const collect = chunk => { logs = (logs + chunk.toString()).slice(-8192); };
  proc.stderr.on('data', collect);
  proc.stdout.on('data', collect);
  proc.on('error', error => { startError = error; });
  const base = `http://127.0.0.1:${port}`;
  const healthPath = mode === 'team' ? '/api/team/health' : '/api/status';
  try {
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline && proc.exitCode === null && proc.signalCode === null && !startError) {
      try {
        const res = await fetch(base + healthPath, {signal: AbortSignal.timeout(2000)});
        if (res.ok) return {base, port, pid: proc.pid, logs: () => logs, stop: () => stopWorkspaceServer(proc)};
      } catch {}
      await delay(120);
    }
    throw new Error(`FastAPI QA fixture chưa sẵn sàng. ${startError?.message || logs || 'Chưa có log khởi động.'}`);
  } catch (error) {
    stopWorkspaceServer(proc);
    throw error;
  }
}
