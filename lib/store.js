'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = () => process.env.CLAUDE_WIDGET_HOME || path.join(os.homedir(), '.claude-usage-widget');
const file = (...parts) => path.join(dir(), ...parts);
const sessionFile = (id) => file('sessions', `${String(id).replace(/[^\w-]/g, '_')}.json`);

// 이만큼 쓴 창이 있으면 한도 초과는 그 창 때문으로 본다.
const FULL_PERCENT = 95;

// 훅은 세션 종료를 보장하지 않으므로(강제 종료 등) 오래된 세션은 무시한다.
const STALE_MS = 30 * 60 * 1000;
const DONE_MS = 10 * 1000;
// mod가 1분마다 보고하므로, 이만큼 소식이 없으면 앱이 꺼진 것이다.
const CLOUD_STALE_MS = 3 * 60 * 1000;

function read(p) {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
}

// 위젯이 반쯤 써진 파일을 읽지 않도록 임시 파일에 쓴 뒤 교체한다.
function write(p, value) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = `${p}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value));
  try {
    fs.renameSync(tmp, p);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

// 여러 세션이 각자 마지막으로 본 값을 보고하므로, 오래된 세션의 값이 최신 값을 덮지 않게 한다.
function mergeWindow(old, next, now) {
  if (!next || typeof next.used_percentage !== 'number' || !next.resets_at) return old;
  const fresh = { used: next.used_percentage, resetsAt: next.resets_at * 1000 };
  if (!old || old.resetsAt <= now) return fresh;
  const diff = fresh.resetsAt - old.resetsAt;
  if (Math.abs(diff) < 60 * 1000) return { ...fresh, used: Math.max(old.used, fresh.used) };
  return diff > 0 ? fresh : old;
}

function recordUsage(input, now = Date.now()) {
  const limits = input.rate_limits;
  if (!limits) return;
  const old = read(file('usage.json')) || {};
  write(file('usage.json'), {
    fiveHour: mergeWindow(old.fiveHour, limits.five_hour, now),
    sevenDay: mergeWindow(old.sevenDay, limits.seven_day, now),
  });
}

const STATE_BY_EVENT = {
  SessionStart: 'idle',
  UserPromptSubmit: 'working',
  PreToolUse: 'waiting', // 사용자에게 묻는 도구에만 등록된다 (setup.js)
  PermissionRequest: 'waiting',
  PermissionDenied: 'working', // 자동 모드가 막아도 Claude는 이어서 일한다.
  PostToolUse: 'working',
  PostToolUseFailure: 'working',
  Stop: 'done',
  StopFailure: 'error',
  Interrupt: 'idle',
};

// 하위 폴더에 있어도 최상위 이름을 쓴다. 워크트리와 서브모듈은 본래 리포지토리 이름으로 본다.
function projectName(start) {
  if (!start) return '';
  const home = os.homedir();
  for (let d = path.resolve(start); ; d = path.dirname(d)) {
    // 홈 폴더 자체를 git으로 관리하는 경우 그 아래 모든 폴더가 홈 이름이 되지 않게 한다.
    if (d === home && d !== path.resolve(start)) break;
    const git = path.join(d, '.git');
    if (fs.existsSync(git)) {
      const link = fs.statSync(git).isFile() && fs.readFileSync(git, 'utf8').match(/^gitdir: (.+?)[\\/]\.git[\\/](?:worktrees|modules)[\\/]/);
      return path.basename(link ? path.resolve(d, link[1]) : d);
    }
    if (d === path.dirname(d)) break;
  }
  return isScratch(start) ? '' : path.basename(start);
}

// 데스크톱 앱이 폴더를 고르지 않은 세션에 만들어 주는 임시 폴더. 이름에 의미가 없다.
const isScratch = (dir) => /[\\/]scratch-workspaces[\\/]/.test(dir);

// CLAUDE_PROJECT_DIR는 앱에서 세션의 폴더를 바꿔도 처음 값 그대로다.
// 그래서 임시 폴더로 시작했거나 프로젝트 밖으로 옮겼으면 현재 폴더를 쓴다.
function projectDir({ project_dir: project, cwd }) {
  if (!project || !cwd) return project || cwd;
  const rel = path.relative(project, cwd);
  const outside = rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel);
  return outside || isScratch(project) ? cwd : project;
}

// 답변이 질문으로 끝났는지. 마지막 줄만 보고, 내용은 저장하지 않는다.
const endsWithQuestion = (message) => /[?？][\s*_`"'”’)\]]*$/.test(message || '');
// 데스크톱 앱에서 답변 아래에 선택 버튼을 띄우는 도구. 질문이 없으면 버튼도 없다.
const offersChoice = (input) => !input.agent_id && /__wrap_up$/.test(input.tool_name || '') && !!input.tool_input?.ask;

// 사용량 mod가 스스로 하는 조회. Claude가 일하는 것이 아니므로 쉬는 세션을 "작업 중"으로 바꾸면 안 된다.
const MOD_TOOLS = ['mcp__ccd_session_mgmt__get_usage', 'ListAgents'];

