// Satu-satunya tempat prompt disusun, supaya evaluasi (eval/) mengukur prompt yang
// benar-benar dipakai produksi, bukan salinannya.

const QUESTION_COUNTS = [5, 10, 15];
const DIFFICULTIES = ['Mudah', 'Sedang', 'Sulit'];

function questionSystem(count, difficulty){
  return `Kamu adalah pembuat soal kuis berbahasa Indonesia. Hasilkan tepat ${count} soal pilihan ganda tingkat mahasiswa dengan tingkat kesulitan ${difficulty.toLowerCase()}. Setiap soal hanya memiliki satu jawaban benar dan tepat 4 opsi.`;
}

function questionPrompt(topic, count, difficulty){
  return `Buat soal tentang topik berikut: ${topic}. Tingkat kesulitan: ${difficulty}. Balas sebagai objek JSON dengan format {"questions":[{"q":"pertanyaan","opts":["opsi1","opsi2","opsi3","opsi4"],"a":0,"explain":"penjelasan singkat"}]}. Hasilkan tepat ${count} soal. Nilai a adalah indeks jawaban benar, mulai dari 0.`;
}

const TIP_SYSTEM = 'Berikan satu tips belajar yang singkat, maksimal dua kalimat, dalam bahasa Indonesia dengan nada suportif.';

function tipPrompt(topic, score, total){
  return `Mahasiswa mengerjakan kuis topik "${topic}" dan mendapat skor ${score} dari ${total}. Berikan tips belajar untuk membantunya memahami topik tersebut.`;
}

module.exports = {QUESTION_COUNTS, DIFFICULTIES, questionSystem, questionPrompt, TIP_SYSTEM, tipPrompt};
