// Fungsi metrik murni: tanpa jaringan, tanpa efek samping, deterministik.
// Dipakai oleh run-eval.js dan diuji oleh metrics.test.js.

// Selang kepercayaan Wilson (95%) untuk sebuah proporsi.
function wilson(successes, total, z = 1.96){
  if(!total) return {n:0, successes:0, p:null, lo:null, hi:null};
  const p = successes / total;
  const denom = 1 + (z * z) / total;
  const center = (p + (z * z) / (2 * total)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total))) / denom;
  return {n:total, successes, p, lo:Math.max(0, center - half), hi:Math.min(1, center + half)};
}

// Akurasi yang dikoreksi terhadap tebakan acak: 0 = setara tebakan, 1 = sempurna.
function normalizedAgreement(p, chance){
  if(p === null || p === undefined || chance >= 1) return null;
  return (p - chance) / (1 - chance);
}

// Matriks konfusi + precision/recall/F1 per kelas + macro-F1 + kappa Cohen.
function classificationMetrics(pairs, k = 4){
  const confusion = Array.from({length:k}, ()=>new Array(k).fill(0));
  let n = 0;
  let correct = 0;
  for(const pair of pairs){
    const gold = pair && pair.gold;
    const pred = pair && pair.pred;
    if(!Number.isInteger(gold) || gold < 0 || gold >= k) continue;
    if(!Number.isInteger(pred) || pred < 0 || pred >= k) continue;
    confusion[gold][pred] += 1;
    n += 1;
    if(gold === pred) correct += 1;
  }

  const perClass = [];
  let macroSum = 0;
  let macroCount = 0;
  for(let c = 0; c < k; c++){
    let rowSum = 0;
    let colSum = 0;
    for(let j = 0; j < k; j++){
      rowSum += confusion[c][j];
      colSum += confusion[j][c];
    }
    const precision = colSum ? confusion[c][c] / colSum : null;
    const recall = rowSum ? confusion[c][c] / rowSum : null;
    let f1 = null;
    if(precision !== null && recall !== null){
      f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
      macroSum += f1;
      macroCount += 1;
    }
    perClass.push({class:c, precision, recall, f1, support:rowSum, predicted:colSum});
  }

  const accuracy = n ? correct / n : null;
  let pe = 0;
  if(n){
    let agreement = 0;
    for(let c = 0; c < k; c++){
      let rowSum = 0;
      let colSum = 0;
      for(let j = 0; j < k; j++){
        rowSum += confusion[c][j];
        colSum += confusion[j][c];
      }
      agreement += rowSum * colSum;
    }
    pe = agreement / (n * n);
  }
  const kappa = accuracy === null || pe === 1 ? null : (accuracy - pe) / (1 - pe);

  return {
    n,
    correct,
    accuracy,
    chance:1 / k,
    confusion,
    perClass,
    macroF1:macroCount ? macroSum / macroCount : null,
    kappa
  };
}

// Uji chi-kuadrat keseragaman sebaran (misal posisi kunci A/B/C/D).
function chiSquareUniform(counts){
  const observed = counts.slice();
  const total = observed.reduce((sum, value)=>sum + value, 0);
  const k = observed.length;
  if(!total || k < 2) return {observed, expected:null, chi2:null, df:Math.max(k - 1, 0)};
  const expected = total / k;
  const chi2 = observed.reduce((sum, value)=>sum + ((value - expected) ** 2) / expected, 0);
  return {observed, expected, chi2, df:k - 1};
}

function percentile(sortedValues, q){
  if(!sortedValues.length) return null;
  const position = (sortedValues.length - 1) * q;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if(lower === upper) return sortedValues[lower];
  return sortedValues[lower] + (sortedValues[upper] - sortedValues[lower]) * (position - lower);
}

function summarizeLatency(values){
  const clean = values.filter(value=>Number.isFinite(value)).slice().sort((a, b)=>a - b);
  if(!clean.length) return {n:0, mean:null, p50:null, p95:null, min:null, max:null};
  return {
    n:clean.length,
    mean:clean.reduce((sum, value)=>sum + value, 0) / clean.length,
    p50:percentile(clean, 0.5),
    p95:percentile(clean, 0.95),
    min:clean[0],
    max:clean[clean.length - 1]
  };
}

function normalizeText(value){
  return String(value).trim().toLowerCase().replace(/\s+/g, ' ');
}

function isQuestionItem(item){
  return Boolean(item) &&
    typeof item.q === 'string' &&
    Array.isArray(item.opts) &&
    Number.isInteger(item.a) &&
    typeof item.explain === 'string';
}

// Cacat yang tidak tertangkap validateQuestions (yang hanya memeriksa tipe/rentang).
function inspectQuizItems(items){
  const list = Array.isArray(items) ? items : [];
  const seenQuestions = new Map();
  const details = [];

  list.forEach((item, index)=>{
    const defects = [];
    if(!isQuestionItem(item)){
      details.push({index, defects:['item-tidak-valid']});
      return;
    }
    if(!item.q.trim()) defects.push('pertanyaan-kosong');
    if(!Array.isArray(item.opts) || item.opts.length !== 4){
      defects.push('opsi-bukan-4');
    }else{
      const normalized = item.opts.map(normalizeText);
      if(normalized.some(option=>!option)) defects.push('opsi-kosong');
      if(new Set(normalized).size !== normalized.length) defects.push('opsi-duplikat');
    }
    if(!Number.isInteger(item.a) || item.a < 0 || item.a > 3) defects.push('kunci-di-luar-rentang');
    if(!item.explain.trim()) defects.push('penjelasan-kosong');
    if(Array.isArray(item.opts) && Number.isInteger(item.a) && item.opts[item.a] !== undefined){
      const key = normalizeText(item.opts[item.a]);
      if(key && normalizeText(item.explain) === key) defects.push('penjelasan-mengulang-opsi');
    }
    const questionKey = normalizeText(item.q);
    if(questionKey){
      if(seenQuestions.has(questionKey)) defects.push('pertanyaan-duplikat');
      else seenQuestions.set(questionKey, index);
    }
    details.push({index, defects});
  });

  const defectCounts = {};
  let validCount = 0;
  for(const entry of details){
    if(entry.defects.length) for(const code of entry.defects) defectCounts[code] = (defectCounts[code] || 0) + 1;
    else validCount += 1;
  }
  return {total:details.length, validCount, invalidCount:details.length - validCount, defectCounts, details};
}

// Bias panjang opsi: seberapa sering opsi terpanjang (tunggal) adalah kunci jawaban.
function longestOptionIsAnswerRate(items){
  const list = (Array.isArray(items) ? items : []).filter(item=>
    isQuestionItem(item) && Array.isArray(item.opts) && item.opts.length === 4 && item.a >= 0 && item.a <= 3
  );
  let ties = 0;
  let uniqueLongest = 0;
  let hits = 0;
  for(const item of list){
    const lengths = item.opts.map(option=>String(option).trim().length);
    const max = Math.max(...lengths);
    if(lengths.filter(length=>length === max).length !== 1){
      ties += 1;
      continue;
    }
    uniqueLongest += 1;
    if(lengths[item.a] === max) hits += 1;
  }
  return {n:list.length, ties, uniqueLongest, hits, rate:uniqueLongest ? hits / uniqueLongest : null};
}

module.exports = {
  wilson,
  normalizedAgreement,
  classificationMetrics,
  chiSquareUniform,
  summarizeLatency,
  inspectQuizItems,
  longestOptionIsAnswerRate,
  normalizeText
};
