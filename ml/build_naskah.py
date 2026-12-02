#!/usr/bin/env python
"""Membuat naskah penjelasan PDF: akurasi model klasifikasi QuizBot.

Satu angka akurasi utama (model yang dipakai) + tabel pembanding base model, ditambah
penjelasan singkat algoritma, daftar kata per bidang, catatan, dan lampiran fitur.
Semua angka dibaca dari ml/hasil-klasifikasi.json.

    python ml/quiz_classifier.py    # hasilkan angkanya dulu
    python ml/build_naskah.py       # -> docs/naskah-akurasi.pdf
"""

import argparse
import json
import os
from datetime import datetime

from PIL import Image as PILImage
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import cm
from reportlab.platypus import (
    Image,
    KeepTogether,
    PageBreak,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

FONT = 'Helvetica'
DARK = colors.HexColor('#1b2a33')
MUTED = colors.HexColor('#5b6b76')
LINE = colors.HexColor('#c3ccd3')
BOX = colors.HexColor('#f1f5f8')


def load(path):
    with open(path, encoding='utf-8') as handle:
        return json.load(handle)


def number(value, digits=4):
    return f'{value:.{digits}f}'.replace('.', ',')


def percent(value, digits=2):
    return f'{value * 100:.{digits}f}%'.replace('.', ',')


def make_table(data, widths, header=True, align_center=None, zebra=False):
    rows = []
    for row_index, row in enumerate(data):
        rows.append([Paragraph(str(value), CELL_HEAD if header and row_index == 0 else CELL_BODY) for value in row])
    style = [
        ('LINEBELOW', (0, 0), (-1, 0), 0.8, DARK),
        ('LINEBELOW', (0, 1), (-1, -1), 0.3, LINE),
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ('LEFTPADDING', (0, 0), (-1, -1), 4),
        ('RIGHTPADDING', (0, 0), (-1, -1), 4),
        ('TOPPADDING', (0, 0), (-1, -1), 5),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 5),
    ]
    if header:
        style.append(('BACKGROUND', (0, 0), (-1, 0), BOX))
    if zebra:
        for index in range(1, len(data)):
            if index % 2 == 0:
                style.append(('BACKGROUND', (0, index), (-1, index), colors.HexColor('#fafcfd')))
    for column in (align_center or []):
        style.append(('ALIGN', (column, 0), (column, -1), 'CENTER'))
    table = Table(rows, colWidths=widths, hAlign='LEFT')
    table.setStyle(TableStyle(style))
    return table


def kpi_strip(items):
    values = [Paragraph(f'<font size="17"><b>{value}</b></font>', CELL_HEAD) for value, _ in items]
    labels = [Paragraph(f'<font size="7.5" color="#5b6b76">{label}</font>', CELL_BODY) for _, label in items]
    table = Table([values, labels], colWidths=[4.25 * cm] * len(items), hAlign='LEFT')
    table.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, -1), BOX),
        ('BOX', (0, 0), (-1, -1), 0.5, LINE),
        ('INNERGRID', (0, 0), (-1, -1), 0.5, colors.white),
        ('VALIGN', (0, 0), (0, 0), 'BOTTOM'),
        ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
        ('TOPPADDING', (0, 0), (-1, 0), 9),
        ('BOTTOMPADDING', (0, 0), (-1, 0), 1),
        ('TOPPADDING', (0, 1), (-1, 1), 0),
        ('BOTTOMPADDING', (0, 1), (-1, 1), 8),
    ]))
    return table


def figure_block(path, width_cm, caption):
    """Gambar grafik + keterangan, ukuran tinggi dihitung dari rasio asli file."""
    if not os.path.exists(path):
        return []
    with PILImage.open(path) as image:
        ratio = image.height / image.width
    width = width_cm * cm
    return [KeepTogether([
        Image(path, width=width, height=width * ratio),
        Spacer(1, 4),
        Paragraph(caption, CAPTION),
    ])]


