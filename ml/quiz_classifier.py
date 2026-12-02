#!/usr/bin/env python
"""Akurasi model klasifikasi soal QuizBot: base model vs seleksi fitur chi-kuadrat.

Ini satu-satunya model yang dilatih di proyek ini. Tugasnya: dari teks soal yang
dihasilkan aplikasi, tebak bidang studinya. Dua angka akurasi yang dicetak:

    base model      : pengklasifikasi linear memakai seluruh fitur TF-IDF
    seleksi fitur   : pengklasifikasi yang sama, hanya memakai kata terpilih chi-kuadrat

Teknik pendukung yang dipakai (dan hanya ini):
    TF-IDF kata            mengubah teks soal menjadi fitur berbobot
    seleksi chi-kuadrat    memilih kata paling informatif; jumlahnya ditentukan cross-validation
    LinearSVC              pengklasifikasi linear dengan class_weight='balanced'
    StratifiedGroupKFold   evaluasi: stratifikasi kelas + soal dari satu permintaan AI tidak
                           boleh terbelah antara data latih dan data uji

Pemakaian:
    python ml/quiz_classifier.py --csv ml/dataset.csv

Keluaran: dua baris akurasi di layar, plus ml/hasil-klasifikasi.json dan
ml/hasil-klasifikasi-fitur.txt sebagai bahan naskah/laporan.
"""

import argparse
import csv
import json
import os
from collections import Counter

import matplotlib
matplotlib.use('Agg')          # tanpa jendela GUI, aman di server
import matplotlib.pyplot as plt
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.feature_selection import SelectKBest, chi2
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, f1_score
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.pipeline import Pipeline
from sklearn.svm import LinearSVC


def load_dataset(path):
    """Baca CSV hasil ml/build-dataset.js: kolom text, label, group."""
    texts, labels, groups = [], [], []
    with open(path, newline='', encoding='utf-8') as handle:
        for row in csv.DictReader(handle):
            texts.append(row['text'])
            labels.append(row['label'])
            groups.append(row['group'] if row.get('group') else row['label'])
    return texts, np.array(labels), np.array(groups)


def build_vectorizer(max_features, min_df):
    return TfidfVectorizer(max_features=max_features, min_df=min_df, ngram_range=(1, 1), sublinear_tf=True)


def build_pipeline(k, seed):
    """k = jumlah fitur chi-kuadrat yang dipakai, atau None untuk memakai seluruh fitur."""
    steps = []
    if k is not None:
        steps.append(('select', SelectKBest(chi2, k=k)))
    steps.append(('clf', LinearSVC(C=1.0, class_weight='balanced', random_state=seed, max_iter=5000)))
    return Pipeline(steps)


def feasible_folds(labels, groups, requested):
    """Lipatan dibatasi oleh kelas dengan grup permintaan paling sedikit."""
    per_class = {}
    for label, group in zip(labels, groups):
        per_class.setdefault(label, set()).add(group)
    smallest = min(len(value) for value in per_class.values())
    return max(2, min(requested, smallest))


def evaluate(k, X, y, groups, folds, seed):
    """Akurasi dan macro-F1 lintas lipatan untuk satu konfigurasi fitur."""
    splitter = StratifiedGroupKFold(n_splits=folds, shuffle=True, random_state=seed)
    accuracies, macro_f1s, baselines = [], [], []
    for train_index, test_index in splitter.split(X, y, groups):
        model = build_pipeline(k, seed).fit(X[train_index], y[train_index])
        prediction = model.predict(X[test_index])
        accuracies.append(accuracy_score(y[test_index], prediction))
        macro_f1s.append(f1_score(y[test_index], prediction, average='macro'))
        majority = Counter(y[train_index]).most_common(1)[0][0]
        baselines.append(float(np.mean(y[test_index] == majority)))
    return {
        'k': k,
        'features': int(X.shape[1] if k is None else min(k, X.shape[1])),
        'accuracy': float(np.mean(accuracies)),
        'accuracyStd': float(np.std(accuracies)),
        'macroF1': float(np.mean(macro_f1s)),
        'macroF1Std': float(np.std(macro_f1s)),
        'majorityBaseline': float(np.mean(baselines)),
    }


