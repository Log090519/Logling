'use strict';
// Windows: 설치된 앱에서 업데이트 버튼을 눌러 설치 파일이 실행되는지 본다.
// node test/updated.js <실행 파일> <새 설치 파일> <스크린샷>
const path = require('path');
const { _electron } = require('playwright-core');
const fakeRelease = require('./fake-release');

let app;
(async () => {
  const [exe, file, shot] = process.argv.slice(2).map((p) => path.resolve(p));
  app = await _electron.launch({ executablePath: exe });
  const page = await app.firstWindow();
  await page.waitForSelector('#character .leg', { state: 'attached' });
  await fakeRelease(app, file);
  const opened = app.waitForEvent('window');
  await page.click('#do-settings');
  const panel = await opened;
  await panel.waitForSelector('#do-update:visible');
  await panel.screenshot({ path: shot });
  // Playwright의 close는 앱의 출력을 물려받은 설치 마법사가 닫힐 때까지 오지 않으므로 프로세스 종료를 직접 본다.
  const closed = new Promise((resolve, reject) => {
    app.process().once('exit', resolve);
    setTimeout(() => reject(new Error('업데이트 후 앱이 종료되지 않았습니다')), 60000);
  });
  panel.click('#do-update').catch(() => {}); // 종료는 아래에서 확인한다.
  await closed;
  console.log('✓ 업데이트 버튼 → 내려받아 설치 파일을 실행하고 종료');
  process.exit(0);
})().catch((e) => {
  console.error(e);
  // 앱이 남으면 출력을 물려받은 채라, 부른 쪽이 끝없이 기다린다.
  app?.process().kill();
  process.exit(1);
});
