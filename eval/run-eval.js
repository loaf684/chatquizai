#!/usr/bin/env node
'use strict';

// Harness evaluasi QuizBot AI.
// Mengukur kualitas keluaran model yang benar-benar dipakai aplikasi:
//   node eval/run-eval.js --topics 8 --count 5
// Hasil: eval/hasil.json (data mentah) dan eval/hasil.md (tabel siap tempel).
// Butuh GEMINI_API_KEY (environment atau berkas .env di akar proyek).

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

function loadEnvFile(file){
  if(!fs.existsSync(file)) return;
  for(const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)){
    const trimmed = line.trim();
    if(!trimmed || trimmed.startsWith('#')) continue;
    const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if(!match) continue;
    const value = match[2].replace(/^["']|["']$/g, '');
    if(!process.env[match[1]]) process.env[match[1]] = value;
  }
}

loadEnvFile(path.join(ROOT, '.env'));

const {MODEL, askGeminiDetailed, parseQuestions} = require('../lib/gemini');
const {questionSystem, questionPrompt} = require('../lib/prompts');
const {ANSWER_SYSTEM, answerPrompt, JUDGE_SYSTEM, judgePrompt} = require('./prompts');
const {
  wilson,
  normalizedAgreement,
  classificationMetrics,
  chiSquareUniform,
  summarizeLatency,
  inspectQuizItems,
  longestOptionIsAnswerRate
} = require('./metrics');

const DEFECT_LABELS = {
  'item-tidak-valid':'Item tidak bisa dibaca sebagai soal',
  'pertanyaan-kosong':'Pertanyaan kosong',
  'opsi-bukan-4':'Jumlah opsi bukan 4',
  'opsi-kosong':'Ada opsi kosong',
  'opsi-duplikat':'Ada opsi duplikat',
  'kunci-di-luar-rentang':'Indeks kunci di luar 0–3',
  'penjelasan-kosong':'Penjelasan kosong',
  'penjelasan-mengulang-opsi':'Penjelasan hanya mengulang opsi',
  'pertanyaan-duplikat':'Pertanyaan duplikat dalam satu respons'
};

function sleep(ms){
  return new Promise(resolve=>setTimeout(resolve, ms));
}

function parseArgs(argv){
  const options = {
    topics:8,
    all:false,
    count:5,
    difficulty:null,
    concurrency:1,
    delay:1200,
    probeSample:20,
    judge:false,
    judgeSample:20,
    out:'eval/hasil.json',
    md:'eval/hasil.md',
    dryRun:false
  };
  for(let index = 0; index < argv.length; index += 1){
    const arg = argv[index];
    const value = ()=>{
      index += 1;
      const next = argv[index];
      if(next === undefined) throw new Error(`Argumen ${arg} butuh nilai.`);
      return next;
    };
    switch(arg){
      case '--topics': options.topics = Number(value()); break;
      case '--all': options.all = true; break;
      case '--count': options.count = Number(value()); break;
      case '--difficulty': options.difficulty = value().split(',').map(part=>part.trim()).filter(Boolean); break;
      case '--concurrency': options.concurrency = Number(value()); break;
      case '--delay': options.delay = Number(value()); break;
      case '--probe-sample': options.probeSample = Number(value()); break;
      case '--judge': options.judge = true; break;
      case '--judge-sample': options.judgeSample = Number(value()); break;
      case '--out': options.out = value(); break;
      case '--md': options.md = value(); break;
      case '--dry-run': options.dryRun = true; break;
      case '--help':
        console.log(`Pemakaian: node eval/run-eval.js [opsi]

  --topics N         jumlah topik yang dipakai (default 8, tersebar merata)
  --all              pakai seluruh topik di eval/dataset.json
  --count N          soal per permintaan: 5, 10, atau 15 (default 5)
  --difficulty LIST  daftar dipisah koma, mis. "Mudah,Sulit" (default: semua)
  --concurrency N    permintaan paralel (default 1, aman untuk kuota gratis)
  --delay MS         jeda antar permintaan per jalur (default 1200)
  --probe-sample N   soal yang diuji jawab-ulang & acak-opsi (default 20, 0 = mati)
  --judge            aktifkan penilaian rubrik 1-5 oleh model (biaya tambahan)
  --judge-sample N   soal yang dinilai rubrik (default 20)
  --out FILE         hasil JSON (default eval/hasil.json)
  --md FILE          hasil markdown (default eval/hasil.md)
  --dry-run          tampilkan rencana tanpa memanggil API`);
        process.exit(0);
        break;
      default:
        throw new Error(`Argumen tidak dikenal: ${arg}. Jalankan --help.`);
    }
  }
  return options;
}

function pickEvenly(list, count){
  if(!Number.isInteger(count) || count <= 0) return [];
  if(count >= list.length) return list.slice();
  const picked = [];
  for(let index = 0; index < count; index += 1){
    picked.push(list[Math.floor((index * list.length) / count)]);
  }
  return picked;
}

function mulberry32(seed){
  let state = seed >>> 0;
  return ()=>{
    state = (state + 0x6D2B79F5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleOrder(length, seed){
  const random = mulberry32(seed);
  const order = Array.from({length}, (_, index)=>index);
  for(let index = order.length - 1; index > 0; index -= 1){
    const target = Math.floor(random() * (index + 1));
    [order[index], order[target]] = [order[target], order[index]];
  }
  return order;
}

function extractJsonObject(text){
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if(start < 0 || end <= start) throw new Error('Respons bukan objek JSON.');
  return JSON.parse(text.slice(start, end + 1));
}

function parseAnswerIndex(text, optionCount){
  const value = extractJsonObject(text);
  const index = Number(value.a);
  if(!Number.isInteger(index) || index < 0 || index >= optionCount){
    throw new Error(`Indeks jawaban di luar rentang 0–${optionCount - 1}.`);
  }
  return index;
}

function parseJudgeScore(text){
  const value = extractJsonObject(text);
  const score = Number(value.skor);
  if(!Number.isInteger(score) || score < 1 || score > 5){
    throw new Error('Skor rubrik di luar 1–5.');
  }
  return {score, reason:typeof value.alasan === 'string' ? value.alasan : ''};
}

async function withRetry(task, label, attempts = 4){
  let lastError;
  for(let attempt = 1; attempt <= attempts; attempt += 1){
    try{
      return await task();
    }catch(error){
      lastError = error;
      const retryable = !error.statusCode || error.statusCode === 429 || error.statusCode >= 500;
      if(attempt === attempts || !retryable) throw error;
      const wait = error.statusCode === 429 ? 15000 * attempt : 2000 * attempt;
      console.error(`  [${label}] gagal (${error.message}); coba lagi dalam ${Math.round(wait / 1000)} detik`);
      await sleep(wait);
    }
  }
  throw lastError;
}

async function runPool(jobs, concurrency, worker){
  const results = new Array(jobs.length);
  let cursor = 0;
  const laneCount = Math.max(1, Math.min(concurrency, jobs.length));
  async function lane(){
    while(true){
      const index = cursor;
      cursor += 1;
      if(index >= jobs.length) return;
      results[index] = await worker(jobs[index], index);
    }
  }
  await Promise.all(Array.from({length:laneCount}, lane));
  return results;
}

function fmtPct(value){
  return value === null || value === undefined ? '—' : `${(value * 100).toFixed(1)}%`;
}

function fmtCi(entry){
  if(!entry || entry.p === null || entry.p === undefined) return '—';
  return `${fmtPct(entry.lo)}–${fmtPct(entry.hi)}`;
}

function fmtNum(value, digits = 2){
  return value === null || value === undefined ? '—' : Number(value).toFixed(digits);
}

function fmtToken(value){
  return Number.isFinite(value) ? String(value) : '—';
}

function buildMarkdown(report, details){
  const lines = [];
  const {config, format, answerability, position, bias, judge, latency, usage, failures, defects} = details;
  lines.push('# Hasil Evaluasi QuizBot AI');
  lines.push('');
  lines.push(`Model: \`${report.model}\` · Tanggal: ${report.generatedAt} · Dataset: eval/dataset.json v${report.datasetVersion}`);
  lines.push('');
  lines.push('## Konfigurasi');
  lines.push('');
  lines.push('| Parameter | Nilai |');
  lines.push('| --- | --- |');
  lines.push(`| Topik uji | ${config.topicCount} topik (${config.domains.join(', ')}) |`);
  lines.push(`| Tingkat kesulitan | ${config.difficulties.join(', ')} |`);
  lines.push(`| Soal per permintaan | ${config.count} |`);
  lines.push(`| Permintaan | ${format.requests} |`);
  lines.push(`| Soal diminta | ${format.plannedItems} |`);
  lines.push(`| Soal diterima & lolos skema | ${format.parsedItems} |`);
  lines.push(`| Suhu/top-p/top-k | tidak disetel kode; memakai bawaan API |`);
  lines.push('');
  lines.push('## 1. Akurasi format keluaran (deterministik)');
  lines.push('');
  lines.push('| Metrik | Nilai | 95% CI (Wilson) | n |');
  lines.push('| --- | --- | --- | --- |');
  lines.push(`| Permintaan berhasil | ${fmtPct(format.requestSuccess.p)} | ${fmtCi(format.requestSuccess)} | ${format.requests} |`);
  lines.push(`| Akurasi format per soal | ${fmtPct(format.formatAccuracy.p)} | ${fmtCi(format.formatAccuracy)} | ${format.plannedItems} |`);
  lines.push(`| Soal bebas cacat struktural | ${format.validItems}/${format.parsedItems} | — | ${format.parsedItems} |`);
  lines.push('');
  if(Object.keys(defects).length){
    lines.push('| Cacat | Jumlah | Arti |');
    lines.push('| --- | --- | --- |');
    for(const [code, count] of Object.entries(defects)){
      lines.push(`| \`${code}\` | ${count} | ${DEFECT_LABELS[code] || code} |`);
    }
    lines.push('');
  }else{
    lines.push('Tidak ada cacat struktural pada soal yang berhasil diurai.');
    lines.push('');
  }
  if(answerability){
    lines.push('## 2. Akurasi kunci jawaban (uji jawab ulang)');
    lines.push('');
    lines.push(`Model diminta menjawab ulang soal **tanpa** diberi kunci, lalu jawabannya dibandingkan dengan kunci pembuat soal. n = ${answerability.n}.`);
    lines.push('');
    lines.push('| Metrik | Nilai | 95% CI (Wilson) |');
    lines.push('| --- | --- | --- |');
    lines.push(`| Akurasi (cocok dengan kunci) | ${fmtPct(answerability.accuracy)} | ${fmtCi(answerability.interval)} |`);
    lines.push(`| Akurasi acak (4 opsi) | 25.0% | — |`);
    lines.push(`| Akurasi ternormalisasi | ${fmtPct(answerability.normalized)} | — |`);
    lines.push(`| Cohen's kappa (4 kelas) | ${fmtNum(answerability.kappa, 3)} | — |`);
    lines.push(`| Macro-F1 (4 kelas) | ${fmtNum(answerability.macroF1, 3)} | — |`);
    lines.push('');
    lines.push('### Matriks konfusi (baris = kunci, kolom = jawaban model)');
    lines.push('');
    lines.push('| Kunci \\ Jawaban | A (0) | B (1) | C (2) | D (3) | Recall |');
    lines.push('| --- | --- | --- | --- | --- | --- |');
    answerability.perClass.forEach((entry, index)=>{
      const row = answerability.confusion[index].join(' | ');
      lines.push(`| ${'ABCD'[index]} (${index}) | ${row} | ${fmtNum(entry.recall, 3)} |`);
    });
    lines.push('');
    lines.push('### Per kelas');
    lines.push('');
    lines.push('| Kelas | Precision | Recall | F1 | Support |');
    lines.push('| --- | --- | --- | --- | --- |');
    answerability.perClass.forEach((entry, index)=>{
      lines.push(`| ${'ABCD'[index]} | ${fmtNum(entry.precision, 3)} | ${fmtNum(entry.recall, 3)} | ${fmtNum(entry.f1, 3)} | ${entry.support} |`);
    });
    lines.push('');
  }
  if(position){
    lines.push('## 3. Ketahanan terhadap urutan opsi');
    lines.push('');
    lines.push('Opsi diacak dengan permutasi deterministik, lalu soal diajukan ulang. Metrik = proporsi soal yang jawabannya tetap menunjuk teks opsi yang sama.');
    lines.push('');
    lines.push('| Metrik | Nilai | 95% CI (Wilson) | n |');
    lines.push('| --- | --- | --- | --- |');
    lines.push(`| Konsisten setelah opsi diacak | ${fmtPct(position.interval.p)} | ${fmtCi(position.interval)} | ${position.interval.n} |`);
    lines.push('');
  }
  if(bias){
    lines.push('## 4. Bias posisi kunci dan panjang opsi');
    lines.push('');
    lines.push('| Metrik | Nilai |');
    lines.push('| --- | --- |');
    lines.push(`| Sebaran posisi kunci (A/B/C/D) | ${bias.position.observed.join(' / ')} |`);
    lines.push(`| Chi-kuadrat keseragaman | ${fmtNum(bias.position.chi2, 2)} (df=${bias.position.df}) |`);
    lines.push(`| Opsi terpanjang = kunci | ${fmtPct(bias.longest.rate)} (${bias.longest.hits}/${bias.longest.uniqueLongest}, ${bias.longest.ties} seri) |`);
    lines.push('');
  }
  if(judge){
    lines.push('## 5. Penilaian rubrik oleh model (LLM-as-judge)');
    lines.push('');
    lines.push('Rubrik: 5 = kunci pasti benar dan soal jelas; 1 = kunci jelas salah. Penilaian oleh model yang sama, jadi ini indikator, bukan kebenaran mutlak.');
    lines.push('');
    lines.push('| Metrik | Nilai |');
    lines.push('| --- | --- |');
    lines.push(`| n soal dinilai | ${judge.n} |`);
    lines.push(`| Rata-rata skor | ${fmtNum(judge.mean, 2)} |`);
    lines.push(`| Median skor | ${fmtNum(judge.median, 1)} |`);
    lines.push(`| Skor ≥ 4 | ${fmtPct(judge.goodRate)} |`);
    lines.push(`| Sebaran skor 1/2/3/4/5 | ${judge.distribution.join(' / ')} |`);
    lines.push('');
  }
  lines.push('## 6. Latensi dan token');
  lines.push('');
  lines.push('| Metrik | Nilai |');
  lines.push('| --- | --- |');
  lines.push(`| Latensi rata-rata | ${fmtNum(latency.mean, 0)} ms |`);
  lines.push(`| Latensi p50 | ${fmtNum(latency.p50, 0)} ms |`);
  lines.push(`| Latensi p95 | ${fmtNum(latency.p95, 0)} ms |`);
  lines.push(`| Total token prompt | ${fmtToken(usage.promptTokens)} |`);
  lines.push(`| Total token keluaran | ${fmtToken(usage.candidateTokens)} |`);
  lines.push(`| Total token | ${fmtToken(usage.totalTokens)} |`);
  lines.push('');
  lines.push('## 7. Lampiran');
  lines.push('');
  if(failures.length){
    lines.push(`### Permintaan gagal (${failures.length})`);
    lines.push('');
    lines.push('| Topik | Kesulitan | Kesalahan |');
    lines.push('| --- | --- | --- |');
    for(const failure of failures.slice(0, 20)){
      lines.push(`| ${failure.topic} | ${failure.difficulty} | ${String(failure.error).replace(/\|/g, '\\|').slice(0, 160)} |`);
    }
    if(failures.length > 20) lines.push(`| … | | ${failures.length - 20} kegagalan lain, lihat JSON |`);
    lines.push('');
  }
  const flawed = details.flawedItems.slice(0, 20);
  if(flawed.length){
    lines.push(`### Contoh soal bercacat (${details.flawedItems.length} total)`);
    lines.push('');
    lines.push('| Topik | # | Cacat | Pertanyaan |');
    lines.push('| --- | --- | --- | --- |');
    for(const item of flawed){
      const question = String(item.question || '').replace(/\|/g, '\\|').slice(0, 90);
      lines.push(`| ${item.topic} | ${item.index} | ${item.defects.join(', ')} | ${question} |`);
    }
    lines.push('');
  }
  if(!failures.length && !flawed.length) lines.push('Tidak ada kegagalan maupun soal bercacat.');
  lines.push('');
  return lines.join('\n');
}

function median(values){
  const sorted = values.slice().sort((a, b)=>a - b);
  if(!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

async function main(){
  const options = parseArgs(process.argv.slice(2));
  const datasetPath = path.join(__dirname, 'dataset.json');
  const dataset = JSON.parse(fs.readFileSync(datasetPath, 'utf8'));

  if(![5, 10, 15].includes(options.count)) throw new Error('--count harus 5, 10, atau 15.');
  if(!Number.isInteger(options.probeSample) || options.probeSample < 0) throw new Error('--probe-sample harus bilangan bulat >= 0.');

  const difficulties = (options.difficulty || dataset.difficulties).filter(level=>dataset.difficulties.includes(level));
  if(!difficulties.length) throw new Error(`--difficulty harus salah satu dari: ${dataset.difficulties.join(', ')}.`);

  const topicCount = options.all ? dataset.topics.length : Math.max(1, Math.min(options.topics, dataset.topics.length));
  const topics = pickEvenly(dataset.topics, topicCount);
  const jobs = [];
  for(const topic of topics){
    for(const difficulty of difficulties){
      jobs.push({id:topic.id, topic:topic.topic, domain:topic.domain, difficulty, count:options.count});
    }
  }

  const plannedItems = jobs.length * options.count;
  console.log(`Rencana: ${jobs.length} permintaan (${topics.length} topik x ${difficulties.length} tingkat), ${plannedItems} soal, model ${MODEL}.`);
  if(options.dryRun){
    for(const job of jobs) console.log(`- [${job.domain}] ${job.topic} — ${job.difficulty}`);
    console.log('Mode --dry-run: tidak ada permintaan dikirim.');
    return;
  }
  if(!process.env.GEMINI_API_KEY){
    console.error('GEMINI_API_KEY belum disetel. Isi environment variable atau buat berkas .env di akar proyek berisi GEMINI_API_KEY=....');
    process.exitCode = 1;
    return;
  }

  const startedAt = Date.now();
  const responses = await runPool(jobs, options.concurrency, async (job, index)=>{
    await sleep(options.delay * (index === 0 ? 0 : 1));
    const label = `${job.topic} (${job.difficulty})`;
    process.stderr.write(`[${index + 1}/${jobs.length}] ${label} … `);
    const record = {topic:job.topic, domain:job.domain, difficulty:job.difficulty, count:job.count, ok:false, error:null, latencyMs:null, usage:null, items:[]};
    try{
      const response = await withRetry(()=>askGeminiDetailed(
        questionSystem(job.count, job.difficulty),
        questionPrompt(job.topic, job.count, job.difficulty),
        true
      ), label);
      record.latencyMs = response.latencyMs;
      record.usage = response.usage;
      record.items = parseQuestions(response.text, job.count);
      record.ok = true;
      process.stderr.write(`ok (${response.latencyMs} ms)\n`);
    }catch(error){
      record.error = error.message;
      process.stderr.write(`GAGAL: ${error.message}\n`);
    }
    return record;
  });

  const elapsedMs = Date.now() - startedAt;

  // Kumpulkan item valid untuk pengukuran lanjutan.
  const allItems = [];
  for(const response of responses){
    for(const item of response.items){
      allItems.push({...item, topic:response.topic, difficulty:response.difficulty});
    }
  }

  // Duplikat pertanyaan hanya bermakna di dalam satu respons, jadi periksa per respons.
  const inspection = {total:0, validCount:0, invalidCount:0, defectCounts:{}, details:[]};
  let itemOffset = 0;
  for(const response of responses){
    const part = inspectQuizItems(response.items);
    inspection.total += part.total;
    inspection.validCount += part.validCount;
    inspection.invalidCount += part.invalidCount;
    for(const [code, count] of Object.entries(part.defectCounts)){
      inspection.defectCounts[code] = (inspection.defectCounts[code] || 0) + count;
    }
    for(const entry of part.details){
      inspection.details.push({index:itemOffset + entry.index, defects:entry.defects});
    }
    itemOffset += response.items.length;
  }
  const flawedItems = inspection.details
    .filter(entry=>entry.defects.length)
    .map(entry=>({
      index:entry.index,
      defects:entry.defects,
      question:allItems[entry.index].q,
      topic:allItems[entry.index].topic
    }));

  const requestsOk = responses.filter(response=>response.ok).length;
  const parsedItems = allItems.length;
  const formatAccuracy = wilson(inspection.validCount, plannedItems);

  const probePool = options.probeSample > 0
    ? pickEvenly(allItems.filter(item=>Array.isArray(item.opts) && item.opts.length === 4), options.probeSample)
    : [];

  const probes = [];
  for(let index = 0; index < probePool.length; index += 1){
    const item = probePool[index];
    if(options.delay) await sleep(options.delay);
    process.stderr.write(`[probe ${index + 1}/${probePool.length}] ${item.topic} … `);
    const entry = {topic:item.topic, question:item.q, gold:item.a, pred:null, originalOk:false, shuffledOk:false, error:null};
    try{
      const first = await withRetry(()=>askGeminiDetailed(ANSWER_SYSTEM, answerPrompt(item.q, item.opts), true), 'jawab-ulang');
      entry.pred = parseAnswerIndex(first.text, item.opts.length);
      entry.originalOk = entry.pred === item.a;

      const order = shuffleOrder(item.opts.length, 1000 + index);
      const shuffledOptions = order.map(position=>item.opts[position]);
      const keyText = item.opts[item.a];
      const second = await withRetry(()=>askGeminiDetailed(ANSWER_SYSTEM, answerPrompt(item.q, shuffledOptions), true), 'acak-opsi');
      const shuffledPred = parseAnswerIndex(second.text, shuffledOptions.length);
      entry.shuffledOk = shuffledOptions[shuffledPred] === keyText;
      process.stderr.write(`pred=${entry.pred} kunci=${item.a} acak=${entry.shuffledOk ? 'sama' : 'beda'}\n`);
    }catch(error){
      entry.error = error.message;
      process.stderr.write(`GAGAL: ${error.message}\n`);
    }
    probes.push(entry);
  }

  const answerPairs = probes.filter(entry=>entry.pred !== null).map(entry=>({gold:entry.gold, pred:entry.pred}));
  const answerMetrics = classificationMetrics(answerPairs, 4);
  const answerInterval = wilson(answerMetrics.correct, answerMetrics.n);

  const shuffleAttempts = probes.filter(entry=>entry.error === null);
  const shuffleHits = shuffleAttempts.filter(entry=>entry.shuffledOk).length;

  const keyCounts = [0, 0, 0, 0];
  for(const item of allItems){
    if(Number.isInteger(item.a) && item.a >= 0 && item.a <= 3) keyCounts[item.a] += 1;
  }

  let judgeDetails = null;
  if(options.judge && allItems.length){
    const judgePool = pickEvenly(allItems, Math.min(options.judgeSample, allItems.length));
    const scores = [];
    for(let index = 0; index < judgePool.length; index += 1){
      const item = judgePool[index];
      if(options.delay) await sleep(options.delay);
      process.stderr.write(`[rubrik ${index + 1}/${judgePool.length}] ${item.topic} … `);
      try{
        const response = await withRetry(()=>askGeminiDetailed(
          JUDGE_SYSTEM,
          judgePrompt(item.q, item.opts, item.a, item.difficulty),
          true
        ), 'rubrik');
        const parsed = parseJudgeScore(response.text);
        scores.push(parsed.score);
        process.stderr.write(`${parsed.score}\n`);
      }catch(error){
        process.stderr.write(`GAGAL: ${error.message}\n`);
      }
    }
    const distribution = [1, 2, 3, 4, 5].map(score=>scores.filter(value=>value === score).length);
    judgeDetails = {
      n:scores.length,
      mean:scores.length ? scores.reduce((sum, value)=>sum + value, 0) / scores.length : null,
      median:median(scores),
      goodRate:scores.length ? scores.filter(value=>value >= 4).length / scores.length : null,
      distribution
    };
  }

  const latencies = responses.filter(response=>response.ok).map(response=>response.latencyMs);
  const usageTotals = {promptTokens:0, candidateTokens:0, totalTokens:0};
  for(const response of responses){
    if(!response.usage) continue;
    usageTotals.promptTokens += response.usage.promptTokenCount || 0;
    usageTotals.candidateTokens += response.usage.candidatesTokenCount || 0;
    usageTotals.totalTokens += response.usage.totalTokenCount || 0;
  }

  const failures = responses.filter(response=>!response.ok).map(response=>({
    topic:response.topic,
    difficulty:response.difficulty,
    error:response.error
  }));

  const report = {
    generatedAt:new Date().toISOString(),
    model:MODEL,
    datasetVersion:dataset.version,
    elapsedMs,
    config:{
      topicCount:topics.length,
      domains:[...new Set(topics.map(topic=>topic.domain))],
      difficulties,
      count:options.count,
      requests:jobs.length,
      plannedItems,
      concurrency:options.concurrency,
      probeSample:probePool.length,
      judge:options.judge
    },
    responses,
    metrics:{
      format:{
        requests:jobs.length,
        requestSuccess:wilson(requestsOk, jobs.length),
        plannedItems,
        parsedItems,
        validItems:inspection.validCount,
        invalidItems:inspection.invalidCount,
        defectCounts:inspection.defectCounts,
        formatAccuracy
      },
      answerability:answerMetrics.n ? {
        n:answerMetrics.n,
        accuracy:answerMetrics.accuracy,
        interval:answerInterval,
        chance:answerMetrics.chance,
        normalized:normalizedAgreement(answerMetrics.accuracy, answerMetrics.chance),
        kappa:answerMetrics.kappa,
        macroF1:answerMetrics.macroF1,
        confusion:answerMetrics.confusion,
        perClass:answerMetrics.perClass
      } : null,
      position:shuffleAttempts.length ? {
        n:shuffleAttempts.length,
        hits:shuffleHits,
        interval:wilson(shuffleHits, shuffleAttempts.length)
      } : null,
      bias:allItems.length ? {
        position:chiSquareUniform(keyCounts),
        longest:longestOptionIsAnswerRate(allItems)
      } : null,
      judge:judgeDetails,
      latency:summarizeLatency(latencies),
      usage:usageTotals
    },
    probes,
    failures
  };

  const details = {
    config:report.config,
    format:report.metrics.format,
    answerability:report.metrics.answerability,
    position:report.metrics.position,
    bias:report.metrics.bias,
    judge:report.metrics.judge,
    latency:report.metrics.latency,
    usage:usageTotals,
    failures,
    defects:inspection.defectCounts,
    flawedItems
  };
  const markdown = buildMarkdown(report, details);

  const outPath = path.resolve(process.cwd(), options.out);
  const mdPath = path.resolve(process.cwd(), options.md);
  fs.mkdirSync(path.dirname(outPath), {recursive:true});
  fs.mkdirSync(path.dirname(mdPath), {recursive:true});
  fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
  fs.writeFileSync(mdPath, markdown);

  console.log('');
  console.log(markdown);
  console.error(`\nSelesai dalam ${(elapsedMs / 1000).toFixed(1)} detik.`);
  console.error(`JSON: ${outPath}`);
  console.error(`Markdown: ${mdPath}`);
  if(requestsOk === 0){
    console.error('Semua permintaan gagal; tidak ada metrik yang bisa dilaporkan.');
    process.exitCode = 1;
  }
}

main().catch(error=>{
  console.error(`Evaluasi berhenti: ${error.message}`);
  process.exitCode = 1;
});