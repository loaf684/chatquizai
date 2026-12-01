# Penjelasan NLP, Model, Akurasi, dan Data — QuizBot AI

Dokumen ini menjawab tiga hal yang biasanya diminta dosen pada mata kuliah Kecerdasan Buatan /
NLP: **apa modelnya, berapa akurasinya, dan datanya apa**. Semua angka di sini harus berasal dari
hasil evaluasi nyata (`npm run eval`), bukan angka karangan.

| Bagian | Dipakai untuk |
| --- | --- |
| §1 | Menyamakan istilah yang diminta dosen dengan isi project ini |
| §2–§4 | Bahan bab Analisis/Perancangan: NLP, model, data |
| §5 | Bahan bab Metodologi & Hasil: cara mengukur akurasi, rumus, ancaman validitas |
| §6 | Kalimat siap tempel untuk kesimpulan laporan |
| §8 | Daftar hal yang tidak boleh ditulis (sering bikin nilai turun) |

---

## 1. Menyamakan istilah

Bingungnya biasanya karena project ini memakai model siap pakai, sedangkan tugas kuliah sering
berasumsi kamu melatih model sendiri.

| Yang biasa diminta dosen | Padanan di project ini |
| --- | --- |
| "Penjelasan NLP-nya" | Alur pengolahan bahasa: penyusunan prompt, pemanggilan model bahasa, decoding JSON, parsing, validasi skema (§2) |
| "Modelnya apa" | Model bahasa besar (LLM) pra-latih dari keluarga Gemini, diakses lewat HTTP API (§3) |
| "Datanya apa" | Enam lapisan data: data pra-latih model, masukan pengguna, keluaran model, riwayat local di browser, set topik uji evaluasi, dan label penilaian manusia (§4) |
| "Akurasinya berapa" | Diukur pada tahap inferensi, bukan pelatihan: akurasi format, akurasi kunci jawaban, macro-F1, kappa, bias (§5) |
| "Confusion matrix" | Matriks konfusi 4×4 (kunci A–D vs jawaban model) di §5.3 dan `eval/hasil.md` |
| "Precision/recall/F1" | Dihitung per kelas jawaban A/B/C/D di `eval/hasil.md` |
| "Training, loss, epoch, learning rate" | Tidak ada, karena tidak ada pelatihan. Jangan dibuat-buat; jelaskan alasannya dengan §3.3 |
| "Akurasi base model vs model yang dioptimalkan + fitur terpilih" | Dua akurasi dari satu pengklasifikasi: base model vs seleksi fitur chi-kuadrat — `ml/quiz_classifier.py`, bahan laporan `docs/naskah-akurasi.pdf` |

---

## 2. Analisis NLP

### 2.1 Rumusan masalah

Sistem ini mengerjakan **pembangkitan bahasa alami bersyarat** (*conditional natural language
generation*), bukan klasifikasi:

- Masukan: topik, tingkat kesulitan, jumlah soal.
- Keluaran: teks terstruktur JSON berisi soal pilihan ganda, 4 opsi, indeks kunci, penjelasan.
- Sub-tugas yang secara akademik termasuk NLP: *question generation*, *distractor generation*,
  *explanation generation*, dan *instruction following*.

Konsekuensi metodologis yang penting: karena tugasnya membangkitkan teks (bukan memberi satu label
kelas), "akurasi" tidak bisa langsung dihitung seperti pada klasifikasi. Akurasi harus
**didefinisikan secara operasional** lebih dulu (§5.1). Menulis "akurasi 95%" tanpa menjelaskan
apa yang dibandingkan dengan apa adalah kesalahan metodologi.

### 2.2 Alur pemrosesan (pipeline)

