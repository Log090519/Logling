'use strict';
// Claude Code의 settings.json에 훅과 상태줄을 등록/해제한다. 기존 설정은 보존한다.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');
const store = require('./store');
const { t } = require('./i18n');

const win = process.platform === 'win32';
const legacyReporter = path.join(__dirname, '../bin/reporter.js').replace(/\\/g, '/');
const settingsPath = () =>
  path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'settings.json');
// Claude Code가 부르는 실행 파일. 앱을 업데이트하거나 옮겨도 settings.json은 그대로 두기 위해 한 겹 거친다.
const launcher = () => store.file(win ? 'report.cmd' : 'report').replace(/\\/g, '/');

// 데스크톱 앱은 상태줄을 실행하지 않아, 사용량을 대신 넘겨주는 mod를 함께 등록한다.
const MARKETPLACE = 'logling';
const PLUGIN = `logling-usage@${MARKETPLACE}`;
const modDir = () => store.file('mod');

const EVENTS = [
  'SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PermissionRequest', 'PermissionDenied', 'PostToolUse',
  'PostToolUseFailure', 'Stop', 'StopFailure', 'Interrupt', 'SessionEnd',
];

// Interrupt 훅은 2.1.335부터 있다. 버전을 알 수 없으면 최신으로 가정한다.
function supportsInterrupt() {
  try {
    const out = execSync('claude --version', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10000, windowsHide: true });
    const [a, b, c] = out.match(/(\d+)\.(\d+)\.(\d+)/).slice(1).map(Number);
    return a * 1e8 + b * 1e4 + c >= 2 * 1e8 + 1 * 1e4 + 335;
  } catch {
    return true;
  }
}

// Claude Code와 같은 규칙: Windows에서는 Git Bash가 있으면 그것, 없으면 PowerShell.
function gitBash() {
  return [process.env.CLAUDE_CODE_GIT_BASH_PATH, 'C:\\Program Files\\Git\\bin\\bash.exe'].find((p) => p && fs.existsSync(p));
}

const isOurHook = (h) => [h.command, ...(h.args || [])].some((v) => v === launcher() || v === legacyReporter);
const isOurStatusLine = (s) => [launcher(), legacyReporter].some((p) => s?.command?.includes(p));

// 설치된 앱의 실행 파일을 Node처럼 써서 Node.js가 없어도 동작한다. 앱이 지워졌으면 조용히 끝난다.
function writeLauncher() {
  const exe = process.execPath;
  const script = path.join(__dirname, '../bin/reporter.js');
  const text = win
    ? `@echo off\r\nchcp 65001 >nul\r\nif not exist "${exe}" exit /b 0\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${exe}" "${script}" %*\r\n`
    : `#!/bin/sh\n[ -x '${exe}' ] || exit 0\nELECTRON_RUN_AS_NODE=1 exec '${exe}' '${script}' "$@"\n`;
  fs.mkdirSync(path.dirname(launcher()), { recursive: true });
  fs.writeFileSync(launcher(), text, { mode: 0o755 });
}

// 앱을 업데이트하거나 옮겨도 settings.json의 경로가 유지되도록 상태 폴더에 복사한다.
// 설치된 원본은 읽기 전용일 수 있어 권한까지 복사하는 cpSync 대신 내용만 쓴다.
function writeMod() {
  const source = path.join(__dirname, '../mod');
  for (const entry of fs.readdirSync(source, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const from = path.join(entry.parentPath, entry.name);
    const to = path.join(modDir(), path.relative(source, from));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, fs.readFileSync(from));
  }
  const command = win ? ['cmd.exe', '/d', '/c', launcher(), 'usage'] : [launcher(), 'usage'];
  fs.writeFileSync(path.join(modDir(), 'logling-usage/hooks/launcher.js'), `export const command = ${JSON.stringify(command)};\n`);
}

// Claude Code가 부르는 파일들을 지금 실행 중인 앱에 맞춘다.
function refresh() {
  writeLauncher();
  writeMod();
}

