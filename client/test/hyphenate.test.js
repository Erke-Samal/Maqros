// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { bookLanguage, detectLanguage, isRtl, makeHyphenator, SOFT } from '../public/hyphenate.js';

const FOLDER = new URL('../public/hyphen/', import.meta.url);
const rules = (file, lang) => {
  const hyphenate = makeHyphenator(fs.readFileSync(new URL(`${file}.tex`, FOLDER), 'utf8'), lang);
  return (text) => hyphenate(text).replaceAll(SOFT, '-');
};

test('words are divided by the rules of the language', () => {
  assert.equal(rules('en-us', 'en')('hyphenation of the computer, associate project'), 'hy-phen-ation of the com-puter, as-so-ciate project');
  assert.equal(rules('ru', 'ru')('Программирование НАТО столица'), 'Про-грам-ми-ро-ва-ние НАТО сто-ли-ца');
  assert.equal(rules('de-1996', 'de')('Silbentrennung'), 'Sil-ben-tren-nung');
  assert.equal(rules('kk', 'kk')('кітапхана мемлекеттік зерттеу Қазақстан'), 'кі-тап-ха-на мем-ле-кет-тік зерт-теу Қа-зақ-стан');
});

test('every file has rules and nothing except hyphens is added', () => {
  const text = 'international Bibliothek información библиотека тәуелсіздік незалежність βιβλιοθήκη საქართველო';
  for (const file of fs.readdirSync(FOLDER)) {
    const divided = rules(file.replace('.tex', ''))(text);
    assert.notEqual(divided, text, file);
    assert.equal(divided.replaceAll('-', ''), text, file);
  }
});

const RU = 'Все счастливые семьи похожи друг на друга, каждая несчастливая семья несчастлива по-своему. Всё смешалось в доме Облонских. Жена узнала, что муж был в связи с бывшею в их доме француженкою-гувернанткой, и объявила мужу, что не может жить с ним в одном доме.';
const KK = 'Қазақ халқының ұлы ақыны Абай Құнанбайұлы қазіргі Шығыс Қазақстан облысында дүниеге келген. Ол өз заманының озық ойлы адамы болды және қазақ әдебиетінің негізін қалады, көптеген өлеңдер мен қара сөздер жазды, орыс ақындарын аударды, жастарға білім алуды үйретті.';
const EN = 'It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife. However little known the feelings or views of such a man may be on his first entering a neighbourhood, this truth is so well fixed in the minds of the surrounding families.';

test('languages with their own signs, also from right to left', () => {
  const texts = { ar: 'ذهبت إلى المكتبة لقراءة كتاب عن علم الفلك. ', fa: 'پدرم هر روز چند کتاب بزرگ می خواند. ', he: 'הלכתי לספרייה לקרוא ספר. ', zh: '我們明天去圖書館看天文學的書。', ja: '私は明日図書館で天文学の本を読みます。', ko: '도서관에서 책을 읽었다. ', th: 'ฉันไปห้องสมุดเพื่ออ่านหนังสือ ' };
  for (const [lang, text] of Object.entries(texts)) assert.equal(detectLanguage(text.repeat(40)), lang);
  assert.equal(bookLanguage('en', texts.ar.repeat(40)), 'ar');
  assert.equal(bookLanguage('ps', texts.ar.repeat(40)), 'ps');
  assert.deepEqual(['ar-EG', 'he', 'ru', ''].map(isRtl), [true, true, false, false]);
});

test('the language is found by the text, a wrong tag of the file does not matter', () => {
  assert.deepEqual([RU, KK, EN, 'too short'].map(detectLanguage), ['ru', 'kk', 'en', null]);
  assert.equal(bookLanguage('en', RU), 'ru');
  assert.equal(bookLanguage('ru', KK), 'kk');
  assert.equal(bookLanguage('en-GB', EN), 'en-GB');
  assert.equal(bookLanguage(undefined, EN), 'en');
  assert.equal(bookLanguage('cs', 'short'), 'cs');
});