| # | Tahap | Lokasi kode |
| --- | --- | --- |
| 1 | Pengguna memilih topik (5 topik bawaan atau topik sendiri), jumlah soal 5/10/15, dan tingkat kesulitan | `index.html:147` (daftar topik), `index.html:396` (`pickTopic`) |
| 2 | Permintaan dikirim ke endpoint `/api/questions` sebagai JSON POST | `index.html:185-200` (`apiRequest`) |
| 3 | Validasi masukan di server: topik harus teks tidak kosong ≤ 120 karakter, jumlah soal ∈ {5,10,15}, kesulitan ∈ {Mudah,Sedang,Sulit} | `api/questions.js:9-18` |
| 4 | Penyusunan prompt: *system instruction* (peran, jumlah soal, tingkat kesulitan, aturan satu jawaban benar & tepat 4 opsi) + prompt pengguna yang memuat skema JSON keluaran | `lib/prompts.js:8-16` |
| 5 | Permintaan ke model: `POST {model}:generateContent`, header `x-goog-api-key`, `systemInstruction`, satu pesan `user`, dan `responseMimeType: application/json` saat mode JSON | `lib/gemini.js:3-24` |
| 6 | Model melakukan decoding autoregresif (token demi token) sampai menghasilkan teks JSON | di sisi model |
| 7 | Ekstraksi teks dari `candidates[0].content.parts[]` (digabung bila terpecah beberapa bagian) | `lib/gemini.js:38-49` |
| 8 | Parsing tahan format: dicoba 3 kandidat — teks apa adanya, isi blok ```json```, potongan dari `{` pertama sampai `}` terakhir — lalu `JSON.parse` | `lib/gemini.js:74-97` |
| 9 | Validasi skema: `questions` harus array sepanjang jumlah yang diminta; tiap soal wajib `q` string, `opts` array 4 string, `a` integer 0–3, `explain` string. Gagal → galat 502 dengan pesan bahasa Indonesia | `lib/gemini.js:52-72`, `lib/gemini.js:99-107` |
| 10 | Klien menampilkan soal, menilai jawaban, lalu menyimpan hasil ke riwayat lokal | `index.html:236-260`, `index.html:373-394` |
| 11 | Setelah kuis, endpoint `/api/tip` meminta tips belajar singkat berdasarkan skor | `api/tip.js:20-29`, `lib/prompts.js:18-22` |

Tahap 4–9 adalah bagian NLP-nya: *prompt engineering*, *structured/constrained decoding*,
*robust parsing*, dan *schema validation*. Yang **tidak** dikerjakan sendiri: tokenisasi, embedding,
dan prediksi token — semuanya di dalam model.

### 2.3 Komponen NLP klasik: mana yang dipakai

| Komponen | Dipakai? | Keterangan |
| --- | --- | --- |
| Tokenisasi (subword) | Ya, di dalam model | Tidak ada di kode aplikasi; token dipakai untuk menghitung jumlah token di evaluasi |
| Normalisasi teks | Ya, di evaluasi | `trim` + huruf kecil + rapikan spasi (`eval/metrics.js`, `normalizeText`) untuk mendeteksi opsi/pertanyaan duplikat |
| Pencocokan teks | Ya, di evaluasi | Membandingkan teks opsi yang dipilih model dengan teks kunci |
| Stopword removal, stemming, TF-IDF, BoW | Tidak | Tidak relevan untuk pembangkitan teks |
| Embedding / kemiripan vektor | Tidak | Bisa jadi pengembangan: mendeteksi soal yang terlalu mirip |
| POS tagging, NER, parsing sintaksis | Tidak | Tidak dibutuhkan untuk tugas ini |

---

## 3. Model

### 3.1 Identitas model

- Kelas: **LLM instruksional** (model bahasa besar yang dilatih mengikuti instruksi), keluarga
  **Gemini** (Google).
- Nama model tidak ditulis di kode, melainkan dibaca dari variabel lingkungan
  `GEMINI_MODEL`, dengan nilai bawaan `gemini-3.5-flash-lite` (`lib/gemini.js:1`). Artinya model
  bisa diganti tanpa mengubah kode — tulis ini di laporan sebagai keputusan desain.
- Akses: REST `https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent`
  (`lib/gemini.js:11`). Bobot model tidak ada di mesin sendiri; semua inferensi terjadi di server
  penyedia.
- Akhiran `flash-lite` menandakan kelas model ringan/latensi rendah. **Jumlah parameter dan detail
  arsitektur resmi tidak dipublikasikan Google** — jangan menuliskan angka parameter di laporan
  tanpa sumber resmi.