def save_accuracy_figure(trials, baseline, path):
    """Grafik batang: akurasi tiap konfigurasi jumlah kata + garis batas asal tebak."""
    labels = ['semua kata' if trial['k'] is None else f"{trial['features']} kata" for trial in trials]
    values = [trial['accuracy'] for trial in trials]
    errors = [trial['accuracyStd'] for trial in trials]
    figure, axes = plt.subplots(figsize=(7.2, 3.6))
    bars = axes.bar(labels, values, yerr=errors, capsize=4, color='#4c78a8', width=0.55)
    axes.axhline(baseline, linestyle='--', linewidth=1.2, color='#e45756',
                 label=f'batas asal tebak ({baseline:.1%})')
    for bar, value in zip(bars, values):
        axes.text(bar.get_x() + bar.get_width() / 2, value + 0.02, f'{value:.3f}',
                  ha='center', fontsize=8.5)
    axes.set_ylim(0, 1.1)
    axes.set_xlabel('Jumlah kata yang dipakai (seleksi chi-kuadrat)')
    axes.set_ylabel('Akurasi')
    axes.set_title('Akurasi menurut jumlah kata')
    axes.grid(axis='y', alpha=0.25)
    axes.legend(fontsize=8, loc='lower right')
    figure.tight_layout()
    figure.savefig(path, dpi=150)
    plt.close(figure)
    return path


def save_confusion_figure(matrix, labels, path):
    """Peta panas matriks konfusi: baris = bidang sebenarnya, kolom = tebakan model."""
    figure, axes = plt.subplots(figsize=(6.8, 5.8))
    image = axes.imshow(matrix, cmap='Blues')
    axes.set_xticks(range(len(labels)), labels, rotation=45, ha='right', fontsize=7.5)
    axes.set_yticks(range(len(labels)), labels, fontsize=7.5)
    axes.set_xlabel('Tebakan model')
    axes.set_ylabel('Bidang sebenarnya')
    axes.set_title('Matriks konfusi (prediksi di luar lipatan)')
    batas = matrix.max() / 2 if matrix.max() else 1
    for baris in range(len(labels)):
        for kolom in range(len(labels)):
            jumlah = matrix[baris][kolom]
            if jumlah:
                axes.text(kolom, baris, str(jumlah), ha='center', va='center', fontsize=7.5,
                          color='white' if jumlah > batas else '#20303a')
    figure.colorbar(image, ax=axes, shrink=0.85)
    figure.tight_layout()
    figure.savefig(path, dpi=150)
    plt.close(figure)
    return path


def save_per_class_figure(report, labels, path):
    """Grafik batang berkelompok: precision, recall, dan F1 tiap bidang."""
    precision = [report[label]['precision'] for label in labels]
    recall = [report[label]['recall'] for label in labels]
    f1 = [report[label]['f1-score'] for label in labels]
    posisi = np.arange(len(labels))
    lebar = 0.26
    figure, axes = plt.subplots(figsize=(8.6, 4.0))
    axes.bar(posisi - lebar, precision, lebar, label='precision', color='#4c78a8')
    axes.bar(posisi, recall, lebar, label='recall', color='#f58518')
    axes.bar(posisi + lebar, f1, lebar, label='F1', color='#54a24b')
    axes.set_xticks(posisi, labels, rotation=30, ha='right', fontsize=8)
    axes.set_ylim(0, 1.08)
    axes.set_ylabel('Nilai')
    axes.set_title('Kualitas per bidang studi')
    axes.grid(axis='y', alpha=0.25)
    axes.legend(fontsize=8, ncol=3, loc='lower right')
    figure.tight_layout()
    figure.savefig(path, dpi=150)
    plt.close(figure)
    return path


