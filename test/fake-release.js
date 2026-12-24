'use strict';
// 앱의 net.fetch를 바꿔, 주어진 설치 파일이 새 버전 9.9.9로 올라와 있는 것처럼 보이게 한다.
const fs = require('fs');
const path = require('path');
const { createHash } = require('crypto');

module.exports = async (app, file) => {
  const data = file ? fs.readFileSync(file) : Buffer.alloc(0);
  const asset = {
    name: file ? path.basename(file) : 'none', size: data.length, browser_download_url: 'https://example.invalid/file',
    digest: `sha256:${createHash('sha256').update(data).digest('hex')}`,
  };
  await app.evaluate(({ net }, { asset, file }) => {
    const { createReadStream } = process.getBuiltinModule('fs');
    const { Readable } = process.getBuiltinModule('stream');
    net.fetch = async (url) => (url.startsWith('https://api.github.com/')
      ? Response.json({ tag_name: 'v9.9.9', assets: [asset] })
      : new Response(Readable.toWeb(createReadStream(file))));
  }, { asset, file });
};
