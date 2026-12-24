'use strict';
// GitHub의 최신 릴리스를 확인하고, Windows에서는 설치 파일을 받아 실행한다.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createHash } = require('crypto');
const { spawn } = require('child_process');
const { homepage } = require('../package.json');
const { t } = require('./i18n');

const repo = new URL(homepage).pathname.slice(1);
const releasesPage = `${homepage}/releases/latest`;

function isNewer(a, b) {
  const [x, y] = [a, b].map((v) => v.replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0));
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}

// 새 버전이 있으면 { version, asset }, 없으면 null. asset은 앱이 직접 설치할 수 있을 때만 있다.
async function check(fetch, current, fileName) {
  const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
  if (res.status === 404) return null; // 아직 릴리스가 없다.
  if (!res.ok) throw new Error(t('badResponse', res.status));
  const release = await res.json();
  if (!isNewer(release.tag_name, current)) return null;
  return { version: release.tag_name.replace(/^v/, ''), asset: release.assets.find((a) => a.name === fileName) };
}

// 설치한 방식과 같은 파일로 업데이트한다. 다른 운영체제는 서명이 없어 직접 교체할 수 없다.
function installerName(exe) {
  if (process.platform !== 'win32') return null;
  const nsis = fs.existsSync(path.join(path.dirname(exe), 'Uninstall Logling.exe'));
  return `logling-win-x64.${nsis ? 'exe' : 'msi'}`;
}

async function download(fetch, asset, onProgress) {
  const res = await fetch(asset.browser_download_url);
  if (!res.ok) throw new Error(t('badResponse', res.status));
  const hash = createHash('sha256');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'logling-update-')), asset.name);
  const out = fs.openSync(file, 'w');
  let done = 0;
  try {
    for await (const chunk of res.body) {
      fs.writeSync(out, chunk);
      hash.update(chunk);
      onProgress(Math.floor((done += chunk.length) / asset.size * 100));
    }
  } finally {
    fs.closeSync(out);
  }
  if (asset.digest !== `sha256:${hash.digest('hex')}`) {
    fs.rmSync(path.dirname(file), { recursive: true });
    throw new Error(t('badFile'));
  }
  return file;
}

function install(file) {
  const [cmd, args] = file.endsWith('.msi') ? ['msiexec.exe', ['/i', file]] : [file, []];
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve(); });
  });
}

module.exports = { check, download, install, installerName, isNewer, homepage, releasesPage };