function hookCommand() {
  const base = { type: 'command', timeout: 5 };
  // .cmd는 직접 실행할 수 없어 cmd.exe를 거친다.
  return win ? { ...base, command: 'cmd.exe', args: ['/d', '/c', launcher(), 'hook'] } : { ...base, command: launcher(), args: ['hook'] };
}

function statusLineCommand() {
  return `${win && !gitBash() ? '& ' : ''}"${launcher()}" statusline`;
}

function readSettings() {
  if (!fs.existsSync(settingsPath())) return {};
  try {
    return JSON.parse(fs.readFileSync(settingsPath(), 'utf8').replace(/^\uFEFF/, ''));
  } catch (e) {
    throw new Error(t('unreadable', settingsPath(), e.message));
  }
}

function removeOurs(settings) {
  for (const [event, groups] of Object.entries(settings.hooks || {})) {
    const kept = groups
      .map((g) => ({ ...g, hooks: (g.hooks || []).filter((h) => !isOurHook(h)) }))
      .filter((g, i) => g.hooks.length || !(groups[i].hooks || []).length);
    if (kept.length) settings.hooks[event] = kept;
    else delete settings.hooks[event];
  }
  delete settings.enabledPlugins?.[PLUGIN];
  delete settings.extraKnownMarketplaces?.[MARKETPLACE];
  for (const key of ['hooks', 'enabledPlugins', 'extraKnownMarketplaces']) {
    if (settings[key] && !Object.keys(settings[key]).length) delete settings[key];
  }
}

function save(settings, config) {
  const file = settingsPath();
  if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.widget-backup`);
  store.write(store.file('config.json'), config);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(settings, null, 2) + '\n');
}

function connect() {
  // macOS는 다운로드 폴더에서 바로 연 앱을 임시 위치에서 실행한다.
  if (process.execPath.includes('/AppTranslocation/')) throw new Error(t('moveApp'));
  const settings = readSettings();
  const config = store.read(store.file('config.json')) || {};
  const modOff = settings.enabledPlugins?.[PLUGIN] === false; // 사용자가 직접 끈 mod는 다시 켜지 않는다.
  removeOurs(settings);
  settings.hooks ||= {};
  for (const event of EVENTS) {
    if (event === 'Interrupt' && !supportsInterrupt()) continue;
    const group = { hooks: [hookCommand()] };
    if (event === 'PreToolUse') group.matcher = 'AskUserQuestion|ExitPlanMode';
    (settings.hooks[event] ||= []).push(group);
  }
  if (!isOurStatusLine(settings.statusLine)) config.previousStatusLine = settings.statusLine || null;
  settings.statusLine = { ...settings.statusLine, type: 'command', command: statusLineCommand() };
  (settings.extraKnownMarketplaces ||= {})[MARKETPLACE] = { source: { source: 'directory', path: modDir() } };
  (settings.enabledPlugins ||= {})[PLUGIN] = !modOff;
  refresh();
  save(settings, config);
}

function disconnect() {
  const settings = readSettings();
  const config = store.read(store.file('config.json')) || {};
  removeOurs(settings);
  if (isOurStatusLine(settings.statusLine)) {
    if (config.previousStatusLine) settings.statusLine = config.previousStatusLine;
    else delete settings.statusLine;
  }
  delete config.previousStatusLine;
  save(settings, config);
}

function isConnected() {
  try {
    return isOurStatusLine(readSettings().statusLine);
  } catch {
    return false;
  }
}

// 지금 쓰는 mod나 훅이 없던 버전에서 연결했는지
function needsUpgrade() {
  if (!isConnected()) return false;
  const { enabledPlugins = {}, hooks = {} } = readSettings();
  return !(PLUGIN in enabledPlugins) || !hooks.PermissionDenied?.some((g) => g.hooks?.some(isOurHook));
}

module.exports = { connect, disconnect, isConnected, needsUpgrade, refresh, gitBash, settingsPath };
