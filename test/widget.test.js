'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'widget 공백-'));
process.env.CLAUDE_WIDGET_HOME = path.join(root, 'state');
process.env.CLAUDE_CONFIG_DIR = path.join(root, 'claude');
const store = require('../lib/store');
const { gitBash, needsUpgrade } = require('../lib/connect');
const run = (script, arg, input = '') =>
  execFileSync(process.execPath, [path.join(__dirname, '../bin', script), arg], { input, encoding: 'utf8' });
const now = 1_800_000_000_000;
const hook = (hook_event_name, extra = {}, at = now) =>
  store.recordHook({ session_id: 'a', cwd: '/x/proj', hook_event_name, ...extra }, at);
const limits = (used_percentage, resets_at) => ({ rate_limits: { five_hour: { used_percentage, resets_at } } });
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

test('훅 이벤트가 작업 상태로 바뀐다', () => {
  hook('UserPromptSubmit');
  assert.deepEqual([store.snapshot(now).state, store.snapshot(now).project], ['working', 'proj']);
  hook('PermissionRequest');
  assert.equal(store.snapshot(now).state, 'waiting');
  hook('PostToolUse');
  hook('SessionStart', { source: 'compact' });
  assert.equal(store.snapshot(now).state, 'working');
  assert.equal(store.snapshot(now + 31 * 60000).state, 'idle');
  hook('Stop');
  hook('PostToolUse', { agent_id: 'bg' });
  assert.equal(store.snapshot(now).state, 'done');
  assert.equal(store.snapshot(now + 11000).state, 'idle');
  hook('Stop', { background_tasks: [{ id: 'x', type: 'shell', status: 'running' }] });
  assert.equal(store.snapshot(now + 11000).state, 'background');
  hook('PostToolUse', { agent_id: 'bg' }, now + 20 * 60000);
  assert.equal(store.snapshot(now + 40 * 60000).state, 'background');
  hook('Stop', { background_tasks: [] });
  assert.equal(store.snapshot(now).state, 'done');
  hook('SessionEnd');
  assert.equal(store.snapshot(now).project, '');
});

test('답변이 질문이나 선택 버튼으로 끝나면 확인 필요로 남는다', () => {
  const stop = (last_assistant_message, extra) => {
    hook('Stop', { last_assistant_message, ...extra });
    return store.snapshot(now + 11000).state;
  };
  assert.equal(stop('다 했습니다.\n\n**올릴까요?**'), 'waiting');
  hook('PostToolUse', { agent_id: 'bg' });
  assert.equal(store.snapshot(now).state, 'waiting');
  hook('UserPromptSubmit');
  assert.equal(store.snapshot(now).state, 'working');
  assert.equal(stop('왜 그럴까요? 원인은 이것입니다.'), 'idle');

  const wrapUp = (tool_input) => hook('PostToolUse', { tool_name: 'mcp__ccd_turn__wrap_up', tool_input });
  hook('UserPromptSubmit');
  wrapUp({ recap: '끝', ask: '올릴까요?' });
  assert.equal(store.snapshot(now).state, 'working');
  assert.equal(stop('끝났습니다.', { background_tasks: [{ id: 'x' }] }), 'waiting');
  hook('UserPromptSubmit');
  wrapUp({ recap: '끝' });
  assert.equal(stop('끝났습니다.'), 'idle');
  hook('SessionEnd');
});

test('자동 모드에서 명령이 막힌 채로 끝나면 확인 필요로 남는다', () => {
  const stop = () => {
    hook('Stop', { last_assistant_message: '끝났습니다.' });
    return store.snapshot(now + 11000).state;
  };
  hook('UserPromptSubmit');
  hook('PermissionDenied', { tool_name: 'Bash' });
  assert.equal(store.snapshot(now).state, 'working');
  assert.equal(stop(), 'waiting');
  hook('UserPromptSubmit');
  assert.equal(stop(), 'idle');

  // 다른 방법으로 해냈거나 하위 에이전트가 막힌 경우
  hook('PermissionDenied', { tool_name: 'Bash' });
  hook('PostToolUse', { tool_name: 'Bash' });
  assert.equal(stop(), 'idle');
  hook('UserPromptSubmit');
  hook('PermissionDenied', { tool_name: 'Bash', agent_id: 'a' });
  assert.equal(stop(), 'idle');
  hook('SessionEnd');
});

