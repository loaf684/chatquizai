'use strict';

// Uji matematika metrik. Angka harapan dihitung manual di komentar setiap uji,
// sehingga kegagalan uji berarti rumus (bukan uji) yang salah.
// Jalankan: node --test eval/

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  wilson,
  normalizedAgreement,
  classificationMetrics,
  chiSquareUniform,
  summarizeLatency,
  inspectQuizItems,
  longestOptionIsAnswerRate
} = require('./metrics');

function closeTo(actual, expected, tolerance = 1e-6){
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `harapan ${expected}, dapat ${actual} (toleransi ${tolerance})`
  );
}

test('wilson: 25 dari 100 menghasilkan p=0.25 dengan selang 0.1755-0.3430', ()=>{
  const result = wilson(25, 100);
  closeTo(result.p, 0.25);
  closeTo(result.lo, 0.175451, 5e-6);
  closeTo(result.hi, 0.343046, 5e-6);
});

test('wilson: 0 dari 0 tidak meledak dan mengembalikan null', ()=>{
  const result = wilson(0, 0);
  assert.equal(result.p, null);
  assert.equal(result.n, 0);
});

test('wilson: 100 persen tetap di bawah 1 dan batas bawah 0 tetap 0', ()=>{
  const perfect = wilson(20, 20);
  assert.ok(perfect.hi <= 1);
  assert.ok(perfect.lo > 0.8 && perfect.lo < 1);
  const zero = wilson(0, 20);
  assert.equal(zero.lo, 0);
  closeTo(zero.hi, 0.1611, 5e-4);
});

test('normalizedAgreement: akurasi 0.5 dengan peluang acak 0.25 menjadi 1/3', ()=>{
  closeTo(normalizedAgreement(0.5, 0.25), 1 / 3);
  closeTo(normalizedAgreement(0.25, 0.25), 0);
  closeTo(normalizedAgreement(1, 0.25), 1);
});

// Kasus hitung tangan (k=2): gold0->pred0 x3, gold0->pred1 x1, gold1->pred1 x2.
// akurasi = 5/6 = 0.8333; class0: P=1, R=0.75, F1=0.8571; class1: P=0.6667, R=1, F1=0.8;
// macro-F1 = 0.82857; pe = (4*3 + 2*3)/36 = 0.5; kappa = (0.8333-0.5)/0.5 = 0.6667.
test('classificationMetrics: matriks, F1 per kelas, macro-F1, dan kappa', ()=>{
  const pairs = [
    {gold:0, pred:0}, {gold:0, pred:0}, {gold:0, pred:0}, {gold:0, pred:1},
    {gold:1, pred:1}, {gold:1, pred:1}
  ];
  const result = classificationMetrics(pairs, 2);
  assert.equal(result.n, 6);
  assert.equal(result.correct, 5);
  closeTo(result.accuracy, 5 / 6);
  assert.deepEqual(result.confusion, [[3, 1], [0, 2]]);
  closeTo(result.perClass[0].precision, 1);
  closeTo(result.perClass[0].recall, 0.75);
  closeTo(result.perClass[0].f1, 0.8571428571428571);
  closeTo(result.perClass[1].precision, 2 / 3);
  closeTo(result.perClass[1].recall, 1);
  closeTo(result.perClass[1].f1, 0.8);
  closeTo(result.macroF1, 0.8285714285714286);
  closeTo(result.kappa, 2 / 3);
});

test('classificationMetrics: kelas tanpa dukungan menghasilkan precision/recall null, bukan 0 atau NaN', ()=>{
  const result = classificationMetrics([{gold:0, pred:0}], 4);
  assert.equal(result.perClass[3].precision, null);
  assert.equal(result.perClass[3].recall, null);
  assert.equal(result.perClass[3].f1, null);
  closeTo(result.macroF1, 1);
  assert.equal(result.kappa, null);
});

test('chiSquareUniform: sebaran rata menghasilkan 0, sebaran timpang positif', ()=>{
  closeTo(chiSquareUniform([10, 10, 10, 10]).chi2, 0);
  const skewed = chiSquareUniform([10, 0, 0, 0]);
  assert.equal(skewed.df, 3);
  closeTo(skewed.chi2, 30);
  assert.equal(chiSquareUniform([]).chi2, null);
});

test('summarizeLatency: p50/p95 memakai interpolasi linear', ()=>{
  const result = summarizeLatency([100, 200, 300, 400]);
  closeTo(result.mean, 250);
  closeTo(result.p50, 250);
  closeTo(result.p95, 385);
  assert.equal(result.min, 100);
  assert.equal(result.max, 400);
  assert.equal(summarizeLatency([]).p50, null);
});

test('inspectQuizItems: menandai cacat yang lolos dari validasi skema', ()=>{
  const items = [
    {q:'Ibu kota Indonesia?', opts:['Jakarta','Bandung','Surabaya','Medan'], a:0, explain:'Jakarta adalah ibu kota Indonesia.'},
    {q:'Hasil 2+2?', opts:['3','4','4','5'], a:1, explain:'4'},
    {q:'  ', opts:['a','b','c','d'], a:0, explain:'penjelasan'},
    {q:'Ibu kota Indonesia?', opts:['Jakarta','Bandung','Surabaya','Medan'], a:0, explain:'Jakarta adalah ibu kota Indonesia.'},
    {q:'Planet terdekat matahari?', opts:['Merkurius','Venus','Bumi','Mars'], a:7, explain:''},
    null
  ];
  const result = inspectQuizItems(items);
  assert.equal(result.total, 6);
  assert.equal(result.validCount, 1);
  assert.ok(result.defectCounts['opsi-duplikat'] >= 1);
  assert.ok(result.defectCounts['penjelasan-mengulang-opsi'] >= 1);
  assert.ok(result.defectCounts['pertanyaan-kosong'] >= 1);
  assert.ok(result.defectCounts['pertanyaan-duplikat'] >= 1);
  assert.ok(result.defectCounts['kunci-di-luar-rentang'] >= 1);
  assert.ok(result.defectCounts['penjelasan-kosong'] >= 1);
  assert.ok(result.defectCounts['item-tidak-valid'] >= 1);
  assert.deepEqual(result.details[0].defects, []);
  assert.ok(result.details[3].defects.includes('pertanyaan-duplikat'));
});

test('inspectQuizItems: masukan bukan array tetap aman', ()=>{
  const result = inspectQuizItems(null);
  assert.equal(result.total, 0);
  assert.equal(result.validCount, 0);
});

test('longestOptionIsAnswerRate: hanya menghitung opsi terpanjang yang tunggal', ()=>{
  const items = [
    {q:'q1', opts:['a', 'bbbbbbbb', 'cc', 'd'], a:1, explain:'x'},
    {q:'q2', opts:['aaaaaaaa', 'b', 'cc', 'd'], a:1, explain:'x'},
    {q:'q3', opts:['aaaaaaaa', 'bbbbbbbb', 'c', 'd'], a:0, explain:'x'},
    {q:'q4', opts:['a', 'bbbbbbbb', 'cc', 'd'], a:1, explain:'x'}
  ];
  const result = longestOptionIsAnswerRate(items);
  assert.equal(result.n, 4);
  assert.equal(result.ties, 1);
  assert.equal(result.uniqueLongest, 3);
  assert.equal(result.hits, 2);
  closeTo(result.rate, 2 / 3);
  assert.equal(longestOptionIsAnswerRate([]).rate, null);
});
