# Hasil Evaluasi QuizBot AI

Model: `gemini-3.5-flash-lite` · Tanggal: 2026-12-01T17:18:29.374Z · Dataset: eval/dataset.json v1

## Konfigurasi

| Parameter | Nilai |
| --- | --- |
| Topik uji | 35 topik (Matematika, Fisika, Biologi, Kimia, Informatika, Ekonomi, Bahasa Indonesia, Sejarah, Kewarganegaraan) |
| Tingkat kesulitan | Mudah, Sedang, Sulit |
| Soal per permintaan | 5 |
| Permintaan | 105 |
| Soal diminta | 525 |
| Soal diterima & lolos skema | 485 |
| Suhu/top-p/top-k | tidak disetel kode; memakai bawaan API |

## 1. Akurasi format keluaran (deterministik)

| Metrik | Nilai | 95% CI (Wilson) | n |
| --- | --- | --- | --- |
| Permintaan berhasil | 92.4% | 85.7%–96.1% | 105 |
| Akurasi format per soal | 92.0% | 89.4%–94.0% | 525 |
| Soal bebas cacat struktural | 483/485 | — | 485 |

| Cacat | Jumlah | Arti |
| --- | --- | --- |
| `opsi-duplikat` | 2 | Ada opsi duplikat |

## 2. Akurasi kunci jawaban (uji jawab ulang)

Model diminta menjawab ulang soal **tanpa** diberi kunci, lalu jawabannya dibandingkan dengan kunci pembuat soal. n = 30.

| Metrik | Nilai | 95% CI (Wilson) |
| --- | --- | --- |
| Akurasi (cocok dengan kunci) | 90.0% | 74.4%–96.5% |
| Akurasi acak (4 opsi) | 25.0% | — |
| Akurasi ternormalisasi | 86.7% | — |
| Cohen's kappa (4 kelas) | 0.846 | — |
| Macro-F1 (4 kelas) | 0.914 | — |

### Matriks konfusi (baris = kunci, kolom = jawaban model)

| Kunci \ Jawaban | A (0) | B (1) | C (2) | D (3) | Recall |
| --- | --- | --- | --- | --- | --- |
| A (0) | 5 | 1 | 0 | 0 | 0.833 |
| B (1) | 0 | 11 | 0 | 0 | 1.000 |
| C (2) | 0 | 1 | 11 | 1 | 0.846 |
| D (3) | 0 | 0 | 0 | 0 | — |

### Per kelas

| Kelas | Precision | Recall | F1 | Support |
| --- | --- | --- | --- | --- |
| A | 1.000 | 0.833 | 0.909 | 6 |
| B | 0.846 | 1.000 | 0.917 | 11 |
| C | 1.000 | 0.846 | 0.917 | 13 |
| D | 0.000 | — | — | 0 |

## 3. Ketahanan terhadap urutan opsi

Opsi diacak dengan permutasi deterministik, lalu soal diajukan ulang. Metrik = proporsi soal yang jawabannya tetap menunjuk teks opsi yang sama.

| Metrik | Nilai | 95% CI (Wilson) | n |
| --- | --- | --- | --- |
| Konsisten setelah opsi diacak | 90.0% | 74.4%–96.5% | 30 |

## 4. Bias posisi kunci dan panjang opsi

| Metrik | Nilai |
| --- | --- |
| Sebaran posisi kunci (A/B/C/D) | 115 / 202 / 146 / 22 |
| Chi-kuadrat keseragaman | 140.39 (df=3) |
| Opsi terpanjang = kunci | 44.7% (164/367, 118 seri) |

## 5. Penilaian rubrik oleh model (LLM-as-judge)

Rubrik: 5 = kunci pasti benar dan soal jelas; 1 = kunci jelas salah. Penilaian oleh model yang sama, jadi ini indikator, bukan kebenaran mutlak.

| Metrik | Nilai |
| --- | --- |
| n soal dinilai | 30 |
| Rata-rata skor | 4.87 |
| Median skor | 5.0 |
| Skor ≥ 4 | 96.7% |
| Sebaran skor 1/2/3/4/5 | 1 / 0 / 0 / 0 / 29 |

## 6. Latensi dan token

| Metrik | Nilai |
| --- | --- |
| Latensi rata-rata | 2880 ms |
| Latensi p50 | 2695 ms |
| Latensi p95 | 4507 ms |
| Total token prompt | 13303 |
| Total token keluaran | 85827 |
| Total token | 99130 |

## 7. Lampiran

### Permintaan gagal (8)

| Topik | Kesulitan | Kesalahan |
| --- | --- | --- |
| Peluang kejadian majemuk | Sulit | AI mengembalikan format soal yang tidak valid (seharusnya 5 soal). |
| Hukum Newton tentang gerak | Sulit | Gemini mengembalikan JSON soal yang tidak valid (Bad escaped character in JSON at position 2836 (line 45 column 25)). |
| Hukum termodinamika | Mudah | Gemini mengembalikan JSON soal yang tidak valid (Expected property name or '}' in JSON at position 15 (line 1 column 16)). |
| Hukum termodinamika | Sulit | Gemini mengembalikan JSON soal yang tidak valid (Bad escaped character in JSON at position 316 (line 4 column 292)). |
| Ikatan kimia | Mudah | AI mengembalikan format soal yang tidak valid (seharusnya 5 soal). |
| Stoikiometri reaksi | Sulit | Gemini mengembalikan JSON soal yang tidak valid (Unexpected non-whitespace character after JSON at position 667 (line 11 column 4)). |
| Struktur data stack dan queue | Sulit | AI mengembalikan format soal yang tidak valid (seharusnya 5 soal). |
| Inflasi dan kebijakan moneter | Sulit | Gemini mengembalikan JSON soal yang tidak valid (Expected ',' or ']' after array element in JSON at position 4705 (line 52 column 134)). |

### Contoh soal bercacat (2 total)

| Topik | # | Cacat | Pertanyaan |
| --- | --- | --- | --- |
| Ejaan dan tanda baca sesuai PUEBI | 410 | opsi-duplikat | Penulisan huruf kapital yang benar terdapat pada kalimat... |
| Ejaan dan tanda baca sesuai PUEBI | 413 | opsi-duplikat | Penulisan gabungan kata yang benar di bawah ini adalah... |

