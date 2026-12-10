# Harmony IEEE paper, version 3 (Dec 2026)

- `Harmony_IEEE_Paper_v3.tex` is the IEEEtran conference source. The compiled paper is `../Harmony_IEEE_Paper_v3.pdf`; the Word copy is `../Harmony_IEEE_Paper_v3.docx`.
- Every number comes from `../Harmony_Evaluation/results/*.json` (see `../Harmony_Evaluation/RESULTS.md`) and the chatbot safety test in `../Harmony_Dashboard/tests/safety-eval/`.

Rebuild:
```
python scripts/make_paper_figs.py ../Harmony_Evaluation/results figs   # figures (matplotlib)
latexmk -pdf Harmony_IEEE_Paper_v3.tex                                 # PDF (also works on Overleaf: upload the .tex and figs/)
python scripts/tex2blocks.py Harmony_IEEE_Paper_v3.tex Harmony_IEEE_Paper_v3.aux blocks.json
node scripts/build_docx.js blocks.json figs ../Harmony_IEEE_Paper_v3.docx   # Word copy (npm package docx)
```