### 3.2 Arsitektur (penjelasan umum yang boleh ditulis)

Keluarga Gemini adalah model **Transformer decoder-only** (Vaswani dkk., 2017) yang dilatih pada
teks dalam skala besar:

1. Teks dipecah menjadi token subword (potongan kata).
2. Tiap token dipetakan ke vektor (*embedding*) lalu ditambah informasi posisi.
3. Vektor melewati puluhan blok; tiap blok berisi *masked self-attention* dan *feed-forward
   network* dengan residual connection dan layer normalization. Self-attention menghitung
   $$ \mathrm{Attention}(Q,K,V) = \mathrm{softmax}\!\left(\frac{QK^{\top}}{\sqrt{d_k}}\right)V $$
   dengan mask agar token hanya "melihat" token sebelumnya.
4. Keluaran akhir diproyeksikan ke kosakata, menghasilkan distribusi probabilitas token berikutnya
   $$ P(t_i \mid t_{<i}) $$
   dan satu token dipilih, lalu diulang sampai selesai.
5. *Instruction tuning* dan penyelarasan (RLHF) membuat model menuruti *system instruction* dan
   format keluaran yang diminta.

Karena itu, prompt aplikasi (peran pembuat soal + skema JSON) berfungsi sebagai **kondisi** yang
mengarahkan distribusi keluaran. Inilah alasan prompt harus menjadi satu-satunya sumber kebenaran di
kode (`lib/prompts.js`) supaya hasil evaluasi mengukur prompt yang benar-benar dipakai produksi.

### 3.3 Yang tidak ada di project ini (penting)

- Tidak ada dataset latih, tidak ada *fine-tuning*, tidak ada *epoch*, *loss*, *learning rate*,
  maupun bobot tersimpan.
- Seluruh "pengetahuan" berasal dari pra-latihan model (datanya tertutup, tidak bisa diaudit) plus
  konteks prompt saat permintaan.
- Konsekuensi: yang bisa dilaporkan adalah **akurasi hasil inferensi pada set uji** (evaluasi),
  bukan akurasi pelatihan. Kurva *loss* atau tabel akurasi per epoch tidak relevan; menampilkannya
  sama dengan mengarang data.
- Bila dosen tetap mewajibkan komponen pelatihan, jalur realistis (di luar lingkup project ini):
  (a) klasifikasi topik/kesulitan soal dengan TF-IDF + Naive Bayes/SVM dan dataset berlabel, atau
  (b) *fine-tuning* model terbuka berukuran kecil. Keduanya butuh dataset berlabel dan waktu
  tersendiri; proyek ini tetap tidak melatih apa pun.

### 3.4 Parameter decoding

- Kode **tidak** menyetel `temperature`, `topP`, `topK`, maupun `seed` (`lib/gemini.js:18-22`);
  nilai yang berlaku adalah bawaan API (pada Gemini umumnya `temperature` 1.0, `topP` 0.95,
  `topK` 40 — periksa dokumentasi resmi untuk angka terkini sebelum menuliskannya).
- `responseMimeType: 'application/json'` saat mode JSON adalah bentuk *constrained decoding*:
  keluaran dipaksa berupa JSON yang sah secara sintaksis sehingga parsing lebih andal. Ini
  **bukan** jaminan isi JSON benar.
- Tanpa `seed`, dua permintaan dengan prompt identik bisa memberi hasil berbeda. Karena itu evaluasi
  harus mengukur proporsi pada banyak sampel (dan idealnya diulang beberapa kali), bukan satu kali
  coba.

### 3.5 Batasan model yang wajib ditulis di laporan

1. **Halusinasi**: soal bisa salah konsep atau kunci jawaban bisa keliru; inilah yang diukur di §5.
2. **Batas pengetahuan**: topik yang sangat baru, sangat lokal, atau sangat spesifik bisa dijawab
   keliru; kualitas bergantung data pra-latih.
3. **Non-determinisme**: jawaban dapat bervariasi antar permintaan.
4. **Stateless**: setiap permintaan hanya berisi satu pesan pengguna tanpa riwayat percakapan
   (`lib/gemini.js:20`), jadi model tidak mengingat pengguna sebelumnya.