test('여러 세션이면 먼저 시작한 세션의 이름과 나머지 수를 보여준다', () => {
  hook('SessionStart', { cwd: '/x/first' });
  hook('UserPromptSubmit', { session_id: 'b', cwd: '/x/second' }, now + 1);
  hook('PermissionRequest', { session_id: 'c', cwd: '/x/third' }, now + 2);
  hook('Stop', { cwd: '/x/first/src' }, now + 3);
  const { project, others, state } = store.snapshot(now + 3);
  assert.deepEqual([project, others, state], ['third', 1, 'waiting']);
  hook('PostToolUse', { session_id: 'c' }, now + 4);
  assert.equal(store.snapshot(now + 4).project, 'second');
  // 끝난 세션은 세지 않고, 모두 끝나면 숫자가 사라진다.
  hook('Stop', { session_id: 'b' }, now + 5);
  assert.deepEqual([store.snapshot(now + 5).project, store.snapshot(now + 5).others], ['third', 0]);
  hook('Stop', { session_id: 'c' }, now + 6);
  assert.equal(store.snapshot(now + 6).others, 0);
  assert.deepEqual([store.snapshot(now + 11 * 1000).project, store.snapshot(now + 11 * 1000).others], ['first', 0]);
  for (const session_id of ['a', 'b', 'c']) hook('SessionEnd', { session_id });
  assert.equal(store.snapshot(now + 3).others, 0);
});

test('사용량 mod의 조회는 쉬는 세션을 작업 중으로 바꾸지 않는다', () => {
  hook('Stop', {}, now);
  hook('PostToolUse', { tool_name: 'mcp__ccd_session_mgmt__get_usage' }, now + 1);
  assert.equal(store.snapshot(now + 1).state, 'done');
  hook('PostToolUse', { tool_name: 'Bash' }, now + 2);
  assert.equal(store.snapshot(now + 2).state, 'working');
  hook('SessionEnd');
});

test('클라우드 세션은 이 컴퓨터에서 일하는 세션이 없을 때 따로, 있으면 함께 보여준다', () => {
  const view = (at) => { const { state, project, others } = store.snapshot(at); return [state, project, others]; };
  store.recordCloud({ cloud: [{ id: 'x', name: 'Cloud A' }, { id: 'y', name: 'Cloud B' }] }, now);
  assert.deepEqual(view(now), ['cloud', 'Cloud A', 1]);
  hook('UserPromptSubmit', { cwd: '/x/local' }, now + 1);
  assert.deepEqual(view(now + 1), ['both', 'local', 2]);
  // 목록 조회는 쉬는 세션을 깨우지 않는다.
  hook('Stop', {}, now + 2);
  hook('PostToolUse', { tool_name: 'ListAgents' }, now + 3);
  assert.deepEqual(view(now + 3), ['done', 'Cloud A', 1]);
  assert.deepEqual(view(now + 11 * 1000), ['cloud', 'Cloud A', 1]);
  // 앱이 꺼져 소식이 끊기면 사라진다.
  assert.equal(store.snapshot(now + 4 * 60 * 1000).state, 'idle');
  store.recordCloud({ cloud: [] }, now + 4);
  assert.equal(store.snapshot(now + 4).state, 'done');
  hook('SessionEnd');
});

