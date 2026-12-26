'use strict';
// 한도 바는 20칸이고, 5%를 다 쓸 때마다 한 칸이 켜진다.
const CELLS = 20;
$('bar').append(...Array.from({ length: CELLS }, () => document.createElement('i')));

function duration(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const parts = [Math.floor(s / 86400), Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60, s % 60].map((n, i) => [n, T.units[i]]);
  while (parts.length > 1 && !parts[0][0]) parts.shift();
  if (parts.length === 4) parts.pop(); // 하루 이상 남았으면 초는 줄여, 두 한도와 한 줄에 들어가게 한다.
  return parts.map(([n, unit]) => n + unit).join(' ');
}

// 값이 그대로면 DOM을 건드리지 않아 불필요하게 다시 그리지 않는다.
function text(id, value) {
  if ($(id).textContent !== value) $(id).textContent = value;
}

// 캐릭터는 있던 자리에서 평소 걸음 속도로 걸어간 뒤 각 상태의 동작을 시작한다.
const WALK_SPEED = 52; // carry 애니메이션과 같은 속도(px/초)
const WALK_TO = { waiting: 205, error: 192, background: 192, limit: 161, idle: 112, swap: 212, unswap: 0, join: 112, part: 112 };
function prepareWalk(state) {
  const from = new DOMMatrix(getComputedStyle($('runner')).transform).m41;
  // 확인 필요, 오류, 백그라운드는 이미 폴더에 더 가까우면 되돌아가지 않는다. unswap은 있던 자리에 선다.
  const target = ['waiting', 'error', 'background', 'unswap'].includes(state) ? Math.max(from, WALK_TO[state]) : WALK_TO[state];
  const style = document.body.style;
  style.setProperty('--from', `${from}px`);
  style.setProperty('--target', `${target}px`);
  style.setProperty('--face', target < from ? -1 : 1);
  style.setProperty('--run', `${Math.abs(target - from) / WALK_SPEED}s`);
}

function show(state) {
  if (state in WALK_TO) prepareWalk(state);
  // 앞 장면과 같은 이름의 애니메이션은 이어서 재생되어 이미 끝난 것으로 치므로, 비웠다가 처음부터 시작한다.
  document.body.dataset.state = '';
  document.body.getBoundingClientRect();
  document.body.dataset.state = state;
}

// 들어가거나 벗어날 때 먼저 보여주는 장면. [장면, 길이(ms)]
const ENTER = { cloud: ['swap', 5800], both: ['join', 4400] };
const LEAVE = { error: ['rescue', 3800], limit: ['thaw', 800], background: ['climb', 2600], cloud: ['unswap', 2000], both: ['part', 2000] };
let current = document.body.dataset.state;
let wanted;
let busy = false; // 전환 장면은 끝까지 보여준다.

function play([scene, ms], next) {
  busy = true;
  show(scene);
  const run = parseFloat(document.body.style.getPropertyValue('--run')) * 1000;
  // swap은 폴더 앞까지 걸어간 뒤에 시작하고, join과 part는 걷는 동안 함께 한다.
  if (scene === 'swap') ms += run;
  if (['join', 'part'].includes(scene)) ms = Math.max(ms, run);
  document.body.style.setProperty('--scene', `${ms / 1000}s`);
  setTimeout(() => {
    busy = false;
    next();
    setState(wanted);
  }, ms);
}

function setState(state) {
  wanted = state;
  if (busy || state === current) return;
  const { dataset } = document.body;
  if (LEAVE[current]) {
    if (ENTER[current] && ENTER[state]) dataset.keep = '';
    play(LEAVE[current], () => { current = null; });
  } else if (ENTER[state]) {
    if (!('keep' in dataset)) setDocs(3);
    play(ENTER[state], () => {
      delete dataset.keep;
      document.body.style.removeProperty('--scene');
      current = state;
      carryNext();
    });
  } else {
    delete dataset.keep;
    current = state;
    show(state);
  }
}

// 클라우드 작업 중: 문서를 하나 집어 나르고, 다 떨어지면 크레인을 부른다.
let docs = 0;
function setDocs(n) {
  docs = n;
  [...$('docs').children].forEach((doc, i) => {
    doc.classList.toggle('gone', i >= n);
    doc.classList.toggle('next', i === n - 1);
  });
}
function carryNext() {
  if (docs) {
    setDocs(docs - 1);
    if (document.body.dataset.state !== current) show(current);
  } else {
    setDocs(3);
    show(current === 'both' ? 'refill-both' : 'refill');
  }
}
$('runner').addEventListener('animationiteration', (e) => {
  if (e.animationName.startsWith('carry') && ENTER[document.body.dataset.state]) carryNext();
});
// 크레인이 문서를 놓고 올라가면 다시 나른다.
$('docs').addEventListener('animationend', (e) => {
  if (e.animationName === 'pick' && document.body.dataset.state.startsWith('refill')) carryNext();
});

function render(data) {
  translate(data.language);
  setState(data.state);
  text('name', data.project || 'Claude Code');
  text('others', data.others ? T.others(data.others) : '');
  text('status', T.state[data.state]);
  $('status').className = data.state;

  // 바의 칸은 5시간, 그 뒤에 깔린 띠는 주간 한도다.
  const [used, week] = [data.fiveHour, data.sevenDay].map((w) => (w ? Math.min(100, Math.max(0, w.used)) : 0));
  text('percent', data.fiveHour ? `${Math.round(used)}%` : '--%');
  text('percent-week', data.sevenDay ? `${Math.round(week)}%` : '--%');
  $('bar').style.setProperty('--week', `${week}%`);
  const filled = Math.floor(used / (100 / CELLS));
  [...$('bar').children].forEach((cell, i) => cell.classList.toggle('on', i < filled));
  // Claude의 사용량 화면처럼 75%부터 노란색, 90%부터 빨간색으로 알린다.
  const level = (n) => (n >= 90 ? 'full' : n >= 75 ? 'warn' : '');
  $('bar').className = $('five-hour').className = level(used);
  $('weekly').className = level(week);
  $('bar').setAttribute('aria-valuenow', Math.round(used));
  $('bar').setAttribute('aria-valuetext', `${T.fiveHour} ${$('percent').textContent}, ${T.sevenDay} ${$('percent-week').textContent}`);
  // 초기화 시각은 클릭해서 고른 한도의 것이다.
  const usage = data[data.window];
  $('time').className = data.window;
  text('time', !usage ? T.waitingUsage
    : usage.resetsAt ? (data.window === 'sevenDay' ? T.weeklyResetIn : T.resetIn)(duration(usage.resetsAt - Date.now())) : T.wasReset);
}

function setSkin(svg) {
  const skin = new DOMParser().parseFromString(svg, 'image/svg+xml');
  for (const [id, part] of [['character', '.body'], ['stone-body', '.stone']]) {
    $(id).replaceChildren(...document.importNode(skin.querySelector(part), true).children);
  }
}

for (const name of ['settings', 'minimize', 'close']) $(`do-${name}`).onclick = () => widget.send(name);

$('top').onpointerdown = (e) => {
  if (e.button !== 0) return;
  $('top').setPointerCapture(e.pointerId);
  widget.send('drag-start');
};
$('top').onlostpointercapture = () => widget.send('drag-end');
addEventListener('click', (e) => e.target.closest('button, #top') || widget.send('toggle'));
addEventListener('contextmenu', () => widget.send('menu'));

widget.onSkin(setSkin);
widget.onSnapshot(render);