5. **Kuota & latensi**: kuota gratis bisa habis (status 429) dan latensi bergantung jaringan;
   penanganan galat ada di `lib/gemini.js:27-36` dan `api/*.js`. Tidak ada cache.

---

## 4. Data

### 4.1 Enam lapisan data

| # | Lapisan | Isi | Ukuran | Pemilik | Dipakai untuk |
| --- | --- | --- | --- | --- | --- |
| a | Data pra-latih model | teks web, buku, kode, dll. | tidak diketahui (miliaran token, tertutup) | Google | pengetahuan model; tidak dapat diaudit |
| b | Masukan runtime | topik (≤ 120 karakter), jumlah soal, tingkat kesulitan | per permintaan | pengguna | menyusun prompt |
| c | Keluaran runtime | JSON soal (pertanyaan, 4 opsi, kunci, penjelasan) | per permintaan | pengguna | ditampilkan di kuis; tidak disimpan server |
| d | Riwayat latihan lokal | `{score, total, difficulty, t}` per percobaan | maksimum 20 percobaan per topik | pengguna (browser) | skor terakhir/terbaik, rekomendasi topik lemah |
| e | Set topik uji evaluasi | `eval/dataset.json` | 35 topik, 9 domain, 3 tingkat kesulitan = 105 kombinasi (525 soal bila 5 soal/permintaan) | penyusun evaluasi (kode di repo) | mengukur akurasi (§5) |
| f | Label penilaian manusia (opsional) | skor rubrik 1–5 per soal | sesuai kebutuhan (mis. 30 soal) | penilai manusia | pembanding untuk penilaian otomatis |

Detail lapisan (d) dan (e):

- **Riwayat lokal**: kunci `quizbot_history` di `localStorage`, ditulis oleh `saveHistory`
  (`index.html:253-260`) dan dipotong dengan `slice(-20)` agar maksimum 20 percobaan per topik.
  Data ini tidak pernah dikirim ke server, sehingga tidak sinkron antar perangkat.
- **Set uji**: topik di `eval/dataset.json` sengaja dipilih yang **punya jawaban benar objektif**
  (mis. "Subnetting alamat IPv4", "Integral tentu"), karena akurasi kunci jawaban hanya bermakna
  bila jawaban benarnya memang dapat diverifikasi. Domainnya 9 bidang agar hasil tidak bergantung
  pada satu mata kuliah, dengan 10 topik dari bidang Informatika karena aplikasi ini berkonteks
  mahasiswa TI.

### 4.2 Skema data dan validasinya

| Data | Skema | Validasi |
| --- | --- | --- |
| Permintaan soal | `{topic: string, count: 5\|10\|15, difficulty: 'Mudah'\|'Sedang'\|'Sulit'}` | `api/questions.js:9-18` |
| Keluaran soal | `{questions: [{q: string, opts: string[4], a: 0..3, explain: string}]}` | `lib/gemini.js:52-72` (skema), `eval/metrics.js` (cacat semantik: opsi duplikat, penjelasan kosong, pertanyaan duplikat) |
| Riwayat lokal | `{[topik]: [{score, total, difficulty, t}]}` dengan `0 ≤ score ≤ total`, `total > 0` | `index.html:236-252` (`getHistory`) |
| Set uji | `{version, difficulties[], topics[{id, domain, topic}]}` | `eval/run-eval.js` (memeriksa kecocokan tingkat kesulitan) |

### 4.3 Yang **tidak** disimpan (bahan bab privasi/etika)

- Server bersifat *stateless*: tidak ada basis data, tidak ada penyimpanan soal, tidak ada log isi
  soal. Satu-satunya penulisan log adalah `console.error` berisi pesan galat
  (`lib/gemini.js:100`).
- Tidak ada data pribadi: tidak ada login, nama, atau email.
- Tidak ada umpan balik dari data pengguna ke pelatihan model (tidak ada *feedback loop*), karena
  aplikasi tidak melatih apa pun.
- Data yang dikirim ke pihak ketiga hanya teks prompt (topik) ke Google sebagai penyedia API.