function recordHook(input, now = Date.now()) {
  const event = input.hook_event_name;
  if (!input.session_id || MOD_TOOLS.includes(input.tool_name)) return;
  const p = sessionFile(input.session_id);
  if (event === 'SessionEnd') return fs.rmSync(p, { force: true });

  let state = STATE_BY_EVENT[event];
  if (!state) return;
  const old = read(p);
  // 하위 에이전트가 막힌 것은 사용자에게 묻지 않는다.
  if (event === 'PermissionDenied' && input.agent_id) return;
  // 답변은 끝났지만 뒤에서 도는 작업이 있다.
  if (event === 'Stop' && input.background_tasks?.length) state = 'background';
  // 답변은 끝났지만 사용자가 골라 주거나 대답해 주기를 기다린다.
  const ended = event === 'Stop' && (!!old?.asked || !!old?.denied || endsWithQuestion(input.last_assistant_message));
  if (ended) state = 'waiting';
  // 작업 도중의 자동 압축도 SessionStart를 발생시킨다.
  if (event === 'SessionStart' && input.source === 'compact' && old) state = old.state;
  // 턴이 끝난 뒤 백그라운드 에이전트의 도구 호출이 "작업 중"으로 되돌리지 않게 한다.
  if (event.startsWith('PostToolUse') && input.agent_id && old && (old.ended || !['working', 'waiting'].includes(old.state))) {
    if (old.ended || old.state === 'background') write(p, { ...old, at: now });
    return;
  }
  // 프로젝트 폴더를 모르거나 다른 폴더에서 일할 수 있는 하위 에이전트의 보고면 처음 이름을 유지한다.
  const keepName = old && (!input.project_dir || input.agent_id);
  const record = {
    state,
    project: keepName ? old.project : projectName(projectDir(input)),
    startedAt: old?.startedAt || now,
    at: now,
  };
  if (ended) record.ended = true;
  // 마지막 도구 호출이 막힌 채로 답변이 끝나면 Claude Code가 허용할지 묻는다. 다른 도구를 쓰면 풀린다.
  if (event === 'PermissionDenied') record.denied = true;
  // 버튼은 답변이 끝나야 보이므로 그때까지 기억해 둔다.
  if (!['Stop', 'UserPromptSubmit'].includes(event) && (old?.asked || (event === 'PostToolUse' && offersChoice(input)))) record.asked = true;
  if (event === 'StopFailure' && input.error === 'rate_limit') {
    record.state = 'limit';
    record.until = limitReset(now);
  }
  write(p, record);
  // 어느 세션이든 정상적으로 끝났다면 그 전의 오류와 한도는 풀린 것이다.
  if (event === 'Stop') write(file('ok.json'), { at: now });
}

// 지금 일하는 중인 클라우드 세션 전체를 받는다.
function recordCloud({ cloud }, now = Date.now()) {
  if (!Array.isArray(cloud)) return;
  const old = cloudSessions(now);
  const list = cloud.map(({ id, name }) => ({ id, project: name, startedAt: old.find((s) => s.id === id)?.startedAt || now }));
  write(file('cloud.json'), { at: now, sessions: list });
}

function cloudSessions(now) {
  const { at, sessions: list } = read(file('cloud.json')) || {};
  return now - at < CLOUD_STALE_MS ? list.map((s) => ({ ...s, state: 'cloud', at })) : [];
}

// 다 찬 한도가 초기화되는 시각. 모르면 null.
function limitReset(now) {
  const usage = read(file('usage.json')) || {};
  const full = [usage.fiveHour, usage.sevenDay].filter((w) => w && w.used >= FULL_PERCENT && w.resetsAt > now);
  return full.length ? Math.max(...full.map((w) => w.resetsAt)) : null;
}

function sessions(now) {
  let names = [];
  try {
    names = fs.readdirSync(file('sessions')).filter((n) => n.endsWith('.json'));
  } catch {}
  return names.map((n) => read(file('sessions', n))).filter((s) => s && (s.until ? now < s.until : now - s.at < STALE_MS));
}

// 이미 초기화된 창은 다음 보고가 올 때까지 0%로 본다.
function windowView(w, now) {
  if (!w) return null;
  return w.resetsAt > now ? w : { used: 0, resetsAt: null };
}

function snapshot(now = Date.now()) {
  const usage = read(file('usage.json')) || {};
  const lastOk = read(file('ok.json'))?.at || 0;
  const settled = (s) =>
    (s.state === 'done' && now - s.at > DONE_MS) || (['error', 'limit'].includes(s.state) && s.at < lastOk);
  // 오류와 한도는 풀릴 때까지 남으므로, 작업 중인 다른 세션을 가리지 않게 그 아래에 둔다.
  const rank = { waiting: 7, working: 6, background: 5, done: 4, cloud: 3, limit: 2, error: 2, idle: 0 };
  const all = [...sessions(now), ...cloudSessions(now)]
    .map((s) => (settled(s) ? { ...s, state: 'idle' } : s))
    .sort((a, b) => rank[b.state] - rank[a.state] || b.at - a.at);
  // 답변을 기다리는 세션, 이 컴퓨터에서 일하는 세션, 클라우드 세션, 나머지 순으로 보고, 그중 가장 먼저 시작한 세션의 이름을 보여준다.
  const live = all.filter((s) => !['done', 'idle'].includes(s.state));
  const only = (...states) => all.filter((s) => states.includes(s.state));
  const groups = [only('waiting'), only('working', 'background'), only('cloud'), live, only('done'), [...all]];
  const first = groups.find((g) => g.length)?.sort((a, b) => a.startedAt - b.startedAt)[0];
  return {
    state: all[0]?.state === 'working' && only('cloud').length ? 'both' : all[0]?.state || 'idle',
    project: first?.project || '',
    others: Math.max(0, live.length - 1), // 끝난 세션은 세지 않는다.
    fiveHour: windowView(usage.fiveHour, now),
    sevenDay: windowView(usage.sevenDay, now),
  };
}

module.exports = { file, read, write, recordUsage, recordHook, recordCloud, snapshot };
