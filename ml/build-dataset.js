#!/usr/bin/env node
'use strict';

// Mengubah keluaran evaluasi QuizBot (eval/hasil.json) menjadi dataset siap pakai
// untuk scikit-learn: satu baris per soal, kolom text, label, dan group.
//
//   node ml/build-dataset.js --in eval/hasil.json --out ml/dataset.csv --label domain
//
// label : domain (9 bidang studi) atau difficulty (Mudah/Sedang/Sulit).
// group : satu permintaan ke model (topik + tingkat kesulitan). Dipakai agar
//         pemisahan data latih/uji tidak membocorkan gaya soal dari permintaan yang sama.

const fs = require('node:fs');
const path = require('node:path');

function parseArgs(argv){
  const options = {
    in:'eval/hasil.json',
    out:'ml/dataset.csv',
    meta:'ml/dataset-meta.json',
    label:'domain'
  };
  for(let index = 0; index < argv.length; index += 1){
    const arg = argv[index];
    const value = ()=>{
      index += 1;
      if(argv[index] === undefined) throw new Error(`Argumen ${arg} butuh nilai.`);
      return argv[index];
    };
    switch(arg){
      case '--in': options.in = value(); break;
      case '--out': options.out = value(); break;
      case '--meta': options.meta = value(); break;
      case '--label': options.label = value(); break;
      case '--help':
        console.log(`Pemakaian: node ml/build-dataset.js [opsi]

  --in FILE    hasil evaluasi (default eval/hasil.json)
  --out FILE   CSV keluaran (default ml/dataset.csv)
  --meta FILE  ringkasan dataset dalam JSON (default ml/dataset-meta.json)
  --label X    domain (default) atau difficulty`);
        process.exit(0);
        break;
      default:
        throw new Error(`Argumen tidak dikenal: ${arg}. Jalankan --help.`);
    }
  }
  return options;
}

function normalize(value){
  return String(value).replace(/\s+/g, ' ').trim();
}

function csvField(value){
  return `"${String(value).replace(/"/g, '""')}"`;
}

function main(){
  const options = parseArgs(process.argv.slice(2));
  if(!['domain', 'difficulty'].includes(options.label)){
    throw new Error('--label harus "domain" atau "difficulty".');
  }

  const inputPath = path.resolve(process.cwd(), options.in);
  if(!fs.existsSync(inputPath)){
    console.error(`Berkas ${inputPath} tidak ada. Jalankan evaluasi dulu: npm run eval (atau node eval/run-eval.js --all).`);
    process.exitCode = 1;
    return;
  }

  const report = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
  const responses = Array.isArray(report.responses) ? report.responses : [];

  const rows = [];
  const seen = new Set();
  let duplicates = 0;
  let skipped = 0;

  for(const response of responses){
    if(!response || response.ok !== true || !Array.isArray(response.items)) continue;
    const group = `${response.topic} | ${response.difficulty}`;
    for(const item of response.items){
      if(!item || typeof item.q !== 'string' || !Array.isArray(item.opts) || item.opts.length !== 4){
        skipped += 1;
        continue;
      }
      const label = response[options.label];
      if(typeof label !== 'string' || !label){ skipped += 1; continue; }
      const text = normalize([item.q, ...item.opts, typeof item.explain === 'string' ? item.explain : ''].join(' ')).toLowerCase();
      if(text.length < 10){ skipped += 1; continue; }
      if(seen.has(text)){ duplicates += 1; continue; }
      seen.add(text);
      rows.push({text, label, group, topic:response.topic, difficulty:response.difficulty});
    }
  }

  if(!rows.length){
    console.error('Tidak ada soal yang bisa dipakai. Pastikan eval/hasil.json berasal dari evaluasi yang berhasil.');
    process.exitCode = 1;
    return;
  }

  const distribution = {};
  const groupSets = {};
  for(const row of rows){
    distribution[row.label] = (distribution[row.label] || 0) + 1;
    if(!groupSets[row.label]) groupSets[row.label] = new Set();
    groupSets[row.label].add(row.group);
  }
  const groupsPerClass = Object.fromEntries(
    Object.entries(groupSets).map(([label, set])=>[label, set.size])
  );

  const weakClasses = Object.entries(distribution).filter(([, count])=>count < 2);
  if(weakClasses.length){
    console.error(`Kelas dengan kurang dari 2 soal: ${weakClasses.map(([label, count])=>`${label} (${count})`).join(', ')}.`);
    console.error('Jalankan node eval/run-eval.js --all agar setiap kelas punya cukup data, lalu ulangi.');
    process.exitCode = 1;
    return;
  }

  const outPath = path.resolve(process.cwd(), options.out);
  const metaPath = path.resolve(process.cwd(), options.meta);
  fs.mkdirSync(path.dirname(outPath), {recursive:true});
  fs.mkdirSync(path.dirname(metaPath), {recursive:true});

  const lines = ['text,label,group'];
  for(const row of rows) lines.push(`${csvField(row.text)},${csvField(row.label)},${csvField(row.group)}`);
  fs.writeFileSync(outPath, `${lines.join('\n')}\n`);

  const meta = {
    generatedAt:new Date().toISOString(),
    source:path.relative(process.cwd(), inputPath).replace(/\\/g, '/'),
    labelColumn:options.label,
    datasetVersion:report.datasetVersion ?? null,
    model:report.model ?? null,
    items:{total:rows.length, duplicatesRemoved:duplicates, skipped},
    classes:Object.keys(distribution).sort(),
    distribution,
    groupsPerClass
  };
  fs.writeFileSync(metaPath, `${JSON.stringify(meta, null, 2)}\n`);

  console.log(`Dataset: ${rows.length} soal, ${Object.keys(distribution).length} kelas "${options.label}".`);
  for(const [label, count] of Object.entries(distribution).sort((a, b)=>b[1] - a[1])){
    console.log(`  ${label.padEnd(24)} ${String(count).padStart(4)} soal, ${groupsPerClass[label]} permintaan`);
  }
  if(duplicates) console.log(`Duplikat dibuang: ${duplicates}`);
  if(skipped) console.log(`Baris dilewati: ${skipped}`);
  console.log(`CSV : ${outPath}`);
  console.log(`Meta: ${metaPath}`);
}

try{
  main();
}catch(error){
  console.error(`Gagal membuat dataset: ${error.message}`);
  process.exitCode = 1;
}
