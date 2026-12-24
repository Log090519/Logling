'use strict';
let connected = false;

const controls = document.querySelectorAll('[name]');
for (const el of controls) {
  el.onchange = () => widget.change(el.name, el.type === 'checkbox' ? el.checked : el.value);
}
$('do-link').onclick = () => widget.change('connected', !connected);
for (const name of ['update', 'homepage']) $(`do-${name}`).onclick = () => widget.send(name);
addEventListener('keydown', (e) => e.key === 'Escape' && close());

// 우클릭 메뉴에서 바꾼 것도 바로 보이도록, 항상 메인 프로세스가 보낸 값으로 맞춘다.
widget.onSettings(({ language, skins, values, update }) => {
  translate(language);
  document.title = T.settingsTitle;
  document.querySelector('[name=skin]').replaceChildren(...skins.map(({ id, name }) => new Option(name, id)));
  for (const el of controls) {
    const value = values[el.name];
    if (el.type === 'radio') el.checked = el.value === String(value);
    else if (el.type === 'checkbox') el.checked = !!value;
    else el.value = value;
  }
  $('login').hidden = values.openAtLogin === undefined;
  connected = values.connected;
  $('connection').textContent = T[connected ? 'isConnected' : 'notConnected'];
  $('do-link').textContent = T[connected ? 'disconnect' : 'connect'];
  $('version').textContent = `v${update.version}`;
  $('update').textContent = update.status;
  $('do-update').textContent = update.action || '';
  $('do-update').hidden = !update.action;
});
