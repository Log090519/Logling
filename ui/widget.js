'use strict';
const $ = (id) => document.getElementById(id);
let T = STRINGS.ko;

// 한도 바는 20칸이고, 5%를 다 쓸 때마다 한 칸이 켜진다.
const CELLS = 20;
$('bar').append(...Array.from({ length: CELLS }, () => document.createElement('i')));

function duration(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const parts = [Math.floor(s / 86400), Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60, s % 60].map((n, i) => [n, T.units[i]]);
  while (parts.length > 1 && !parts[0][0]) parts.shift();
  return parts.map(([n, unit]) => n + unit).join(' ');
}

// 값이 그대로면 DOM을 건드리지 않아 불필요하게 다시 그리지 않는다.
function text(id, value) {
  if ($(id).textContent !== value) $(id).textContent = value;
}

// 캐릭터는 있던 자리에서 평소 걸음 속도로 걸어간 뒤 각 상태의 동작을 시작한다.
const WALK_SPEED = 52; // carry 애니메이션과 같은 속도(px/초)
const WALK_TO = { waiting: 205, error: 192, background: 192, limit: 161, idle: 112 };
function prepareWalk(state) {
  const from = new DOMMatrix(getComputedStyle($('runner')).transform).m41;
  // 확인 필요, 오류, 백그라운드는 이미 폴더에 더 가까우면 되돌아가지 않는다.
  const target = ['waiting', 'error', 'background'].includes(state) ? Math.max(from, WALK_TO[state]) : WALK_TO[state];
  const style = document.body.style;
  style.setProperty('--from', `${from}px`);
  style.setProperty('--target', `${target}px`);
  style.setProperty('--face', target < from ? -1 : 1);
  style.setProperty('--run', `${Math.abs(target - from) / WALK_SPEED}s`);
}

function show(state) {
  if (WALK_TO[state]) prepareWalk(state);
  document.body.dataset.state = state;
}

// 오류, 한도, 백그라운드에서 벗어날 때는 먼저 빠져나오는 장면을 보여준다. [장면, 길이(ms)]
const LEAVE = { error: ['rescue', 3800], limit: ['thaw', 800], background: ['climb', 2600] };
let wanted;
let leaving = false;
function setState(state) {
  wanted = state;
  const current = document.body.dataset.state;
  if (leaving || state === current) return;
  if (!LEAVE[current]) return show(state);
  const [scene, ms] = LEAVE[current];
  leaving = true;
  show(scene);
  setTimeout(() => {
    leaving = false;
    show(wanted);
  }, ms);
}

function translate(language) {
  if (document.documentElement.lang === language) return;
  document.documentElement.lang = language;
  T = STRINGS[language];
  for (const el of document.querySelectorAll('[data-text]')) el.textContent = T[el.dataset.text];
  for (const el of document.querySelectorAll('[data-label]')) {
    el.setAttribute('aria-label', T[el.dataset.label]);
    if (el.matches('button')) el.title = T[el.dataset.label];
  }
}

function render(data) {
  translate(data.language);
  setState(data.state);
  text('name', data.project || 'Claude Code');
  text('others', data.others ? T.others(data.others) : '');
  text('status', T.state[data.state]);
  $('status').className = data.state;
  text('window', T[data.window]);

  const usage = data[data.window];
  const used = usage ? Math.min(100, Math.max(0, usage.used)) : 0;
  text('percent', usage ? `${Math.round(used)}%` : '--%');
  const filled = Math.floor(used / (100 / CELLS));
  [...$('bar').children].forEach((cell, i) => cell.classList.toggle('on', i < filled));
  $('bar').className = used >= 90 ? 'full' : used >= 70 ? 'warn' : '';
  $('bar').setAttribute('aria-valuenow', Math.round(used));
  text('time', !usage ? T.waitingUsage
    : usage.resetsAt ? T.resetIn(duration(usage.resetsAt - Date.now())) : T.wasReset);
}

function setSkin(svg) {
  const skin = new DOMParser().parseFromString(svg, 'image/svg+xml');
  for (const [id, part] of [['character', '.body'], ['stone-body', '.stone']]) {
    $(id).replaceChildren(...document.importNode(skin.querySelector(part), true).children);
  }
}

function toggleInfo() {
  $('info').hidden = !$('info').hidden;
  if (!$('info').hidden) widget.send('info');
}

$('do-info').onclick = toggleInfo;
for (const name of ['minimize', 'close', 'update', 'homepage']) $(`do-${name}`).onclick = () => widget.send(name);

let press;
addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || e.target.closest('button')) return;
  press = { x: e.screenX, y: e.screenY, moved: false };
  document.body.setPointerCapture(e.pointerId);
  widget.send('drag-start');
});
addEventListener('pointermove', (e) => {
  if (press && Math.hypot(e.screenX - press.x, e.screenY - press.y) > 4) press.moved = true;
});
addEventListener('pointerup', () => {
  if (!press) return;
  widget.send('drag-end');
  if (!press.moved) $('info').hidden ? widget.send('toggle') : toggleInfo();
  press = null;
});
addEventListener('pointercancel', () => {
  press = null;
  widget.send('drag-end');
});
addEventListener('contextmenu', () => widget.send('menu'));

widget.onUpdate(({ version, status, action }) => {
  text('version', `v${version}`);
  text('update', status);
  text('do-update', action || '');
  $('do-update').hidden = !action;
});
widget.onSkin(setSkin);
widget.onSnapshot(render);
