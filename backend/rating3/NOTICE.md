# Rating 3.0 (approx.) — source and licence

The model in this folder is a Python port of the HLTV Rating 3.02 approximation from
https://github.com/SamGu-NRX/cs2-stats (commit 8c99e70a6fd0f6816d03fabfec80caec87e97e21),
licensed GPL-3.0-only.

- `params.json`        — copied from `model/rating3/params.json` (rating curves, swing credit weights, duel/eco block)
- `winprob_model.json` — copied from `model/export/model.json` (CS2RB round win-probability model,
                          data: CS2RB v1.0, Bishop 2026, https://doi.org/10.5281/zenodo.22970589, CC BY 4.0)
- `winprob.py`, `engine.py` — ports of `model/export/winprob.ts`, `app/src/stats/swing.ts` and `app/src/stats/rating3.ts`

The coefficients were fitted on professional matches; on mix games and on maps outside the
model's seven (`winprob_model.json` → `maps`) the values are an approximation.