---

## 5. Akurasi: cara mengukur

### 5.1 Kenapa "akurasi" harus didefinisikan dulu

Untuk soal yang dibuat mesin, tidak ada kunci jawaban buatan manusia sebagai pembanding. Karena itu
pengukuran dilakukan dua tingkat:

1. **Reliabilitas format** — diukur langsung dan deterministik: apakah keluaran memenuhi skema yang
   diminta (JSON sah, jumlah soal tepat, 4 opsi, indeks kunci 0–3, penjelasan terisi).
2. **Kebenaran isi** — diukur tidak langsung:
   - **uji jawab ulang**: model diminta menjawab soalnya sendiri *tanpa* diberi kunci, lalu jawaban
     itu dibandingkan dengan kunci yang dibuat model pada langkah pertama. Ini mengukur konsistensi
     dan sekaligus menjadi proksi akurasi;
   - **rubrik 1–5** (LLM-as-judge) untuk menilai kebenaran kunci, kejelasan soal, dan kesesuaian
     tingkat kesulitan;
   - **penilaian manusia** pada subset kecil sebagai pembanding yang lebih objektif.

### 5.2 Metrik yang dihitung

| Metrik | Arti | Sumber data |
| --- | --- | --- |
| Akurasi permintaan | respons valid / total permintaan | `eval/hasil.json` |
| Akurasi format per soal | soal bebas cacat / soal yang diminta | deterministik |
| Akurasi kunci (uji jawab ulang) | jawaban ulang cocok dengan kunci / n | 1 panggilan tambahan per soal |
| Akurasi ternormalisasi | koreksi terhadap tebakan acak | turunan di atas |
| Ketahanan urutan opsi | jawaban tetap sama setelah opsi diacak | 1 panggilan tambahan per soal |
| Sebaran posisi kunci | histogram A/B/C/D + uji chi-kuadrat | deterministik |
| Bias panjang opsi | proporsi opsi terpanjang menjadi kunci | deterministik |
| Skor rubrik | rata-rata, median, proporsi ≥ 4 | LLM-as-judge |
| Latensi & token | p50, p95, total token | metadata respons API |

### 5.3 Rumus

Akurasi dan metrik per kelas (*k* = 4 kelas jawaban A, B, C, D):

$$ A = \frac{\text{jumlah prediksi benar}}{n}, \qquad
\mathrm{Precision}_c = \frac{TP_c}{TP_c + FP_c}, \qquad
\mathrm{Recall}_c = \frac{TP_c}{TP_c + FN_c} $$

$$ F1_c = \frac{2 \cdot \mathrm{Precision}_c \cdot \mathrm{Recall}_c}{\mathrm{Precision}_c + \mathrm{Recall}_c},
\qquad \mathrm{macroF1} = \frac{1}{k}\sum_{c=1}^{k} F1_c $$

Karena ada 4 opsi, tebakan acak sudah memberi 25%, sehingga akurasi mentah menyesatkan. Dipakai
akurasi ternormalisasi dan kappa Cohen:

$$ A_{\text{norm}} = \frac{A - \frac{1}{k}}{1 - \frac{1}{k}}, \qquad
\kappa = \frac{p_o - p_e}{1 - p_e}, \qquad
p_e = \frac{1}{n^2}\sum_{c} \left(\text{jumlah baris}_c \times \text{jumlah kolom}_c\right) $$

Matriks konfusi 4×4: baris = kunci jawaban pembuat soal, kolom = jawaban model pada uji jawab ulang.
Elemen diagonal menunjukkan kesepakatan; elemen di luar diagonal menunjukkan kesalahan sistematis.

Selang kepercayaan 95% memakai rumus Wilson (lebih tepat daripada normal untuk proporsi ekstrem
dan n kecil) dengan $z = 1.96$:

$$ \frac{\hat{p} + \frac{z^2}{2n} \pm z\sqrt{\frac{\hat{p}(1-\hat{p})}{n} + \frac{z^2}{4n^2}}}{1 + \frac{z^2}{n}} $$

Uji keseragaman posisi kunci:

