'use strict';
// Claude Code가 호출한다: `reporter.js hook`, `reporter.js statusline`, 또는 mod가 부르는 `reporter.js usage`.
// 위젯 문제로 Claude Code를 방해하면 안 되므로 기록 오류는 삼키고 항상 0으로 끝낸다.
const fs = require('fs');
const { spawnSync } = require('child_process');
const store = require('../lib/store');
const { gitBash } = require('../lib/connect');

function runPrevious(command, input) {
  let shell = '/bin/sh';
  let args = ['-c', command];
  if (process.platform === 'win32') {
    const bash = gitBash();
    shell = bash || 'powershell.exe';
    if (!bash) args = ['-NoProfile', '-Command', command];
  }
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const r = spawnSync(shell, args, { env, input, encoding: 'utf8', windowsHide: true });
  return r.stdout || '';
}

const raw = fs.readFileSync(0, 'utf8');
let input = {};
try {
  input = JSON.parse(raw);
  // CLAUDE_PROJECT_DIR는 도중에 하위 폴더로 옮겨도 바뀌지 않는다.
  if (process.argv[2] === 'hook') store.recordHook({ ...input, project_dir: process.env.CLAUDE_PROJECT_DIR });
  else {
    store.recordUsage(input);
    store.recordCloud(input);
  }
} catch {}

if (process.argv[2] === 'statusline') {
  const previous = store.read(store.file('config.json'))?.previousStatusLine?.command;
  if (previous) {
    process.stdout.write(runPrevious(previous, raw));
  } else {
    const l = input.rate_limits || {};
    const parts = [];
    if (l.five_hour) parts.push(`5h ${Math.round(l.five_hour.used_percentage)}%`);
    if (l.seven_day) parts.push(`7d ${Math.round(l.seven_day.used_percentage)}%`);
    console.log(parts.join(' · '));
  }
}
