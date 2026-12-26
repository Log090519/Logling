'use strict';
const { app, BrowserWindow, Menu, dialog, ipcMain, net, screen, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const store = require('./lib/store');
const claude = require('./lib/connect');
const updater = require('./lib/update');
const { t, language, setLanguage } = require('./lib/i18n');

const WIDTH = 340;
const HEIGHT = 188;
const TOP = 28; // 창을 옮기는 위쪽 줄의 높이. widget.css의 #top과 맞춘다.
const prefsPath = store.file('widget.json');
const prefs = { scale: 1, onTop: true, window: 'fiveHour', skin: 'log', ...store.read(prefsPath) };

// msi 설치 마법사가 앱을 켤 때 고른 답을 넘긴다: --language=ko --connect=1 --gpu=1 (체크를 끄면 --connect= 처럼 빈 값)
const INSTALLER_ARG = /^--(language|connect|gpu)=(.*)$/;
const installer = Object.fromEntries(process.argv.map((a) => a.match(INSTALLER_ARG)?.slice(1)).filter(Boolean));

if (installer.gpu !== undefined) prefs.gpu = !!installer.gpu;
// 앱이 준비되기 전에만 끌 수 있어서, 바꾸면 다시 시작해야 한다.
if (prefs.gpu === false) app.disableHardwareAcceleration();

let win;
let settings; // 설정 창. 닫혀 있으면 undefined
let drag;
let passing = false; // 클릭을 뒤에 있는 프로그램으로 넘기는 중

function savePrefs() {
  try {
    store.write(prefsPath, prefs);
  } catch (e) {
    console.error('설정을 저장하지 못했습니다:', e.message);
  }
}

function bounds() {
  const width = Math.round(WIDTH * prefs.scale);
  const height = Math.round(HEIGHT * prefs.scale);
  const area = screen.getPrimaryDisplay().workArea;
  let { x, y } = prefs;
  // 모니터가 분리되면 저장된 위치가 화면 밖일 수 있다.
  const visible = screen.getAllDisplays().some(({ workArea: a }) =>
    x + width / 2 > a.x && x + width / 2 < a.x + a.width && y + height / 2 > a.y && y + height / 2 < a.y + a.height);
  if (!visible) {
    x = area.x + area.width - width - 24;
    y = area.y + area.height - height - 24;
  }
  return { x: Math.round(x), y: Math.round(y), width, height };
}

const send = () => win && !win.isDestroyed() && win.webContents.send('snapshot', { ...store.snapshot(), window: prefs.window, language: language() });

// 기본 스킨에 더해, 상태 폴더의 skins에 직접 넣은 SVG도 고를 수 있다.
const userSkins = store.file('skins');
function skins() {
  const found = [];
  for (const dir of [path.join(__dirname, 'skins'), userSkins]) {
    let files = [];
    try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.svg')); } catch {}
    for (const f of files) {
      const id = path.basename(f, '.svg');
      const svg = fs.readFileSync(path.join(dir, f), 'utf8');
      if (found.some((s) => s.id === id) || !/class="body"/.test(svg) || !/class="stone"/.test(svg)) continue;
      found.push({ id, svg, name: (svg.match(`data-name-${language()}="([^"]*)"`) || svg.match(/data-name="([^"]*)"/))?.[1] || id });
    }
  }
  return found;
}

function sendSkin() {
  const all = skins();
  const skin = all.find((s) => s.id === prefs.skin) || all.find((s) => s.id === 'log');
  prefs.skin = skin.id;
  win.webContents.send('skin', skin.svg);
}

function set(change) {
  Object.assign(prefs, change);
  savePrefs();
  if ('language' in change) setLanguage(prefs.language);
  if ('skin' in change) sendSkin();
  win.setAlwaysOnTop(prefs.onTop);
  settings?.setAlwaysOnTop(prefs.onTop);
  win.setBounds(bounds());
  win.webContents.setZoomFactor(prefs.scale);
  send();
  sendSettings();
}

// Linux에서는 자동 실행을 지원하지 않는다.
const hasLogin = process.platform !== 'linux';
const loginItem = () => ({ path: process.execPath, args: app.isPackaged ? [] : [app.getAppPath()] });
const opensAtLogin = () => app.getLoginItemSettings(loginItem()).openAtLogin;
function setOpenAtLogin(openAtLogin) {
  app.setLoginItemSettings({ ...loginItem(), openAtLogin });
  sendSettings();
}

function sendSettings() {
  if (!settings) return;
  const { status, action } = updateView;
  settings.webContents.send('settings', {
    language: language(),
    skins: skins().map(({ id, name }) => ({ id, name })),
    values: {
      window: prefs.window, scale: prefs.scale, skin: prefs.skin, language: language(),
      onTop: prefs.onTop, clickThrough: prefs.clickThrough, gpu: prefs.gpu !== false, openAtLogin: hasLogin ? opensAtLogin() : undefined,
      connected: claude.isConnected(),
    },
    update: { version: app.getVersion(), status: status ? t(...status) : '', action: action && t(action) },
  });
}

// 설정 창에서 바꾼 값을 적용한다.
const change = {
  window: (value) => set({ window: value }),
  scale: (value) => set({ scale: Number(value) }),
  skin: (value) => set({ skin: value }),
  language: (value) => set({ language: value }),
  onTop: (value) => set({ onTop: value }),
  clickThrough: (value) => set({ clickThrough: value }),
  gpu: setGpu,
  openAtLogin: setOpenAtLogin,
  connected: (value) => link(value ? 'connect' : 'disconnect'),
};

function openSettings() {
  if (settings) {
    if (settings.isMinimized()) settings.restore();
    return settings.focus();
  }
  const { workArea } = screen.getDisplayMatching(win.getBounds());
  const width = Math.min(480, workArea.width);
  const height = Math.min(660, workArea.height - 40); // 제목 표시줄 자리를 남긴다.
  settings = new BrowserWindow({
    width, height, useContentSize: true,
    x: Math.round(workArea.x + (workArea.width - width) / 2), y: Math.round(workArea.y + (workArea.height - height) / 2),
    minWidth: 400, minHeight: 320, maximizable: false, fullscreenable: false, show: false,
    alwaysOnTop: prefs.onTop, title: t('settingsTitle'), backgroundColor: '#161619',
    // 확대 비율은 같은 세션의 file:// 화면끼리 공유되므로, 위젯 크기가 옮지 않게 세션을 나눈다.
    webPreferences: { preload: path.join(__dirname, 'preload.js'), partition: 'settings' },
  });
  if (process.platform !== 'darwin') settings.removeMenu();
  settings.on('closed', () => { settings = undefined; });
  settings.on('focus', sendSettings); // 그사이 다른 곳에서 바뀌었을 수 있다.
  settings.once('ready-to-show', () => settings?.show());
  settings.webContents.on('did-finish-load', () => {
    sendSettings();
    checkUpdate();
  });
  settings.loadFile('ui/settings.html');
}

function showMenu() {
  const radio = (label, key, value) => ({ label, type: 'radio', checked: prefs[key] === value, click: () => set({ [key]: value }) });
  const items = [
    radio(t('menuFiveHour'), 'window', 'fiveHour'),
    radio(t('menuSevenDay'), 'window', 'sevenDay'),
    { type: 'separator' },
    { label: t('size'), submenu: [radio(t('small'), 'scale', 0.75), radio(t('medium'), 'scale', 1), radio(t('large'), 'scale', 1.5)] },
    { label: t('character'), submenu: skins().map((s) => radio(s.name, 'skin', s.id)) },
    { label: '언어 / Language', submenu: [radio('한국어', 'language', 'ko'), radio('English', 'language', 'en')] },
    { label: t('onTop'), type: 'checkbox', checked: prefs.onTop, click: () => set({ onTop: !prefs.onTop }) },
    { label: t('clickThrough'), type: 'checkbox', checked: !!prefs.clickThrough, click: () => set({ clickThrough: !prefs.clickThrough }) },
    { label: t('gpuMenu'), type: 'checkbox', checked: prefs.gpu !== false, click: () => setGpu(prefs.gpu === false) },
  ];
  if (hasLogin) {
    const openAtLogin = opensAtLogin();
    items.push({
      label: t('openAtLogin'), type: 'checkbox', checked: openAtLogin,
      click: () => setOpenAtLogin(!openAtLogin),
    });
  }
  items.push({ type: 'separator' }, claude.isConnected()
    ? { label: t('disconnectMenu'), click: () => link('disconnect') }
    : { label: t('connectMenu'), click: () => link('connect') });
  items.push({ label: t('settingsMenu'), click: openSettings });
  items.push({ label: t('quit'), click: () => app.quit() });
  Menu.buildFromTemplate(items).popup({ window: win });
}

function link(action, message) {
  const owner = settings || win;
  try {
    claude[action]();
    const done = action === 'connect' ? 'connected' : 'disconnected';
    dialog.showMessageBox(owner, { message: message || t(done), detail: t(`${done}Detail`) });
  } catch (e) {
    dialog.showMessageBox(owner, { type: 'error', message: t('linkFailed'), detail: e.message });
  }
  sendSettings();
}

// 다시 시작해야 하면 true
function setGpu(gpu) {
  const changed = gpu !== (prefs.gpu !== false);
  prefs.gpu = gpu;
  savePrefs();
  if (changed) {
    // 설치 마법사의 답이 남아 있으면 방금 바꾼 설정을 덮어쓴다.
    app.relaunch({ args: process.argv.slice(1).filter((a) => !INSTALLER_ARG.test(a)) });
    app.quit();
  }
  return changed;
}

// msi 마법사 말고는 물어볼 설치 화면이 없어 처음 켤 때 묻는다. 이미 쓰던 사람에게는 묻지 않는다.
async function firstRun() {
  if (prefs.gpu === undefined && !prefs.asked) {
    const { response } = await dialog.showMessageBox(win, {
      type: 'question', buttons: [t('gpuOn'), t('gpuOff')], defaultId: 0, cancelId: 0,
      message: t('askGpu'), detail: t('askGpuDetail'),
    });
    if (setGpu(response === 0)) return;
  }
  offerConnect();
}

// 남의 설정 파일을 바꾸는 일이므로 처음 한 번 물어본다. 나중에 설정이나 우클릭 메뉴에서도 할 수 있다.
async function offerConnect() {
  // 설치 마법사에서 이미 답했으면 다시 묻지 않는다.
  if (installer.connect !== undefined && !prefs.asked) {
    prefs.asked = true;
    savePrefs();
  }
  if (installer.connect && !claude.isConnected()) return link('connect');
  if (claude.needsUpgrade()) return link('connect', t('upgraded'));
  if (claude.isConnected()) return claude.refresh(); // 앱이 업데이트되거나 옮겨졌을 수 있다.
  if (prefs.asked) return;
  prefs.asked = true;
  savePrefs();
  const { response } = await dialog.showMessageBox(win, {
    type: 'question', buttons: [t('connect'), t('later')], defaultId: 0, cancelId: 1,
    message: t('askConnect'),
    detail: t('askConnectDetail', claude.settingsPath()),
  });
  if (response === 0) link('connect');
}

// 설정 창에 업데이트 상태를 보여준다. status는 [문구 이름, ...값], action은 버튼 문구 이름이며 없으면 버튼을 숨긴다.
// 언어를 바꾸거나 창을 다시 열어도 이어서 보이도록 문구가 아닌 이름으로 기억한다.
let updateView = {};
function showUpdate(status, action) {
  updateView = { status, action };
  sendSettings();
}
let update;
let updating = false;

// 설정 창을 열 때만 확인한다. 그 외에는 네트워크를 쓰지 않는다.
async function checkUpdate() {
  if (updating) return;
  showUpdate(['checking']);
  try {
    update = await updater.check(net.fetch, app.getVersion(), app.isPackaged && updater.installerName(process.execPath));
    if (update) showUpdate(['newVersion', update.version], update.asset ? 'update' : 'getIt');
    else showUpdate(['latest']);
  } catch {
    showUpdate(['checkFailed'], 'checkAgain');
  }
}

async function runUpdate() {
  if (updating) return;
  if (!update) return checkUpdate();
  if (!update.asset) return shell.openExternal(updater.releasesPage);
  updating = true;
  try {
    let shown;
    const file = await updater.download(net.fetch, update.asset, (percent) => {
      if (percent !== shown) showUpdate(['downloading', shown = percent]);
    });
    showUpdate(['installing']);
    await updater.install(file, process.execPath, { language: language(), gpu: prefs.gpu !== false, connected: claude.isConnected() });
    app.quit();
  } catch (e) {
    showUpdate(['updateFailed', e.message], 'retry');
  }
  updating = false;
}

// 평소에는 작업 표시줄에 없으므로, 최소화한 동안에만 나타나게 해서 다시 꺼낼 수 있게 한다.
function minimize() {
  win.setSkipTaskbar(false);
  win.minimize();
}

function restore() {
  if (win?.isMinimized()) win.restore();
}

// 위쪽 줄은 항상 직접 받아야 창을 옮기고 설정을 다시 바꿀 수 있다.
function passClicks() {
  if (!prefs.clickThrough && !passing) return;
  const p = screen.getCursorScreenPoint();
  const b = win.getBounds();
  const onTop = p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + TOP * prefs.scale;
  const pass = !!prefs.clickThrough && !drag && !onTop;
  if (pass !== passing) win.setIgnoreMouseEvents(passing = pass);
}

function stopDrag() {
  if (!drag) return;
  clearInterval(drag);
  drag = null;
  const [x, y] = win.getPosition();
  Object.assign(prefs, { x, y });
  savePrefs();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', restore);
  app.on('activate', restore);
  app.whenReady().then(() => {
    prefs.language = installer.language || prefs.language || (app.getLocale().startsWith('ko') ? 'ko' : 'en');
    if (Object.keys(installer).length) savePrefs();
    setLanguage(prefs.language);
    win = new BrowserWindow({
      ...bounds(),
      frame: false, transparent: true, resizable: false, maximizable: false, fullscreenable: false,
      hasShadow: false, skipTaskbar: true, alwaysOnTop: prefs.onTop, title: app.getName(),
      webPreferences: { preload: path.join(__dirname, 'preload.js') },
    });
    win.on('page-title-updated', (e) => e.preventDefault());
    win.on('closed', () => app.quit()); // 설정 창만 남지 않게 한다.
    win.on('restore', () => win.setSkipTaskbar(true));
    win.loadFile('ui/index.html');
    win.webContents.on('did-finish-load', () => {
      set({ skin: prefs.skin });
      firstRun();
    });
    setInterval(send, 1000);
    setInterval(passClicks, 50);

    ipcMain.on('menu', showMenu);
    ipcMain.on('minimize', minimize);
    ipcMain.on('close', () => app.quit());
    ipcMain.on('settings', openSettings);
    ipcMain.on('change', (_e, key, value) => Object.hasOwn(change, key) && change[key](value));
    ipcMain.on('update', runUpdate);
    ipcMain.on('homepage', () => shell.openExternal(updater.homepage));
    ipcMain.on('toggle', () => set({ window: prefs.window === 'fiveHour' ? 'sevenDay' : 'fiveHour' }));
    // 위쪽 줄에서 우클릭 메뉴와 버튼도 쓰기 위해 드래그를 직접 처리한다.
    ipcMain.on('drag-start', () => {
      stopDrag();
      const start = screen.getCursorScreenPoint();
      const origin = win.getBounds();
      drag = setInterval(() => {
        const p = screen.getCursorScreenPoint();
        win.setBounds({ ...origin, x: origin.x + p.x - start.x, y: origin.y + p.y - start.y });
      }, 16);
    });
    ipcMain.on('drag-end', stopDrag);
  });
  app.on('window-all-closed', () => app.quit());
}