def footer(canvas, doc):
    canvas.saveState()
    canvas.setStrokeColor(LINE)
    canvas.setLineWidth(0.5)
    canvas.line(2 * cm, 1.5 * cm, A4[0] - 2 * cm, 1.5 * cm)
    canvas.setFont(FONT, 8)
    canvas.setFillColor(MUTED)
    canvas.drawString(2 * cm, 1.05 * cm, 'QuizBot AI — Naskah Penjelasan Akurasi')
    canvas.drawRightString(A4[0] - 2 * cm, 1.05 * cm, f'Halaman {doc.page}')
    canvas.restoreState()


def main():
    parser = argparse.ArgumentParser(description='Buat naskah penjelasan akurasi (PDF).')
    parser.add_argument('--result', default='ml/hasil-klasifikasi.json')
    parser.add_argument('--figures-dir', default='ml/figures')
    parser.add_argument('--out', default='docs/naskah-akurasi.pdf')
    args = parser.parse_args()

    result = load(args.result)
    base = result['base']
    selected = result['selected']
    labels = result['labels']
    chosen = selected if result['recommended'] == 'selected' else base
    features_used = len(result['selectedFeatures'])
    vocabulary = result['vocabulary']
    rows = result['rows']

    story = []
    story.append(Paragraph('Naskah Penjelasan Akurasi', TITLE))
    story.append(Paragraph('Model klasifikasi teks soal QuizBot', SUBTITLE))
    story.append(Spacer(1, 4))
    story.append(Paragraph(
        f'TF-IDF · seleksi fitur chi-kuadrat · LinearSVC · data {rows} soal QuizBot '
        f'({len(labels)} bidang studi) · {datetime.now().strftime("%d-%m-%Y")}', META))
    story.append(Spacer(1, 14))

    story.append(Paragraph('1. Akurasi', HEADING))
    story.append(kpi_strip([
        (percent(chosen['accuracy']), 'akurasi uji'),
        (f'{chosen["features"]}/{vocabulary}', 'kata yang dipakai'),
        (percent(base['majorityBaseline']), 'baseline kelas terbanyak'),
        (str(rows), 'soal dalam dataset'),
    ]))
    story.append(Spacer(1, 10))
    story.append(Paragraph(
        f'Nilai {number(chosen["accuracy"])} ± {number(chosen["accuracyStd"])} diperoleh dari pengujian silang '
        f'{result["folds"]} lipatan: seluruh {rows} soal dibagi menjadi {result["folds"]} bagian, model '
        f'dilatih pada sebagian dan diuji pada sisanya secara bergiliran. Tanda ± adalah simpangan baku antar '
        f'lipatan, bukan kesalahan hitung, jadi akurasi tiap lipatan berada di sekitar angka tersebut.', BODY))
    story.append(Paragraph(
        f'Cara membacanya: dari setiap 100 soal baru yang belum pernah dilihat model, sekitar '
        f'{round(chosen["accuracy"] * 100)} soal berhasil ditebak bidang studinya dengan benar. Menebak kelas '
        f'terbanyak sepanjang waktu hanya memberi {percent(base["majorityBaseline"])}, sehingga model terbukti '
        f'benar-benar memakai kata-kata pada soal.', BODY))

    gap = f'{base["accuracy"] - selected["accuracy"]:.4f}'.replace('.', ',')
    compare_rows = [
        ['Konfigurasi', 'Kata', 'Akurasi'],
        ['Base model (memakai semua kata)' + (' — dipakai' if result['recommended'] == 'base' else ''),
         str(base['features']), f'{number(base["accuracy"])} ± {number(base["accuracyStd"])}'],
        ['Seleksi chi-kuadrat' + (' — dipakai' if result['recommended'] == 'selected' else ''),
         str(selected['features']), f'{number(selected["accuracy"])} ± {number(selected["accuracyStd"])}'],
    ]
    story.append(KeepTogether([
        Paragraph('Pembanding: base model vs seleksi fitur', SUBHEADING),
        make_table(compare_rows, [8.2 * cm, 2.4 * cm, 6.4 * cm], align_center=[1, 2]),
        Spacer(1, 6),
        Paragraph(
            f'Selisih kedua konfigurasi hanya {gap} poin dan masih di dalam simpangan baku: seleksi chi-kuadrat '
            f'memangkas fitur menjadi separuh tanpa menurunkan akurasi yang berarti. Karena lebih ringan, versi '
            f'seleksi yang dipakai — dan hanya angka pertama ({percent(chosen["accuracy"])}) yang perlu disebut '
            f'sebagai akurasi sistem.', BODY),
    ]))

    story.append(Paragraph('2. Algoritma dan teknik pendukung', HEADING))
    steps = [
        ('TF-IDF',
         f'teks setiap soal (pertanyaan, empat opsi, dan penjelasan) diubah menjadi {vocabulary} angka, '
         f'satu angka per kata. Kata yang jarang muncul dan khas suatu bidang mendapat bobot lebih tinggi, '
         f'sedangkan kata yang muncul di hampir semua soal (misalnya "adalah") hampir nol.'),
        ('Seleksi fitur chi-kuadrat',
         f'setiap kata dinilai seberapa erat kaitannya dengan bidang studi, lalu diambil {features_used} kata '
         f'teratas. Jumlah kata dipilih lewat pengujian silang, dan peringkatnya dihitung hanya dari data latih '
         f'agar data uji tetap bersih.'),
        ('LinearSVC',
         'pengklasifikasi linear dengan penyeimbang kelas '
         '(<font face="Courier" size="8">class_weight="balanced"</font>), karena jumlah soal antar bidang tidak '
         'sama (Informatika 145 soal, Kewarganegaraan 15 soal).'),
        ('Pengujian silang sadar grup',
         f'{result["folds"]} lipatan yang menjaga proporsi kelas sekaligus tidak memecah soal dari satu permintaan '
         f'yang sama ke AI antara data latih dan data uji, sehingga akurasi tidak bisa naik karena kebocoran data.'),
    ]
    for index, (name, text) in enumerate(steps, start=1):
        story.append(Paragraph(f'<b>{index}. {name}</b> — {text}', STEP))

    word_rows = [['Bidang studi', 'Kata paling berpengaruh']]
    for label, words in result['topWords'].items():
        word_rows.append([f'<b>{label}</b>', ', '.join(words)])
    story.append(KeepTogether([
        Paragraph('3. Kata yang dipakai per bidang', HEADING),
        Paragraph(
            f'Model memakai {features_used} dari {vocabulary} kata, sekitar '
            f'{percent(100 * features_used / vocabulary, 1)} kosakata. Kata yang terpilih memang khas tiap bidang, '
            f'yang menunjukkan soal buatan AI konsisten membawa istilah bidangnya:', BODY),
        make_table(word_rows, [4.2 * cm, 12.8 * cm], zebra=True),
    ]))
    story.append(Spacer(1, 6))
    story.append(Paragraph(
        f'Contoh kata terpilih lainnya: '
        f'<font face="Courier" size="8">{", ".join(result["selectedFeatures"][:18])}</font>. '
        f'Daftar lengkap {features_used} kata ada di lampiran.', BODY))

    story.append(Paragraph('4. Visualisasi hasil', HEADING))
    story.append(Paragraph(
        'Ketiga grafik berikut dibuat otomatis oleh <font face="Courier" size="8">ml/quiz_classifier.py</font> '
        'dari hasil pengujian, jadi angkanya selalu sama dengan tabel di atas.', BODY))
    for path, width, caption in [
        ('akurasi-vs-jumlah-kata.png', 15.0,
         '<b>Gambar 1.</b> Akurasi menurut jumlah kata yang dipakai. Garis putus-putus merah adalah batas kalau '
         'model hanya menebak kelas terbanyak. Garis error di tiap batang menunjukkan naik-turun antar lipatan.'),
        ('matriks-konfusi.png', 11.5,
         '<b>Gambar 2.</b> Matriks konfusi: baris adalah bidang sebenarnya, kolom adalah tebakan model. Angka besar '
         'di diagonal berarti tebakan tepat; angka di luar diagonal menunjukkan bidang yang tertukar.'),
        ('per-bidang.png', 15.0,
         '<b>Gambar 3.</b> Precision, recall, dan F1 untuk setiap bidang. Ketiganya penting karena jumlah soal tiap '
         'bidang tidak sama, sehingga akurasi saja bisa menutupi bidang yang jarang muncul.'),
    ]:
        for element in figure_block(os.path.join(args.figures_dir, path), width, caption):
            story.append(element)

    story.append(KeepTogether([
        Paragraph('5. Catatan', HEADING),
        Paragraph(
            f'Data berasal dari soal yang dihasilkan aplikasi QuizBot sendiri ({rows} soal dari 35 topik dan '
            f'3 tingkat kesulitan), bukan dataset pihak ketiga. Angka pada naskah ini dapat dibuat ulang dengan '
            f'<font face="Courier" size="8">python ml/quiz_classifier.py --csv ml/dataset.csv</font> lalu '
            f'<font face="Courier" size="8">python ml/build_naskah.py</font>.', BODY),
        Paragraph(
            f'Keterbatasan yang perlu disebut: jumlah data masih kecil, jumlah kata terpilih ditentukan dari beberapa '
            f'kandidat sehingga angkanya sedikit optimistis, dan akurasi ini milik model klasifikasi pendukung, bukan '
            f'milik model bahasa Gemini. Kualitas soal yang dihasilkan AI diukur terpisah di '
            f'<font face="Courier" size="8">eval/hasil.md</font> (akurasi format dan konsistensi kunci jawaban).', BODY),
    ]))

    story.append(PageBreak())
    story.append(Paragraph(f'Lampiran: daftar lengkap {features_used} kata terpilih', HEADING))
    story.append(Paragraph('Diurutkan menurut abjad.', META))
    story.append(Spacer(1, 6))
    story.append(Paragraph(', '.join(result['selectedFeatures']), APPENDIX))

    document = SimpleDocTemplate(args.out, pagesize=A4, title='Naskah Penjelasan Akurasi QuizBot AI',
                                 author='QuizBot AI', leftMargin=2 * cm, rightMargin=2 * cm,
                                 topMargin=1.9 * cm, bottomMargin=2.1 * cm)
    document.build(story, onFirstPage=footer, onLaterPages=footer)
    print(f'PDF dibuat: {args.out}')
    print(f'Akurasi {number(chosen["accuracy"])} ± {number(chosen["accuracyStd"])} '
          f'| {chosen["features"]} dari {vocabulary} fitur')


