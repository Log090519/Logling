'use strict';
// 설치된 앱을 실제로 켜서 확인한다: node test/installed.js <실행 파일> <스크린샷 폴더>
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { _electron } = require('playwright-core');
const fakeRelease = require('./fake-release');

const exe = path.resolve(process.argv[2]);
const shots = path.resolve(process.argv[3]);
const win = process.platform === 'win32';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const step = (text) => console.log(`✓ ${text}`);

async function until(what, check, ms = 15000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(200)) if (await check()) return step(what);
  assert.fail(`시간 초과: ${what}`);
}

async function main() {
  fs.mkdirSync(shots, { recursive: true });
  // 공백과 한글이 든 사용자 폴더, Node.js가 없는 PATH
  const home = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'logling-')), '내 폴더');
  const settings = path.join(home, '.claude', 'settings.json');
  fs.mkdirSync(path.dirname(settings), { recursive: true });
  // Windows의 실제 사용자 폴더에는 항상 있고, 없으면 Electron이 시작하지 못한다.
  if (win) for (const d of ['Roaming', 'Local\\Temp']) fs.mkdirSync(path.join(home, 'AppData', d), { recursive: true });
  fs.writeFileSync(settings, '{"model":"opus"}');
  // Windows에서는 진짜 안내 창이 시험 코드보다 먼저 뜰 수 있어 우클릭 메뉴로 연결한다. 안내 창은 test-windows.ps1이 확인한다.
  fs.mkdirSync(path.join(home, '.claude-usage-widget'));
  fs.writeFileSync(path.join(home, '.claude-usage-widget', 'widget.json'), JSON.stringify({ language: 'ko', asked: win }));
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(path|claude_.*)$/i.test(k)));
  const sys = process.env.SystemRoot;
  Object.assign(env, { HOME: home, USERPROFILE: home });
  env.PATH = win ? [`${sys}\\System32`, sys, `${sys}\\System32\\WindowsPowerShell\\v1.0`].join(';') : '/usr/bin:/bin:/usr/sbin:/sbin';
  const store = (name) => JSON.parse(fs.readFileSync(path.join(home, '.claude-usage-widget', name), 'utf8'));
  const read = () => JSON.parse(fs.readFileSync(settings, 'utf8'));
  const run = (cmd, args, input = '', extra = {}) =>
    execFileSync(cmd, args, { env: { ...env, ...extra }, input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8', timeout: 30000 }).trim();

  const args = process.platform === 'linux' ? ['--no-sandbox'] : [];
  const app = await _electron.launch({ executablePath: exe, args, env });
  try {
    await app.evaluate(({ dialog }) => {
      global.messages = [];
      dialog.showMessageBox = async (_w, o) => { global.messages.push([o.message, o.detail].join(' — ')); return { response: 0 }; };
    });
    const page = await app.firstWindow();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e));
    const text = (id) => page.evaluate((i) => document.getElementById(i).textContent, id);

    if (win) {
      await until('통나무 표시', () => page.evaluate(() => !!document.querySelector('#character .leg')));
      await app.evaluate(({ Menu, ipcMain }) => {
        const build = Menu.buildFromTemplate;
        let items;
        Menu.buildFromTemplate = (t) => { items = t; return { popup() {} }; };
        ipcMain.emit('menu');
        Menu.buildFromTemplate = build;
        items.find((i) => i.label?.startsWith('Claude Code') && !i.label.includes('해제')).click();
      });
    }
    await until(win ? '메뉴로 Claude Code에 연결' : '첫 실행 때 Claude Code에 연결', () => read().statusLine);
    assert.equal(read().model, 'opus');
    if (!win) assert.match((await app.evaluate(() => global.messages))[0], /하드웨어 가속/);
    assert.ok(fs.existsSync(path.join(home, '.claude-usage-widget/mod/logling-usage/hooks/launcher.js')));
    console.log('  안내 창:', (await app.evaluate(() => global.messages)).join(' / '));
    await until('통나무 표시', () => page.evaluate(() => !!document.querySelector('#character .leg')));

    const hook = (event, more = {}) => {
      const h = read().hooks[event][0].hooks[0];
      run(h.command, h.args, { session_id: 's', cwd: path.join(home, 'my-project'), hook_event_name: event, ...more });
    };
    hook('UserPromptSubmit');
    await until('훅 → 작업 중', async () => (await text('status')) === '작업 중' && (await text('name')) === 'my-project');

    const soon = Math.floor(Date.now() / 1000) + 8000;
    const usage = (n) => ({ rate_limits: { five_hour: { used_percentage: n, resets_at: soon }, seven_day: { used_percentage: 76, resets_at: soon } } });
    const line = read().statusLine.command;
    const bash = 'C:\\Program Files\\Git\\bin\\bash.exe';
    if (!win) assert.match(run('/bin/sh', ['-c', line], usage(42)), /42%/);
    else if (!line.startsWith('& ')) assert.match(run(bash, ['-c', line], usage(42)), /42%/);
    if (win) assert.match(run('powershell.exe', ['-NoProfile', '-Command', `& ${line.replace(/^& /, '')}`], usage(42)), /42%/);
    await until('상태줄 → 5시간 42%, 주간 76%', async () => (await text('percent')) === '42%' && (await text('percent-week')) === '76%');
    await wait(1500);
    await page.screenshot({ path: path.join(shots, 'working.png') });
    // 투명 창과 항상 위 표시는 화면 전체를 찍어야 보인다. 권한이 없으면 건너뛴다.
    if (process.platform === 'darwin') try { run('screencapture', ['-x', path.join(shots, 'desktop.png')]); } catch (e) { console.log('  화면 캡처 생략:', e.message); }

    await page.mouse.click(170, 60);
    const reset = () => page.evaluate(() => document.getElementById('time').className);
    await until('클릭 → 주간 초기화 시간', async () => (await reset()) === 'sevenDay');

    hook('PermissionRequest');
    await until('훅 → 확인 필요', async () => (await text('status')) === '확인 필요!');
    hook('Stop');
    await until('훅 → 완료', async () => (await text('status')) === '완료!');

    await app.evaluate(({ Menu, ipcMain }) => {
      const build = Menu.buildFromTemplate;
      Menu.buildFromTemplate = (t) => { global.languages = t.find((i) => i.label?.includes('Language')).submenu; return { popup() {} }; };
      ipcMain.emit('menu');
      Menu.buildFromTemplate = build;
      global.languages.find((i) => i.label === 'English').click();
    });
    await until('메뉴 → 영어로 바뀜', async () => (await text('status')) === 'Done!');
    await page.screenshot({ path: path.join(shots, 'english.png') });
    await app.evaluate(() => global.languages.find((i) => i.label === '한국어').click());
    await until('메뉴 → 다시 한국어', async () => (await text('status')) === '완료!');

    await fakeRelease(app);
    const opened = app.waitForEvent('window');
    await page.click('#do-settings');
    const panel = await opened;
    panel.on('pageerror', (e) => errors.push(e));
    const shown = (selector) => panel.evaluate((q) => document.querySelector(q).textContent, selector);
    await until('설정 → 새 버전 알림', async () => (await shown('#update')).includes('9.9.9') && (await shown('#do-update')) === '받으러 가기');
    await wait(500);
    await panel.screenshot({ path: path.join(shots, 'settings.png') });
    const size = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.getBounds().width).sort((a, b) => a - b));
    const before = await size();
    const zoom = await panel.evaluate(() => devicePixelRatio);
    await panel.check('[name=scale][value="1.5"]', { force: true });
    await until('설정 → 위젯만 커짐', async () => (await size()).includes(510));
    assert.equal(await panel.evaluate(() => devicePixelRatio), zoom);
    await panel.check('[name=scale][value="1"]', { force: true });
    await until('설정 → 원래 크기', async () => (await size()).join() === before.join());
    await panel.check('[name=window][value=fiveHour]', { force: true });
    await until('설정 → 5시간 초기화 시간', async () => (await reset()) === 'fiveHour');
    await panel.uncheck('[name=onTop]');
    await until('설정 → 항상 위에 표시 끄기', () => store('widget.json').onTop === false);
    await panel.check('[name=onTop]');
    await panel.check('[name=language][value=en]', { force: true });
    await until('설정 → 영어로 바뀜', async () => (await text('status')) === 'Done!' && (await shown('#do-update')) === 'Download');
    await panel.screenshot({ path: path.join(shots, 'settings-english.png') });
    await panel.check('[name=language][value=ko]', { force: true });
    await until('설정 → 다시 한국어', async () => (await text('status')) === '완료!');
    await panel.click('#do-link');
    await until('설정 → 연결 해제', async () => !read().statusLine && (await shown('#connection')) === '연결되지 않음');
    await panel.click('#do-link');
    await until('설정 → 다시 연결', async () => !!read().statusLine && (await shown('#connection')) === '연결됨');
    await page.click('#do-settings');
    assert.equal(app.windows().length, 2);
    const hidden = panel.waitForEvent('close');
    await panel.keyboard.press('Escape').catch(() => {});
    await hidden;
    step('Esc → 설정 창만 닫힘');
    await page.mouse.click(170, 60);
    await until('위젯은 그대로 동작', async () => (await reset()) === 'sevenDay');

    // Windows에서는 진짜 마우스를 옮겨, 그 자리의 클릭을 어느 창이 받는지 묻는다. 다른 곳에서는 커서 위치를 흉내 낸다.
    const bounds = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds());
    if (!win) await app.evaluate(({ BrowserWindow, screen }) => {
      const w = BrowserWindow.getAllWindows()[0];
      screen.getCursorScreenPoint = () => global.cursor || { x: 0, y: 0 };
      const ignore = w.setIgnoreMouseEvents;
      w.setIgnoreMouseEvents = (on) => { global.passing = on; ignore.call(w, on); };
    });
    const moveCursor = async (x, y) => {
      if (!win) return app.evaluate((_e, p) => { global.cursor = p; }, { x, y });
      const code = 'using System; using System.Runtime.InteropServices; public struct P { public int X, Y; } public static class M {'
        + ' [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);'
        + ' [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(P p);'
        + ' [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint id); }';
      const out = run('powershell.exe', ['-NoProfile', '-Command', `Add-Type -TypeDefinition '${code}'; [void][M]::SetCursorPos(${x}, ${y}); Start-Sleep -Milliseconds 500;`
        + ` $p = New-Object P; $p.X = ${x}; $p.Y = ${y}; $id = [uint32]0; [void][M]::GetWindowThreadProcessId([M]::WindowFromPoint($p), [ref]$id); $id`]);
      owner = Number(out);
    };
    let owner;
    const pid = await app.evaluate(() => process.pid); // Windows의 app.process()는 앱을 켠 cmd.exe다.
    const received = async () => (win ? owner === pid : !(await app.evaluate(() => global.passing)));
    const at = async (dx, dy) => { const b = await bounds(); await moveCursor(b.x + dx, b.y + dy); await wait(200); return received(); };
    const toggleThrough = (on) => app.evaluate(({ ipcMain }, value) => { ipcMain.emit('change', {}, 'clickThrough', value); }, on);
    assert.equal(await at(170, 100), true, `앱 ${pid}, 클릭을 받는 창 ${owner}`);
    await toggleThrough(true);
    assert.equal(await at(170, 100), false);
    step('다른 프로그램 우선 → 위젯의 클릭을 뒤로 넘김');
    assert.equal(await at(170, 14), true);
    step('다른 프로그램 우선 → 위쪽 줄은 위젯이 받음');
    const from = await bounds();
    await page.mouse.move(170, 14);
    await page.mouse.down();
    await wait(300);
    await moveCursor(from.x + 170 - 60, from.y + 14 - 40);
    await until('위쪽 줄 드래그 → 창 이동', async () => { const b = await bounds(); return b.x === from.x - 60 && b.y === from.y - 40; });
    await page.mouse.up();
    await until('옮긴 위치 저장', () => store('widget.json').x === from.x - 60);
    await toggleThrough(false);
    assert.equal(await at(170, 100), true);
    step('다른 프로그램 우선 끄기');
    // 아래쪽을 잡고 끌면 움직이지 않는다.
    const still = await bounds();
    await page.mouse.move(170, 100);
    await page.mouse.down();
    await moveCursor(still.x + 120, still.y + 60);
    await wait(300);
    assert.deepEqual(await bounds(), still);
    await page.mouse.up();
    step('아래쪽 드래그 → 움직이지 않음');

    // 가상 화면(xvfb)에는 창 관리자가 없어 최소화할 수 없다.
    if (process.platform !== 'linux') {
      const minimized = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized());
      await page.click('#do-minimize');
      await until('최소화', minimized);
      await app.evaluate(({ app: a }) => { a.emit('second-instance'); });
      await until('앱을 다시 열면 복원', async () => !(await minimized()));
      await wait(1000);
      await page.screenshot({ path: path.join(shots, 'restored.png') });
    }
    assert.deepEqual(errors, []);
    const closed = app.waitForEvent('close', { timeout: 15000 });
    await page.click('#do-close').catch(() => {}); // 클릭이 끝났다는 응답보다 앱이 먼저 꺼질 수 있다. 종료는 아래에서 확인한다.
    await closed;
    step('닫기 → 종료');
  } catch (e) {
    console.log('  안내 창:', await app.evaluate(() => global.messages).catch(() => '앱이 이미 꺼짐'));
    console.log('  파일:', fs.readdirSync(home, { recursive: true }).filter((f) => !f.startsWith('AppData')));
    throw e;
  } finally {
    await app.close().catch(() => {});
  }

  // 설치 마법사에서 하드웨어 가속을 껐을 때
  const soft = await _electron.launch({ executablePath: exe, args: [...args, '--gpu='], env });
  try {
    const page = await soft.firstWindow();
    assert.equal(await soft.evaluate(({ app: a }) => a.isHardwareAccelerationEnabled()), false);
    assert.equal(store('widget.json').gpu, false);
    await page.waitForSelector('#character .leg', { state: 'attached' });
    await wait(1500);
    await page.screenshot({ path: path.join(shots, 'no-gpu.png') });
    if (process.platform === 'darwin') try { run('screencapture', ['-x', path.join(shots, 'desktop-no-gpu.png')]); } catch {}
  } finally {
    await soft.close();
  }
  step('하드웨어 가속 끄기');

  const setup = execFileSync(exe, ['-p', "require('path').join(process.resourcesPath, 'app/bin/setup.js')"], { env: { ...env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8' }).trim();
  run(exe, [setup, 'uninstall'], '', { ELECTRON_RUN_AS_NODE: '1' });
  assert.deepEqual(read(), { model: 'opus' });
  step('연결 해제 → 원래 설정으로 복구');
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
