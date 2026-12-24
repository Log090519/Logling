'use strict';
const STRINGS = require('../ui/strings');

let language = 'ko';

function setLanguage(value) {
  if (Object.hasOwn(STRINGS, value)) language = value;
}

function t(key, ...args) {
  const text = STRINGS[language][key];
  return typeof text === 'function' ? text(...args) : text;
}

module.exports = { setLanguage, t, language: () => language };