test('하위 폴더와 워크트리에서도 리포지토리 이름을 쓴다', () => {
  const name = (cwd, extra) => {
    hook('SessionStart', { cwd, ...extra });
    const { project } = store.snapshot(now);
    hook('SessionEnd');
    return project;
  };
  const repo = path.join(root, 'my-repo');
  fs.mkdirSync(path.join(repo, 'packages', 'src'), { recursive: true });
  fs.mkdirSync(path.join(repo, '.git'));
  assert.equal(name(path.join(repo, 'packages', 'src')), 'my-repo');
  const tree = path.join(root, 'trees', 'feature');
  fs.mkdirSync(tree, { recursive: true });
  fs.writeFileSync(path.join(tree, '.git'), `gitdir: ${path.join(repo, '.git', 'worktrees', 'feature')}\n`);
  assert.equal(name(tree), 'my-repo');
  assert.equal(name('/x/plain/src', { project_dir: '/x/plain' }), 'plain');
});

test('세션의 폴더를 바꾸면 이름도 바뀌고, 임시 폴더 이름은 보여주지 않는다', () => {
  const at = (project_dir, cwd, extra) => {
    hook('PostToolUse', { project_dir, cwd, ...extra });
    return store.snapshot(now).project;
  };
  const scratch = path.join(root, 'scratch-workspaces', 'id', 'scratch-2026-12-24-b84310');
  const chosen = path.join(root, 'chosen');
  const other = path.join(root, 'other');
  assert.equal(at(scratch, scratch), '');
  assert.equal(at(scratch, chosen), 'chosen');
  assert.equal(at(scratch, other, { agent_id: 'bg' }), 'chosen');
  hook('SessionEnd');
  assert.equal(at(chosen, path.join(chosen, 'src')), 'chosen');
  assert.equal(at(chosen, other), 'other');
  assert.equal(at(chosen, chosen), 'chosen');
  hook('SessionEnd');
});

test('오래된 세션의 사용량이 최신 값을 덮지 않는다', () => {
  const reset = now / 1000 + 3600;
  assert.equal(store.snapshot(now).fiveHour, null);
  store.recordUsage(limits(40, reset), now);
  store.recordUsage(limits(10, reset), now);
  store.recordUsage({}, now);
  assert.equal(store.snapshot(now).fiveHour.used, 40);
  assert.deepEqual(store.snapshot(now + 3601000).fiveHour, { used: 0, resetsAt: null });
  store.recordUsage(limits(3, reset + 18000), now + 3601000);
  assert.equal(store.snapshot(now + 3601000).fiveHour.used, 3);
});

test('오류는 풀릴 때까지, 한도는 초기화될 때까지 남는다', () => {
  const at = now + 1e9;
  const state = (ms) => store.snapshot(at + ms).state;
  store.recordUsage(limits(100, (at + 3 * 3600e3) / 1000), at);
  hook('StopFailure', { error: 'rate_limit' }, at);
  assert.equal(state(2 * 3600e3), 'limit');
  assert.equal(state(3 * 3600e3 + 1), 'idle');
  hook('StopFailure', { error: 'server_error' }, at);
  assert.equal(state(60e3), 'error');
  hook('UserPromptSubmit', { session_id: 'b' }, at + 1000);
  assert.equal(state(1000), 'working');
  hook('Stop', { session_id: 'b' }, at + 2000);
  assert.equal(state(2000), 'done');
  assert.equal(state(60e3), 'idle');
  hook('SessionEnd', { session_id: 'b' });
  assert.equal(state(60e3), 'idle');
  hook('SessionEnd');
});