def main():
    parser = argparse.ArgumentParser(description='Dua akurasi: base model vs seleksi fitur chi-kuadrat.')
    parser.add_argument('--csv', default='ml/dataset.csv')
    parser.add_argument('--out', default='ml/hasil-klasifikasi.json')
    parser.add_argument('--features-out', default=None)
    parser.add_argument('--candidates', type=int, nargs='*', default=[300, 1000, 1500],
                        help='jumlah fitur chi-kuadrat yang diuji (base selalu seluruh fitur)')
    parser.add_argument('--folds', type=int, default=3)
    parser.add_argument('--seed', type=int, default=42)
    parser.add_argument('--max-features', type=int, default=2000)
    parser.add_argument('--min-df', type=int, default=2)
    parser.add_argument('--top-words', type=int, default=8)
    parser.add_argument('--figures-dir', default='ml/figures',
                        help='folder untuk grafik PNG (default ml/figures)')
    parser.add_argument('--no-figures', action='store_true', help='lewati pembuatan grafik')
    parser.add_argument('--verbose', action='store_true',
                        help='tambah tabel semua konfigurasi (bawaan: cetak dua baris akurasi saja)')
    args = parser.parse_args()

    if not args.features_out:
        args.features_out = args.out.replace('.json', '-fitur.txt')

    texts, y, groups = load_dataset(args.csv)
    vectorizer = build_vectorizer(args.max_features, args.min_df)
    X = vectorizer.fit_transform(texts)
    vocabulary = np.array(vectorizer.get_feature_names_out())
    total_features = X.shape[1]

    folds = feasible_folds(y, groups, args.folds)
    if args.verbose:
        print(f'Data: {X.shape[0]} soal, {len(set(y))} kelas, {total_features} fitur kata, '
              f'{folds} lipatan sadar grup.')

    grid = list(dict.fromkeys(min(candidate, total_features) for candidate in args.candidates))
    trials = [evaluate(None, X, y, groups, folds, args.seed)]
    trials += [evaluate(k, X, y, groups, folds, args.seed) for k in grid]
    trials = [trial for trial in trials if trial['features'] > 0]
    base = trials[0]
    selection_trials = trials[1:]
    best = max(selection_trials, key=lambda trial: trial['macroF1']) if selection_trials else base
    # Aturan pemilihan: kalau selisih akurasi masih di dalam simpangan baku (setara secara
    # statistik), pilih konfigurasi dengan fitur lebih sedikit.
    tie_limit = max(base['accuracyStd'], best['accuracyStd'])
    recommended = 'selected' if best['accuracy'] >= base['accuracy'] - tie_limit else 'base'
    gap = f'{base["accuracy"] - best["accuracy"]:.4f}'.replace('.', ',')
    limit = f'{tie_limit:.4f}'.replace('.', ',')
    if recommended == 'selected':
        reason = f'akurasi setara (selisih {gap} masih di dalam simpangan baku ± {limit}) dengan fitur jauh lebih sedikit'
    else:
        reason = f'akurasi seleksi lebih rendah di luar simpangan baku (selisih {gap} > ± {limit})'

    if args.verbose:
        print('')
        header = f'{"Konfigurasi":<30}{"Fitur":>8}{"Akurasi":>20}{"Macro-F1":>20}'
        print(header)
        print('-' * len(header))
        for trial in trials:
            name = 'Base: seluruh fitur' if trial['k'] is None else f'Chi-kuadrat top-{trial["k"]}'
            accuracy = f'{trial["accuracy"]:.4f} ± {trial["accuracyStd"]:.4f}'
            macro = f'{trial["macroF1"]:.4f} ± {trial["macroF1Std"]:.4f}'
            print(f'{name:<30}{trial["features"]:>8}{accuracy:>20}{macro:>20}')
        print('')

    # Prediksi di luar lipatan untuk matriks konfusi dan laporan per kelas.
    best_k = best['k'] if recommended == 'selected' else None
    splitter = StratifiedGroupKFold(n_splits=folds, shuffle=True, random_state=args.seed)
    prediction = np.empty(len(y), dtype=object)
    for train_index, test_index in splitter.split(X, y, groups):
        model = build_pipeline(best_k, args.seed).fit(X[train_index], y[train_index])
        prediction[test_index] = model.predict(X[test_index])
    labels = sorted(set(y.tolist()))
    report = classification_report(y, prediction, labels=labels, output_dict=True, zero_division=0)
    matrix = confusion_matrix(y, prediction, labels=labels)

    # Kata terpilih + kata paling berpengaruh per kelas (bobot model linear).
    final = build_pipeline(best['k'], args.seed).fit(X, y)
    if 'select' in final.named_steps:
        selected = vocabulary[final.named_steps['select'].get_support()]
    else:
        selected = vocabulary
    coefficients = final.named_steps['clf'].coef_
    if coefficients.shape[1] != len(selected):
        raise SystemExit('Jumlah bobot model tidak cocok dengan jumlah fitur terpilih.')
    top_words = {}
    for index, label in enumerate(labels):
        weights = coefficients[index] if coefficients.shape[0] > 1 else coefficients[0]
        top_words[label] = [str(word) for word in selected[np.argsort(weights)[::-1][:args.top_words]]]

    figure_paths = []
    if not args.no_figures:
        os.makedirs(args.figures_dir, exist_ok=True)
        figure_paths = [
            save_accuracy_figure(trials, base['majorityBaseline'],
                                 os.path.join(args.figures_dir, 'akurasi-vs-jumlah-kata.png')),
            save_confusion_figure(matrix, labels,
                                  os.path.join(args.figures_dir, 'matriks-konfusi.png')),
            save_per_class_figure(report, labels,
                                  os.path.join(args.figures_dir, 'per-bidang.png')),
        ]

    with open(args.features_out, 'w', encoding='utf-8') as handle:
        handle.write(f'Akurasi Base Model ( {total_features} fitur): {base["accuracy"]:.4f}\n')
        handle.write(f'Akurasi Seleksi Fitur ( {best["features"]} fitur): {best["accuracy"]:.4f}\n')
        handle.write(f'Fitur terpilih: {len(selected)} kata, urut abjad:\n')
        for word in sorted(str(word) for word in selected):
            handle.write(f'{word}\n')

    result = {
        'dataset': args.csv,
        'model': 'LinearSVC',
        'selection': 'chi2 (SelectKBest)',
        'rows': int(X.shape[0]),
        'vocabulary': int(total_features),
        'folds': int(folds),
        'seed': args.seed,
        'labels': labels,
        'base': base,
        'selected': best,
        'recommended': recommended,
        'recommendedReason': reason,
        'trials': trials,
        'perClass': report,
        'confusionMatrix': matrix.tolist(),
        'selectedFeatures': [str(word) for word in sorted(selected)],
        'topWords': top_words,
        'figures': figure_paths,
    }
    with open(args.out, 'w', encoding='utf-8') as handle:
        json.dump(result, handle, indent=2, ensure_ascii=False)

    print(f'Akurasi Base Model ( {total_features} fitur): {base["accuracy"]:.4f}')
    print(f'Akurasi Seleksi Fitur ( {best["features"]} fitur): {best["accuracy"]:.4f}')
    if args.verbose:
        print(f'\nDirekomendasikan: {"seleksi chi-kuadrat" if recommended == "selected" else "base (seluruh fitur)"} '
              f'| {reason}')
        print(f'Baseline kelas terbanyak: {base["majorityBaseline"]:.4f}')
        print(f'JSON: {args.out} | fitur: {args.features_out}')
        for path in figure_paths:
            print(f'Grafik: {path}')


if __name__ == '__main__':
    main()