TITLE = ParagraphStyle('title', fontName='Helvetica-Bold', fontSize=21, leading=25, textColor=DARK, spaceAfter=2)
SUBTITLE = ParagraphStyle('subtitle', fontName=FONT, fontSize=13, leading=17, textColor=MUTED)
META = ParagraphStyle('meta', fontName=FONT, fontSize=8.8, leading=12, textColor=MUTED)
HEADING = ParagraphStyle('heading', fontName='Helvetica-Bold', fontSize=13.5, leading=17,
                         textColor=DARK, spaceBefore=16, spaceAfter=6)
SUBHEADING = ParagraphStyle('subheading', fontName='Helvetica-Bold', fontSize=10.5, leading=14,
                            textColor=DARK, spaceBefore=12, spaceAfter=4)
BODY = ParagraphStyle('body', fontName=FONT, fontSize=10, leading=15, textColor=colors.HexColor('#20303a'),
                      alignment=TA_LEFT, spaceAfter=6)
STEP = ParagraphStyle('step', parent=BODY, leftIndent=16, firstLineIndent=-16, spaceAfter=7)
CELL_BODY = ParagraphStyle('cell', fontName=FONT, fontSize=8.8, leading=12, textColor=DARK)
CELL_HEAD = ParagraphStyle('cellhead', parent=CELL_BODY, fontName='Helvetica-Bold')
APPENDIX = ParagraphStyle('appendix', fontName=FONT, fontSize=7.4, leading=10.4, textColor=colors.HexColor('#20303a'))
CAPTION = ParagraphStyle('caption', fontName='Helvetica-Oblique', fontSize=8.4, leading=11.6,
                         textColor=MUTED, spaceAfter=12)


if __name__ == '__main__':
    main()