'use strict';
// 위젯과 설정 창이 함께 쓴다.
const $ = (id) => document.getElementById(id);
let T = STRINGS.ko;

function translate(language) {
  if (document.documentElement.lang === language) return;
  document.documentElement.lang = language;
  T = STRINGS[language];
  for (const el of document.querySelectorAll('[data-text]')) el.textContent = T[el.dataset.text];
  for (const el of document.querySelectorAll('[data-label]')) {
    el.setAttribute('aria-label', T[el.dataset.label]);
    if (el.matches('button')) el.title = T[el.dataset.label];
  }
}