$$ \chi^2 = \sum_{c=1}^{k} \frac{(O_c - E_c)^2}{E_c}, \qquad E_c = \frac{n}{k}, \qquad df = k - 1 = 3 $$

### 5.4 Berapa banyak sampel

Lebar selang kepercayaan Wilson pada akurasi sekitar 80% (dihitung dengan `eval/metrics.js`):

| Jumlah soal | Selang 95% | Lebar |
| --- | --- | --- |
| 40 | 65,2% – 89,5% | 24,3 poin persen |
| 120 | 72,0% – 86,2% | 14,2 poin persen |
| 360 | 75,6% – 83,8% | 8,2 poin persen |
| 1000 | 77,4% – 82,4% | 5,0 poin persen |

Rekomendasi: **minimal 100 soal** untuk laporan. Konfigurasi bawaan
(`npm run eval` = 8 topik × 3 tingkat kesulitan × 5 soal) menghasilkan **120 soal**, dan mode
`--all` menghasilkan **525 soal** bila kuota API mencukupi.

### 5.5 Cara menjalankan

```bash
# 1. Siapkan kunci API (sekali saja)
#    buat berkas .env di akar proyek berisi:
#    GEMINI_API_KEY=isi-kunci-dari-Google-AI-Studio

# 2. Cek rencana tanpa memanggil API
node eval/run-eval.js --dry-run

# 3. Evaluasi standar: 120 soal + 20 uji jawab ulang (tiap uji = 2 panggilan API)
npm run eval

# 4. Tambahkan penilaian rubrik 1-5 (1 panggilan tambahan per soal yang dinilai)
node eval/run-eval.js --judge --judge-sample 30

# 5. Evaluasi penuh: 525 soal (butuh kuota lebih besar)
node eval/run-eval.js --all

# 6. Uji rumus metrik saja, tanpa API, kurang dari 1 detik
npm test
```

Hasil yang dihasilkan:

- `eval/hasil.md` — tabel siap tempel ke laporan (format, akurasi kunci, matriks konfusi, bias,
  rubrik, latensi/token, daftar soal cacat);
- `eval/hasil.json` — data mentah termasuk **seluruh soal yang dihasilkan** (bahan lampiran laporan)
  dan pesan galat bila ada permintaan yang gagal.

Perkiraan waktu: 105 permintaan (mode `--all`) ≈ 4–6 menit dengan jeda 1,2 detik antar permintaan.
Harness menunggu otomatis bila kuota tersentuh (status 429).

### 5.6 Ancaman validitas (tulis apa adanya, ini menaikkan nilai)

1. **Penilaian oleh model yang sama** (*self-judging bias*): model yang membuat soal juga menilainya.
   Mitigasi: laporkan sebagai indikator, dan bandingkan dengan penilaian manusia pada subset kecil
   memakai kappa Cohen.
2. **Kebocoran data latih**: topik populer mungkin sudah "dihafal" model, sehingga hasil bisa
   terlihat lebih baik daripada topik langka.
3. **Uji jawab ulang mengukur konsistensi, bukan kebenaran mutlak**: model bisa konsisten tetapi
   tetap salah.
4. **Non-determinisme**: tanpa `seed`, hasil antar-run berbeda; laporkan tanggal dan konfigurasi,
   ulangi bila perlu.
5. **Ukuran sampel dan cakupan**: 105 kombinasi topik/tingkat belum mewakili seluruh materi kuliah,
   dan hanya satu model yang diuji (tidak ada model pembanding).
6. **Tidak ada kunci emas (gold standard) buatan manusia** untuk soal yang dihasilkan; inilah
   kelemahan utama yang harus disebut, bersama rencana penilaian manusia.

### 5.7 Hasil nyata (run produksi)

Run: 1 Desember 2026, model `gemini-3.5-flash-lite`, 35 topik × 3 tingkat kesulitan × 5 soal
(105 permintaan, 525 soal diminta), konfigurasi lewat `node eval/run-eval.js --all --probe-sample 30 --judge --judge-sample 30`.
Data mentah: `eval/hasil.json`; tabel lengkap: `eval/hasil.md`.

