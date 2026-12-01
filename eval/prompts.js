// Prompt khusus pengukuran. Tidak dipakai oleh aplikasi produksi.
// Semua jawaban diminta dalam JSON agar bisa dinilai otomatis.

const ANSWER_SYSTEM = 'Kamu mengerjakan soal pilihan ganda dengan teliti. Balas hanya dengan objek JSON tanpa penjelasan tambahan.';

function answerPrompt(question, options){
  const list = options.map((option, index)=>`${index}. ${option}`).join('\n');
  return `Soal: ${question}\n\nOpsi:\n${list}\n\nPilih satu opsi yang benar. Balas dengan format {"a": indeks_opsi_benar} dengan indeks 0 sampai ${options.length - 1}.`;
}

const JUDGE_SYSTEM = 'Kamu penguji soal pilihan ganda berbahasa Indonesia. Kamu menilai kebenaran kunci jawaban dan kejelasan soal secara objektif, tanpa menambah soal baru.';

function judgePrompt(question, options, answerIndex, difficulty){
  const list = options.map((option, index)=>`${index}. ${option}`).join('\n');
  return `Nilai kualitas satu soal pilihan ganda berikut.\n\nTingkat kesulitan yang diminta: ${difficulty}\nSoal: ${question}\n\nOpsi:\n${list}\n\nKunci jawaban yang dipilih pembuat soal: ${answerIndex} (${options[answerIndex]})\n\nGunakan rubrik ini:\n5 = kunci pasti benar, soal jelas, hanya satu opsi benar, sesuai tingkat kesulitan yang diminta\n4 = kunci benar, soal jelas, tetapi kesulitan sedikit meleset\n3 = kunci benar tetapi soal ambigu atau ada opsi lain yang juga bisa dianggap benar\n2 = kunci meragukan atau penjelasan tidak mendukung kunci\n1 = kunci jelas salah atau soal tidak bisa dijawab\n\nBalas dengan format {"skor": angka_1_sampai_5, "alasan": "alasan singkat"}.`;
}

module.exports = {ANSWER_SYSTEM, answerPrompt, JUDGE_SYSTEM, judgePrompt};
