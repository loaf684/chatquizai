# QuizBot AI

QuizBot generates Indonesian multiple-choice quizzes and study tips with the Gemini API.

## Deploy on Vercel

1. Import `https://github.com/loaf684/chatquizai` as a project in Vercel.
2. In **Project Settings → Environment Variables**, add `GEMINI_API_KEY` with a key from Google AI Studio. Do not commit the key or put it in browser code.
3. Optionally add `GEMINI_MODEL` (defaults to `gemini-3.5-flash-lite`).
4. Deploy or redeploy the project.

The production frontend is `index.html`, and Vercel serves the `/api` directory as serverless functions. `scripts/dev-server.js` runs the same app locally; older standalone demos are kept in `prototypes/`.

```text
.
├── index.html             # Production quiz UI
├── api/                   # Vercel serverless endpoints
├── lib/                   # Gemini API integration and prompt definitions
├── eval/                  # Model evaluation harness and metrics
├── ml/                    # scikit-learn + genetic-algorithm feature selection
├── docs/                  # Report material (NLP, model, data, accuracy)
├── prototypes/            # Older standalone demos
├── scripts/
│   └── dev-server.js      # Local development server
├── package.json           # Project metadata and local scripts
├── vercel.json            # Root route configuration
└── README.md
```

Quiz takers can choose 5, 10, or 15 questions and a difficulty level, then review each answer and explanation. The browser history keeps the last 20 attempts per topic and shows recent and best scores.

Quiz settings and up to 20 score attempts per topic are stored in the visitor's browser. History does not sync between devices or browsers.

## Run locally

Requires Node.js 18 or later.

```powershell
$env:GEMINI_API_KEY = "your-gemini-key"
npm run dev
```

Open `http://localhost:3000`. Never put an API key in an HTML file, commit it, or share it publicly. If a key is exposed, revoke it and create a replacement.

## Evaluate the model

`eval/` measures the quality of the quizzes the app actually generates, using the same prompts as production (`lib/prompts.js` is the single source of truth).

```bash
# Put GEMINI_API_KEY in .env at the project root (already gitignored)
node eval/run-eval.js --dry-run   # show the plan without calling the API
npm run eval                      # 120 questions + 20 re-answer probes (2 API calls each)
node eval/run-eval.js --judge     # add rubric scoring (1 extra call per sampled question)
node eval/run-eval.js --all       # full 525-question run (needs more quota)
npm test                          # metric formulas only, no API, under one second
```

Outputs:

- `eval/hasil.md` — tables ready to paste into a report: format accuracy, answer-key accuracy with a 4x4 confusion matrix, precision/recall/F1 per class, macro-F1, Cohen's kappa, Wilson confidence intervals, answer-position and option-length bias, rubric scores, latency and token usage.
- `eval/hasil.json` — raw run data, including every generated question and probe answer.

Because the model is pretrained and never fine-tuned here, accuracy is measured at inference time. Full explanation of the NLP pipeline, the model, the data layers, and the measurement method: `docs/laporan-nlp.md`.

Latest full run (`gemini-3.5-flash-lite`, 525 questions over 105 requests): **92.0% format accuracy**, **90.0% answer-key agreement** versus the 25% chance baseline (Cohen's kappa 0.846), 7.6% of requests returned unusable JSON, and the answer key is heavily position-biased (A/B/C/D = 115/202/146/22). Details: `eval/hasil.md`.

## scikit-learn experiment

The project's own accuracy lives in two places, and they measure different things.

**1. Generated quiz quality** — `eval/` (see above): format 92.0%, answer-key agreement 90.0%.

**2. Supporting text classifier** — `ml/`, trained on QuizBot's own output. The recommended pipeline is TF-IDF → chi-squared feature selection → LinearSVC, validated with group-aware folds:

```bash
node ml/build-dataset.js --in eval/hasil.json --label domain   # -> ml/dataset.csv
pip install scikit-learn numpy matplotlib
python ml/quiz_classifier.py --csv ml/dataset.csv               # -> ml/hasil-klasifikasi.json + ml/figures/*.png
python ml/build_naskah.py                                       # -> docs/naskah-akurasi.pdf (charts embedded)
```

The classifier also writes three figures to `ml/figures/`: accuracy versus feature count (with the majority-class baseline), the confusion matrix, and precision/recall/F1 per class. `build_naskah.py` embeds them into the report, so the numbers and the charts always come from the same run. Use `--no-figures` to skip chart generation.

Result: base model **0.9730 ± 0.0108** accuracy with all 2000 words, selected model **0.9709 ± 0.0180** with 1000 words (macro-F1 0.9722), against a 0.2989 majority-class baseline, in about one second. Report material: `docs/naskah-akurasi.pdf`.

The genetic-algorithm experiment from the reference template was evaluated and discarded: on identical data it does not beat a plain chi-squared filter, and enlarging its budget until it matches the all-features model does not help. What remains is the single pipeline above — one classifier, two accuracies.