| Metrik | Nilai | 95% CI (Wilson) | n |
| --- | --- | --- | --- |
| Permintaan berhasil | 92,4% | 85,7–96,1% | 105 |
| Akurasi format per soal | 92,0% | 89,4–94,0% | 525 |
| Soal bebas cacat struktural | 483/485 | — | 485 |
| Akurasi kunci (uji jawab ulang) | 90,0% | 74,4–96,5% | 30 |
| Akurasi acak (pembanding) | 25,0% | — | — |
| Akurasi ternormalisasi | 86,7% | — | — |
| Cohen's kappa | 0,846 | — | — |
| Macro-F1 (4 kelas) | 0,914 | — | — |
| Konsisten setelah opsi diacak | 90,0% | 74,4–96,5% | 30 |
| Rata-rata skor rubrik | 4,87 (29 dari 30 soal berskor 5) | — | 30 |
| Skor rubrik ≥ 4 | 96,7% | — | 30 |
| Latensi p50 / p95 | 2,70 s / 4,51 s | — | 97 |
| Total token | 99.130 (prompt 13.303 + keluaran 85.827) | — | 105 |

Temuan yang perlu ditulis dan dijelaskan:

1. **8 dari 105 permintaan (7,6%) gagal total.** Lima karena JSON tidak sah (escape salah, karakter
   berlebih setelah JSON, array terpotong) dan tiga karena jumlah soal tidak sesuai permintaan.
   Akibatnya 40 dari 525 soal hilang dan format `application/json` terbukti **tidak menjamin** JSON
   valid. Dampak ke pengguna: permintaan seperti itu berakhir dengan pesan galat "coba lagi".
   Ini argumen kuat mengapa lapisan parsing dan validasi di `lib/gemini.js` diperlukan.
2. **Bias posisi kunci sangat kuat.** Sebaran kunci A/B/C/D = 115/202/146/22 dengan
   $\chi^2 = 140{,}39$ (df = 3, nilai kritis 7,81 pada α = 0,05), jadi p < 0,001. Kunci D hampir
   tidak pernah dipakai (4,5%), sedangkan B dipakai 41,6%. Artinya siswa dapat menebak "B" dan
   mendapat nilai lebih baik daripada menebak acak tanpa belajar.
3. **Bias panjang opsi.** Opsi terpanjang menjadi kunci pada 44,7% soal (164 dari 367 soal yang
   punya opsi terpanjang tunggal), jauh di atas harapan 25%. Ini pola yang bisa dieksploitasi
   pembaca dan menjadi rekomendasi perbaikan prompt (minta panjang opsi seimbang dan posisi kunci
   diacak).
4. **Konsistensi jawaban tinggi (90%)** dan kappa 0,846 — jauh di atas kesepakatan acak — sehingga
   kunci jawaban yang dibuat model umumnya dapat diverifikasi ulang oleh model itu sendiri.
   Tetap ada 3 dari 30 soal (10%) yang jawabannya berubah, yang merupakan kandidat soal bermasalah.
5. **Penilaian rubrik sangat tinggi (4,87)** harus dibaca hati-hati: penilainya adalah model yang
   sama, jadi angka ini menunjukkan kualitas menurut penciptanya sendiri, bukan kebenaran objektif.
   Inilah alasan penilaian manusia pada subset tetap diperlukan.
6. **Cacat struktural pada soal yang berhasil diurai hanya 2 dari 485** (keduanya `opsi-duplikat`
   pada topik Ejaan/PUEBI), jadi begitu JSON berhasil diurai, isi soal hampir selalu lengkap.

Ringkasan satu kalimat untuk laporan: pada 525 soal yang diminta, sistem menghasilkan format yang
valid untuk 92,0% soal, kunci jawabannya konsisten 90,0% saat diuji ulang (dibandingkan 25% tebakan
acak), tetapi keluaran model menunjukkan bias posisi kunci yang sangat signifikan dan kegagalan
JSON pada 7,6% permintaan.

---

## 6. Kalimat siap pakai untuk laporan

