"""CS2 round win probability (CS2RB logistic model), port of cs2-stats model/export/winprob.ts.

P(CT wins) = sigmoid(sum over terms of w * product of factors), with decided states answered by
the game rules. See NOTICE.md for the source.
"""
from __future__ import annotations

import json
import math
import re
from pathlib import Path

_FACTOR_RE = re.compile(r"^(map)=(de_[a-z0-9_]+)$|^([A-Za-z]+)(?:([=>])(-?\d+(?:\.\d+)?))?$")


def _load():
    raw = json.loads((Path(__file__).parent / "winprob_model.json").read_text())
    if raw.get("format") != "cs2-winprob-logit-terms" or raw.get("version") != 1:
        raise ValueError("winprob_model.json: unexpected format")
    terms = []
    for t in raw["terms"]:
        factors = []
        for s in t["f"]:
            m = _FACTOR_RE.match(s)
            if not m:
                raise ValueError(f"winprob_model.json: malformed factor {s!r}")
            if m.group(1):
                factors.append(("map", m.group(2), None))
            elif m.group(4) == "=":
                factors.append(("eq", m.group(3), float(m.group(5))))
            elif m.group(4) == ">":
                factors.append(("hinge", m.group(3), float(m.group(5))))
            else:
                factors.append(("value", m.group(3), None))
        terms.append((float(t["w"]), factors))
    return {
        "maps": set(raw["maps"]),
        "mapShare": raw["mapShare"],
        "bombSeconds": raw["terminal"]["bombSeconds"],
        "roundSeconds": raw["terminal"]["roundSeconds"],
        "terms": terms,
    }


MODEL = _load()


def is_modelled_map(map_name: str) -> bool:
    return map_name in MODEL["maps"]


def win_probability_ct(*, ct_alive: int, t_alive: int, ct_hp: float, t_hp: float,
                       ct_equip: float, t_equip: float, planted: bool,
                       seconds_since_plant: float | None, seconds_since_freeze_end: float,
                       map_name: str) -> float:
    """Probability (0-1) that CT wins the round from the given state."""
    since = (seconds_since_plant or 0.0) if planted else 0.0
    if ct_alive <= 0:
        return 0.0
    if t_alive <= 0 and not planted:
        return 1.0
    if planted and since >= MODEL["bombSeconds"]:
        return 0.0
    if not planted and seconds_since_freeze_end >= MODEL["roundSeconds"]:
        return 1.0

    ct_hp = min(max(ct_hp, 0.0), 100.0 * ct_alive)
    t_hp = min(max(t_hp, 0.0), 100.0 * t_alive)
    v = {
        "ctAlive": ct_alive,
        "tAlive": t_alive,
        "planted": 1 if planted else 0,
        "ctHpLost": ct_alive - ct_hp / 100.0,
        "tHpLost": t_alive - t_hp / 100.0,
        "ctEquipLog": math.log1p(max(ct_equip, 0.0) / 1000.0),
        "tEquipLog": math.log1p(max(t_equip, 0.0) / 1000.0),
        "elapsed": seconds_since_freeze_end,
        "sincePlant": since,
    }
    known = map_name in MODEL["maps"]
    z = 0.0
    for w, factors in MODEL["terms"]:
        val = w
        for kind, name, k in factors:
            if kind == "map":
                val *= (1.0 if map_name == name else 0.0) if known else MODEL["mapShare"][name]
            elif kind == "eq":
                val *= 1.0 if v[name] == k else 0.0
            elif kind == "hinge":
                val *= max(v[name] - k, 0.0)
            else:
                val *= v[name]
            if val == 0.0:
                break
        z += val
    return 1.0 / (1.0 + math.exp(-z))
