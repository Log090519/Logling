// 데스크톱 앱은 상태줄을 실행하지 않으므로, 상태줄이 받았을 사용량을 리포터에 대신 넘긴다.
// launcher.js는 연결할 때 앱이 만든다 (lib/connect.js의 writeMod).
import { command } from './launcher.js';

const send = ($, data) => $.process.run(command, { stdin: JSON.stringify(data), timeoutMs: 5000 });

async function report($, limits) {
  const pick = (kind) => {
    const w = limits.find((l) => l.kind === kind);
    return w?.resetsAt ? { used_percentage: w.percentUsed, resets_at: Math.floor(Date.parse(w.resetsAt) / 1000) } : undefined;
  };
  const rate_limits = { five_hour: pick('five_hour'), seven_day: pick('seven_day') };
  if (!rate_limits.five_hour && !rate_limits.seven_day) return;
  await send($, { rate_limits });
}

// 위 값은 이 세션이 응답을 받을 때만 바뀐다. 클라우드나 웹에서만 쓰는 동안에도 갱신되도록,
// 데스크톱 앱의 사용량 카드와 같은 값을 앱에 주기적으로 묻는다. 모델을 부르지 않아 사용량이 들지 않는다.
const POLL_MS = 3 * 60_000;
async function poll($) {
  const result = await $.mcp.call('ccd_session_mgmt', 'get_usage', {});
  const { plan } = JSON.parse(result.content.find((c) => c.type === 'text').text);
  const pick = (label, kind) => {
    const w = plan.windows?.find((l) => label.test(l.label));
    return w && { kind, percentUsed: w.percentUsed, resetsAt: w.resetsAt };
  };
  await report($, [pick(/^5-hour/, 'five_hour'), pick(/^Weekly\b.*all models/, 'seven_day')].filter(Boolean));
}

// 클라우드 세션은 이 컴퓨터에 훅을 보내지 않으므로, 앱이 아는 세션 목록에서 일하는 중인 것을 찾는다.
const CLOUD_POLL_MS = 60_000;
// 세션이 켜지고 10초쯤 지나야 앱이 클라우드에 연결되고, 그전에는 목록에 클라우드 세션이 없다. 보일 때까지 처음 1분은 자주 묻는다.
const CLOUD_FIRST_MS = 5000;
let connected = false;
let hadCloud = false;
async function pollCloud($) {
  const { result } = await $.tool.call({ tool: 'ListAgents' });
  const rows = result.sections.flatMap((s) => s.rows || []).filter((r) => r.type === 'cloud');
  connected ||= rows.length > 0;
  const cloud = rows.filter((r) => r.status === 'running')
    .map((r) => ({ id: r.ref, name: r.name }));
  // 클라우드를 쓰지 않으면 리포터를 부르지 않는다.
  if (cloud.length || hadCloud) await send($, { cloud });
  hadCloud = cloud.length > 0;
}

// 위젯 문제로 Claude Code를 방해하면 안 되므로 기다리지 않고 오류도 삼킨다.
export const register = (on) => {
  on('session.start', async ($, e, next) => {
    const started = await next(e);
    $.session.usage().then((u) => report($, u.rateLimits)).catch(() => {});
    // 지원하지 않는 환경(터미널 등)에서는 조용히 실패한다.
    $.clock.every(POLL_MS, () => poll($).catch(() => {}));
    pollCloud($).catch(() => {});
    let tries = CLOUD_POLL_MS / CLOUD_FIRST_MS - 1;
    const first = $.clock.every(CLOUD_FIRST_MS, () => {
      if (connected || tries-- <= 0) first.cancel();
      else pollCloud($).catch(() => {});
    });
    $.clock.every(CLOUD_POLL_MS, () => pollCloud($).catch(() => {}));
    return started;
  });
  on('session.measure', ($, e, next) => {
    if (e.changed.includes('rateLimits')) report($, e.rateLimits).catch(() => {});
    return next(e);
  });
};