1. "Sistem ini menggunakan model bahasa besar pra-latih (keluarga Gemini) melalui API
   `generateContent`. Model tidak dilatih ulang; penyesuaian perilaku dilakukan melalui
   *system instruction* dan skema JSON pada prompt."
2. "Alur NLP terdiri atas penyusunan prompt, pembangkitan teks oleh model, ekstraksi keluaran,
   parsing yang toleran terhadap pembungkus markdown, dan validasi skema. Validasi menolak keluaran
   yang tidak memuat jumlah soal yang diminta atau tidak memiliki tepat empat opsi."
3. "Data yang digunakan terbagi menjadi data pra-latih model (tertutup, tidak dapat diaudit), data
   masukan dan keluaran pada saat penggunaan (tidak disimpan di server), riwayat latihan pengguna
   yang tersimpan lokal di browser (maksimum 20 percobaan per topik), serta set topik uji evaluasi
   yang disusun khusus untuk pengukuran."
4. "Karena tugasnya adalah pembangkitan teks dan bukan klasifikasi, akurasi didefinisikan secara
   operasional: akurasi format diukur secara deterministik, sedangkan kebenaran isi diukur melalui
   uji jawab ulang, penilaian rubrik, dan penilaian manusia pada subset data."
5. "Dengan peluang tebakan acak sebesar 25% untuk empat opsi, akurasi mentah dilaporkan bersama
   akurasi ternormalisasi dan kappa Cohen agar tidak menyesatkan."
6. "Keterbatasan utama penelitian ini adalah tidak adanya kunci jawaban emas buatan manusia,
   penilaian yang dilakukan oleh model yang sama, dan cakupan topik yang terbatas pada sembilan
   bidang studi."

---

## 7. Referensi yang dipakai

Periksa kembali format sitasi sesuai pedoman kampus sebelum mencantumkannya.

- Vaswani, A., dkk. (2017). *Attention Is All You Need*. NeurIPS.
- Brown, T., dkk. (2020). *Language Models are Few-Shot Learners*. NeurIPS.
- Cohen, J. (1960). *A Coefficient of Agreement for Nominal Scales*. Educational and Psychological
  Measurement, 20(1).
- Wilson, E. B. (1927). *Probable Inference, the Law of Succession, and Statistical Inference*.
  Journal of the American Statistical Association, 22(158).
- Google AI for Developers — dokumentasi resmi Gemini API (`generateContent`), untuk daftar model,
  batas parameter decoding, dan harga token.

---

## 8. Yang tidak boleh ditulis di laporan

- Angka akurasi yang tidak berasal dari `eval/hasil.md`/`eval/hasil.json` (mengarang data).
- Grafik *loss*, *epoch*, atau akurasi pelatihan — tidak ada pelatihan di project ini.
- Klaim melakukan *fine-tuning* atau membuat dataset latih.
- Menyebut jumlah parameter model tanpa sumber resmi.
- Klaim "akurasi 100%" atau "bebas halusinasi" — tidak didukung bukti apa pun.
- Menyebut akurasi tanpa menjelaskan pembandingnya (apa yang dianggap benar).

---

## Lampiran: peta berkas yang relevan

| Berkas | Peran |
| --- | --- |
| `lib/prompts.js` | Satu-satunya tempat prompt disusun; dipakai aplikasi **dan** evaluasi |
| `lib/gemini.js` | Pemanggilan API, ekstraksi teks, parsing, validasi skema, penanganan galat |
| `api/questions.js`, `api/tip.js` | Endpoint server; validasi masukan dan batas ukuran |
| `index.html` | Antarmuka kuis, pengiriman permintaan, riwayat lokal (`quizbot_history`) |
| `eval/dataset.json` | Set topik uji (35 topik, 9 domain, 3 tingkat kesulitan) |
| `eval/run-eval.js` | Harness evaluasi; menghasilkan `eval/hasil.md` dan `eval/hasil.json` |
| `eval/metrics.js` | Rumus metrik murni: akurasi, precision/recall/F1, macro-F1, kappa, Wilson, chi-kuadrat, deteksi cacat soal |
| `eval/metrics.test.js` | Uji rumus metrik dengan angka hasil hitung tangan (`npm test`) |
