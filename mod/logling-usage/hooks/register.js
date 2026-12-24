// 데스크톱 앱은 상태줄을 실행하지 않으므로, 상태줄이 받았을 사용량을 리포터에 대신 넘긴다.
// launcher.js는 연결할 때 앱이 만든다 (lib/connect.js의 writeMod).
import { command } from './launcher.js';

async function report($, limits) {
  const pick = (kind) => {
    const w = limits.find((l) => l.kind === kind);
    return w?.resetsAt ? { used_percentage: w.percentUsed, resets_at: Math.floor(Date.parse(w.resetsAt) / 1000) } : undefined;
  };
  const rate_limits = { five_hour: pick('five_hour'), seven_day: pick('seven_day') };
  if (!rate_limits.five_hour && !rate_limits.seven_day) return;
  await $.process.run(command, { stdin: JSON.stringify({ rate_limits }), timeoutMs: 5000 });
}

// 위젯 문제로 Claude Code를 방해하면 안 되므로 기다리지 않고 오류도 삼킨다.
export const register = (on) => {
  on('session.start', async ($, e, next) => {
    const started = await next(e);
    $.session.usage().then((u) => report($, u.rateLimits)).catch(() => {});
    return started;
  });
  on('session.measure', ($, e, next) => {
    if (e.changed.includes('rateLimits')) report($, e.rateLimits).catch(() => {});
    return next(e);
  });
};