test('설치는 기존 설정을 보존하고, 해제하면 원래대로 돌아온다', () => {
  const p = path.join(process.env.CLAUDE_CONFIG_DIR, 'settings.json');
  const original = {
    model: 'x',
    statusLine: { type: 'command', command: 'cat >/dev/null; echo mine', padding: 1 },
    hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo hi' }] }] },
  };
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(original));
  run('setup.js', 'install');
  run('setup.js', 'install');
  const s = JSON.parse(fs.readFileSync(p));
  assert.equal(s.hooks.Stop.length, 2);
  assert.equal(s.statusLine.padding, 1);
  // 등록된 명령을 Claude Code처럼 그대로 실행해 본다.
  const { command, args } = s.hooks.Stop[1].hooks[0];
  execFileSync(command, args, { input: JSON.stringify({ session_id: 'z', cwd: '/x/한글 이름', hook_event_name: 'Stop' }) });
  assert.equal(store.snapshot().project, '한글 이름');
  store.recordHook({ session_id: 'z', hook_event_name: 'SessionEnd' });
  const shell = process.platform !== 'win32' ? ['/bin/sh', '-c'] : gitBash() ? [gitBash(), '-c'] : ['powershell.exe', '-NoProfile', '-Command'];
  const line = execFileSync(shell[0], [...shell.slice(1), s.statusLine.command], { input: '{}', encoding: 'utf8' });
  assert.equal(line.trim(), 'mine');
  // mod가 부르는 명령은 사용량만 기록하고 아무것도 출력하지 않는다.
  assert.equal(s.enabledPlugins['logling-usage@logling'], true);
  const hooks = path.join(s.extraKnownMarketplaces.logling.source.path, 'logling-usage/hooks');
  assert.ok(fs.existsSync(path.join(hooks, 'register.js')));
  const [cmd, ...rest] = JSON.parse(fs.readFileSync(path.join(hooks, 'launcher.js'), 'utf8').match(/\[.*\]/)[0]);
  const soon = Math.floor(Date.now() / 1000) + 1e9;
  assert.equal(execFileSync(cmd, rest, { input: JSON.stringify(limits(55, soon)), encoding: 'utf8' }), '');
  assert.equal(store.snapshot().fiveHour.used, 55);
  assert.equal(needsUpgrade(), false);
  const older = { ...s };
  delete older.enabledPlugins;
  fs.writeFileSync(p, JSON.stringify(older));
  assert.equal(needsUpgrade(), true);
  run('setup.js', 'install');
  assert.deepEqual(JSON.parse(fs.readFileSync(p)), s);
  // PermissionDenied 훅이 없던 버전. 직접 끈 mod는 그대로 꺼 둔다.
  const off = structuredClone(s);
  off.enabledPlugins['logling-usage@logling'] = false;
  const before = structuredClone(off);
  delete before.hooks.PermissionDenied;
  fs.writeFileSync(p, JSON.stringify(before));
  assert.equal(needsUpgrade(), true);
  run('setup.js', 'install');
  assert.deepEqual(JSON.parse(fs.readFileSync(p)), off);
  assert.equal(needsUpgrade(), false);
  run('setup.js', 'uninstall');
  assert.deepEqual(JSON.parse(fs.readFileSync(p)), original);
});

test('깨진 settings.json은 건드리지 않는다', () => {
  const p = path.join(process.env.CLAUDE_CONFIG_DIR, 'settings.json');
  fs.writeFileSync(p, '{oops');
  assert.throws(() => run('setup.js', 'install'));
  assert.equal(fs.readFileSync(p, 'utf8'), '{oops');
});

test('잘못된 입력에도 리포터는 실패하지 않는다', () => {
  run('reporter.js', 'hook', 'not json');
});

test('한국어와 영어 문구가 빠짐없이 짝을 이룬다', () => {
  const { ko, en } = require('../ui/strings');
  assert.deepEqual(Object.keys(en), Object.keys(ko));
  assert.deepEqual(Object.keys(en.state), Object.keys(ko.state));
  for (const key of Object.keys(ko)) assert.equal(typeof en[key], typeof ko[key], key);
  // msi 제어 이벤트의 값은 255자까지다.
  for (const [id, [a, b]] of Object.entries(require('../build/msi').TEXT)) assert.ok(a && b && a.length < 240 && b.length < 240, id);
});

