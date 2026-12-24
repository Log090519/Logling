'use strict';
// 소스에서 실행할 때 쓰는 연결/해제 명령. 설치한 앱은 우클릭 메뉴를 쓴다.
const { connect, disconnect, settingsPath } = require('../lib/connect');

const action = { install: connect, uninstall: disconnect }[process.argv[2]];
if (!action) {
  console.error('사용법: node bin/setup.js install|uninstall');
  process.exit(1);
}
try {
  action();
  console.log(`${action === connect ? '연결' : '해제'} 완료: ${settingsPath()}`);
  if (action === connect) console.log('실행 중인 Claude Code는 다시 시작하세요.');
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