test('모든 스킨에 움직이는 부분이 빠짐없이 있다', () => {
  const dir = path.join(__dirname, '../skins');
  for (const f of fs.readdirSync(dir)) {
    const svg = fs.readFileSync(path.join(dir, f), 'utf8');
    for (const part of ['data-name="', 'class="body"', 'class="stone"', 'leg a', 'leg b', 'class="arms"', 'class="eyes"', 'class="dizzy"'])
      assert.ok(svg.includes(part), `${f}: ${part}`);
  }
});

test('상태 글자가 장면 그림의 스타일을 물려받지 않는다', () => {
  const html = fs.readFileSync(path.join(__dirname, '../ui/index.html'), 'utf8');
  const used = new Set([...html.matchAll(/class="([^"]*)"/g)].flatMap((m) => m[1].split(' ')));
  assert.deepEqual(Object.keys(require('../ui/strings').ko.state).filter((s) => used.has(s)), []);
});

test('msi 업데이트에 지금 설정과 설치 위치를 넘긴다', () => {
  const { msiArgs } = require('../lib/update');
  const old = process.env.LOCALAPPDATA;
  process.env.LOCALAPPDATA = path.join(root, 'local');
  try {
    const mine = msiArgs('a b.msi', path.join(root, 'local/Programs/Logling/Logling.exe'), { language: 'ko', gpu: false, connected: true });
    assert.deepEqual(mine, ['/i', '"a b.msi"', 'LOGLINGUPDATE="1"', 'LOGLINGLANG="ko"', 'LOGLINGGPU=""', 'LOGLINGCONNECT="1"', 'LOGLINGLINKED="1"']);
    const dir = path.join(root, 'Program Files', 'Logling');
    const all = msiArgs('a.msi', path.join(dir, 'Logling.exe'), { language: 'en', gpu: true, connected: false });
    assert.deepEqual(all.slice(4), ['LOGLINGGPU="1"', 'LOGLINGCONNECT=""', 'LOGLINGLINKED=""', 'ALLUSERS="1"', `APPLICATIONFOLDER="${dir}"`]);
  } finally {
    if (old === undefined) delete process.env.LOCALAPPDATA; else process.env.LOCALAPPDATA = old;
  }
});

test('업데이트: 새 버전만 알리고, 원본과 다른 파일은 버린다', async () => {
  const update = require('../lib/update');
  assert.ok(update.isNewer('v0.10.0', '0.9.9'));
  assert.ok(!update.isNewer('v0.1.0', '0.1.0'));
  assert.ok(!update.isNewer('0.1.0', '0.2.0'));

  const data = Buffer.from('installer');
  const digest = `sha256:${require('crypto').createHash('sha256').update(data).digest('hex')}`;
  const asset = { name: 'logling-win-x64.exe', size: data.length, digest, browser_download_url: 'https://example.com/x' };
  const release = async () => Response.json({ tag_name: 'v0.2.0', assets: [asset] });
  assert.deepEqual(await update.check(release, '0.1.0', asset.name), { version: '0.2.0', asset });
  assert.equal(await update.check(release, '0.2.0', asset.name), null);
  assert.equal(await update.check(async () => new Response('', { status: 404 }), '0.1.0', null), null);
  await assert.rejects(update.check(async () => new Response('', { status: 500 }), '0.1.0', null));

  const body = async () => new Response(data);
  const seen = [];
  const file = await update.download(body, asset, (p) => seen.push(p));
  assert.deepEqual(fs.readFileSync(file), data);
  assert.equal(seen.at(-1), 100);
  fs.rmSync(path.dirname(file), { recursive: true });
  await assert.rejects(update.download(body, { ...asset, digest: 'sha256:0' }, () => {}), /원본과 다릅니다/);
  await assert.rejects(update.download(body, { ...asset, digest: null }, () => {}), /원본과 다릅니다/);
});
