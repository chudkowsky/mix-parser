"""HLTV Rating 3.0 approximation (eco-adjusted inputs + round Swing), port of cs2-stats
app/src/stats/rating3.ts and swing.ts. See NOTICE.md for the source and model/rating3/SPEC.md there
for the reasoning behind every rule.

Entry point: compute_rating3(r3, kills, damages, blinds) -> {steamid: {...}}

`r3` is what parser.py collects next to the existing payload (it is stored as payload["r3_extra"]):
    {
      "tick_rate": 64,
      "map": "de_dust2",
      "rounds": [{
          "idx": 0,                     # = total_rounds_played during the round
          "freeze_end": int | None,     # tick
          "end": int,                   # round_end tick
          "winner": "CT" | "T" | None,
          "reason": str | None,         # round_end reason, informational
          "plant_tick": int | None,
          "defused": bool, "defuser": str | None,
          "exploded": bool,
          "players": {steamid: {"side": "CT"|"T", "equip": int|None, "group": str|None}},
      }, ...],
      "kill_groups": {"<tick>:<victim steamid>": [attacker_group, victim_group]},
    }
`kills`, `damages`, `blinds` are the payload's records (player_death, player_hurt, player_blind).
"""
from __future__ import annotations

import json
import math
from collections import defaultdict
from pathlib import Path

from .winprob import win_probability_ct

PARAMS = json.loads((Path(__file__).parent / "params.json").read_text())
_R = PARAMS["rating"]
_E = PARAMS["swing"]["event_credit"]
_DUEL = PARAMS["duel"]

if _R["basis"] != "per_side_piecewise_linear":
    raise ValueError(f"rating3: unsupported basis {_R['basis']!r}")

# Share of a side's rounds that must be rated for that side to get a rating (ours in cs2-stats, no fit)
MIN_VALUED_SHARE = 0.5
# eKAST: a traded death counts within this window (rating3.ts SWING_TRADE_WINDOW_S)
KAST_TRADE_WINDOW_S = PARAMS["swing"]["trade_window_seconds"]

# ── economy groups ──────────────────────────────────────────────────────────

ECO_GROUPS = ("sniper", "rifle1", "rifle2", "smg", "pistolPlus", "pistol")


def _norm(name: str) -> str:
    return "".join(ch for ch in str(name).lower() if ch.isalnum())


_GROUP_OF: dict[str, str] = {}


def _put(group: str, names: list[str]) -> None:
    for n in names:
        _GROUP_OF[_norm(n)] = group


# class names (weapon_xxx / event "weapon") and display names (inventory prop)
_put("sniper", ["awp", "g3sg1", "scar20", "AWP", "G3SG1", "SCAR-20"])
_put("rifle1", ["ak47", "m4a1", "m4a1_silencer", "m4a1_silencer_off", "aug", "sg556",
                "AK-47", "M4A4", "M4A1-S", "AUG", "SG 553"])
_put("rifle2", ["galilar", "famas", "ssg08", "Galil AR", "FAMAS", "SSG 08"])
_put("smg", ["mac10", "mp9", "mp7", "mp5sd", "ump45", "p90", "bizon", "nova", "xm1014", "sawedoff",
             "mag7", "m249", "negev", "MAC-10", "MP9", "MP7", "MP5-SD", "UMP-45", "P90", "PP-Bizon",
             "Nova", "XM1014", "Sawed-Off", "MAG-7", "M249", "Negev"])
_put("pistolPlus", ["deagle", "revolver", "p250", "fiveseven", "tec9", "cz75a", "elite",
                    "Desert Eagle", "R8 Revolver", "P250", "Five-SeveN", "Tec-9", "CZ75-Auto",
                    "Dual Berettas"])
_put("pistol", ["glock", "hkp2000", "usp_silencer", "usp_silencer_off", "Glock-18", "P2000", "USP-S"])

_RANK = {g: i for i, g in enumerate(ECO_GROUPS)}  # lower = stronger

# Group from equipment value when the player holds no primary (rating3.ts EQUIP_BANDS)
_EQUIP_BANDS = ((2400, "rifle2"), (1600, "smg"), (800, "pistolPlus"), (0, "pistol"))


def weapon_group(name) -> str | None:
    if not name:
        return None
    n = _norm(name)
    if n.startswith("weapon"):
        n = n[len("weapon"):]
    return _GROUP_OF.get(n)


def group_from_equip(equip) -> str | None:
    if equip is None:
        return None
    for lo, g in _EQUIP_BANDS:
        if equip >= lo:
            return g
    return "pistol"


def best_group(inventory, equip=None) -> str | None:
    """Strongest group among the held weapons that are not pistols, else from the equipment value."""
    best = None
    for w in inventory or []:
        g = weapon_group(w)
        if g and g not in ("pistol", "pistolPlus") and (best is None or _RANK[g] < _RANK[best]):
            best = g
    return best or group_from_equip(equip)


def _sigmoid(x: float) -> float:
    return 1.0 / (1.0 + math.exp(-x))


def kill_points(a: str, b: str, killer_side: str) -> float:
    """Eco-adjusted value of a kill by group a on group b; the death is charged the same value."""
    s = _DUEL["strength"]
    edge = _DUEL["ct_edge"] if killer_side == "CT" else -_DUEL["ct_edge"]
    return _DUEL["kill_points_scale"] * (1.0 - _sigmoid(s[a] - s[b] + edge))


# ── the rating curves ───────────────────────────────────────────────────────

_CURVES = {
    "ekpr": _R["curves"]["eKPR"],
    "eadr": _R["curves"]["eADR"],
    "edpr": _R["curves"]["eDPR"],
    "ekast": _R["curves"]["eKAST"],
    "swing": _R["curves"]["Swing"],
}
_KW = _R["kill_rounds"]


def _curve_at(c: dict, x: float) -> float:
    return c["slope"] * x + sum(sc * max(0.0, x - k) for k, sc in zip(c["knots"], c["slope_changes"]))


def side_rating(inp: dict, side: str) -> float:
    """One side's Rating 3.0 from its inputs (ekast in %, swing in percentage points, k2..k5 as 0-1 shares)."""
    v = _R["intercept"] + (_R["ct_offset"] if side == "CT" else 0.0)
    for f, c in _CURVES.items():
        v += _curve_at(c, inp[f])
    v += _KW["K2"] * inp["k2"] + _KW["K3"] * inp["k3"] + _KW["K4"] * inp["k4"] + _KW["K5"] * inp["k5"]
    return v


# ── helpers ─────────────────────────────────────────────────────────────────

def _sid(v) -> str | None:
    if v is None:
        return None
    s = str(v)
    if s in ("", "None", "nan", "0"):
        return None
    if s.endswith(".0"):
        s = s[:-2]
    return s


def _side(team) -> str | None:
    if team in ("CT", 3):
        return "CT"
    if team in ("TERRORIST", "T", 2):
        return "T"
    return None


def _int(v):
    try:
        if v is None or (isinstance(v, float) and math.isnan(v)):
            return None
        return int(v)
    except (TypeError, ValueError):
        return None


def _evenly(players, total: float) -> list[tuple[str, float]]:
    players = list(players)
    return [(p, total / len(players)) for p in players] if players else []


# ── main ────────────────────────────────────────────────────────────────────

def compute_rating3(r3: dict, kills: list, damages: list, blinds: list) -> dict:
    tick_rate = r3.get("tick_rate") or 64
    map_name = r3.get("map") or ""
    kill_groups = r3.get("kill_groups") or {}
    window = _E["trade_window_seconds"] * tick_rate
    kast_window = KAST_TRADE_WINDOW_S * tick_rate

    kills_by = defaultdict(list)
    for k in kills:
        ri = _int(k.get("total_rounds_played"))
        if ri is not None:
            kills_by[ri].append(k)
    dmg_by = defaultdict(list)
    for d in damages:
        ri = _int(d.get("total_rounds_played"))
        if ri is not None:
            dmg_by[ri].append(d)
    blind_by = defaultdict(list)
    for b in blinds or []:
        ri = _int(b.get("total_rounds_played"))
        if ri is not None:
            blind_by[ri].append(b)

    # per player, per side: summed inputs over rated rounds
    acc = defaultdict(lambda: {s: defaultdict(float) for s in ("CT", "T")})

    for rnd in r3.get("rounds", []):
        ri = rnd["idx"]
        players = {sid: p for sid, p in (rnd.get("players") or {}).items() if p.get("side") in ("CT", "T")}
        if not players:
            continue
        side_of = {sid: p["side"] for sid, p in players.items()}
        freeze_group = {sid: (p.get("group") or group_from_equip(p.get("equip"))) for sid, p in players.items()}
        end_tick = rnd.get("end")
        winner = rnd.get("winner")

        # ── kill facts ──
        facts = []
        for k in sorted(kills_by.get(ri, []), key=lambda r: r.get("tick") or 0):
            vic = _sid(k.get("user_steamid"))
            if vic is None or vic not in side_of:
                continue
            atk = _sid(k.get("attacker_steamid"))
            asst = _sid(k.get("assister_steamid"))
            vs = side_of[vic]
            ks = side_of.get(atk) if atk else None
            enemy = atk is not None and atk != vic and ks is not None and ks != vs
            tick = int(k.get("tick") or 0)
            kg = kill_groups.get(f"{tick}:{vic}") or [None, None]
            a_group = (kg[0] or freeze_group.get(atk)) if enemy else None
            v_group = (kg[1] or freeze_group.get(vic)) if enemy else None
            facts.append({
                "tick": tick, "killer": atk if enemy else None, "victim": vic, "victim_side": vs,
                "killer_side": ks if enemy else None, "enemy": enemy,
                "assister": asst if (asst in side_of and side_of[asst] != vs) else None,
                "flash_assist": bool(k.get("assistedflash")),
                "points": kill_points(a_group, v_group, ks) if enemy and a_group and v_group else None,
            })
        enemy_deaths = [f for f in facts if f["enemy"]]
        # traded: the victim's killer died to a teammate of the victim within the window
        for f in facts:
            f["traded"] = f["enemy"] and any(
                d["victim"] == f["killer"] and d["tick"] >= f["tick"] and d["tick"] - f["tick"] <= kast_window
                for d in enemy_deaths)

        # ── damage, HP-capped with our own HP tracking ──
        hp_track = {sid: 100.0 for sid in players}
        dmg_rows = []
        for d in sorted(dmg_by.get(ri, []), key=lambda r: r.get("tick") or 0):
            vic = _sid(d.get("user_steamid"))
            atk = _sid(d.get("attacker_steamid"))
            raw = float(d.get("dmg_health") or 0)
            before = hp_track.get(vic, 100.0) if vic else 100.0
            capped = min(raw, before)
            after = d.get("health")
            after = float(after) if isinstance(after, (int, float)) and not math.isnan(after) else before - capped
            if vic in hp_track:
                hp_track[vic] = max(0.0, after)
            enemy = (atk in side_of and vic in side_of and side_of[atk] != side_of[vic])
            dmg_rows.append({"tick": int(d.get("tick") or 0), "attacker": atk, "victim": vic,
                             "dmg": capped, "after": max(0.0, after), "enemy": enemy})

        # ── eco adjustment (rating3.ts ecoAdjust) ──
        unknown = set()
        for f in facts:
            if f["enemy"] and f["points"] is None:
                unknown.update([f["killer"], f["victim"]])
                if f["assister"] and not f["flash_assist"]:
                    unknown.add(f["assister"])
        eco_dmg = defaultdict(float)
        for d in dmg_rows:
            if not d["enemy"]:
                continue
            ga, gb = freeze_group.get(d["attacker"]), freeze_group.get(d["victim"])
            if ga and gb:
                eco_dmg[d["attacker"]] += d["dmg"] * kill_points(ga, gb, side_of[d["attacker"]])
            else:
                unknown.add(d["attacker"])

        died = {f["victim"] for f in facts}
        eco = {}
        for sid in players:
            if sid in unknown:
                continue
            m = {"kills": 0.0, "deaths": 0.0, "dmg": eco_dmg.get(sid, 0.0), "kast": 0.0}
            kast = 0.0
            for f in facts:
                if f["enemy"] and f["killer"] == sid:
                    m["kills"] += f["points"]
                    kast = max(kast, f["points"])
                if f["enemy"] and f["assister"] == sid and not f["flash_assist"]:
                    kast = max(kast, f["points"])
                if f["victim"] == sid:
                    if f["enemy"]:
                        m["deaths"] += f["points"]
                    if f["traded"]:
                        kast = max(kast, 1.0)
            if winner and side_of[sid] == winner and sid not in died:
                kast = max(kast, 1.0)
            m["kast"] = kast
            eco[sid] = m

        # ── multi-kill rounds (raw) ──
        kcount = defaultdict(int)
        for f in facts:
            if f["enemy"]:
                kcount[f["killer"]] += 1

        # ── swing ──
        swing = _round_swing(rnd, players, side_of, facts, enemy_deaths, dmg_rows, blind_by.get(ri, []),
                             tick_rate, window, map_name)

        if swing is None:
            continue
        for sid in players:
            if sid not in eco:
                continue
            s = side_of[sid]
            a = acc[sid][s]
            a["rounds"] += 1
            e = eco[sid]
            a["ekills"] += e["kills"]
            a["edeaths"] += e["deaths"]
            a["edmg"] += e["dmg"]
            a["ekast"] += e["kast"]
            a["swing"] += swing.get(sid, 0.0)
            n = kcount.get(sid, 0)
            if n >= 2:
                a["k" + str(min(n, 5))] += 1

    # side totals of all rounds per player (for the "half rated" rule)
    side_rounds = defaultdict(lambda: {"CT": 0, "T": 0})
    for rnd in r3.get("rounds", []):
        for sid, p in (rnd.get("players") or {}).items():
            if p.get("side") in ("CT", "T"):
                side_rounds[sid][p["side"]] += 1

    out = {}
    for sid, sides in side_rounds.items():
        total_rounds = sides["CT"] + sides["T"]
        parts = []
        for s in ("CT", "T"):
            a = acc[sid][s] if sid in acc else None
            n = a["rounds"] if a else 0
            if not n or n < MIN_VALUED_SHARE * sides[s]:
                continue
            inp = {
                "ekpr": a["ekills"] / n, "edpr": a["edeaths"] / n, "eadr": a["edmg"] / n,
                "ekast": 100.0 * a["ekast"] / n, "swing": 100.0 * a["swing"] / n,
                "k2": a["k2"] / n, "k3": a["k3"] / n, "k4": a["k4"] / n, "k5": a["k5"] / n,
            }
            parts.append((s, n, inp, side_rating(inp, s)))
        n_all = sum(p[1] for p in parts)
        res = {"rating3": None, "ct_rating3": None, "t_rating3": None, "r3_rounds": int(n_all),
               "swing": None, "ekpr": None, "edpr": None, "eadr": None, "ekast": None}
        for s, n, inp, r in parts:
            res["ct_rating3" if s == "CT" else "t_rating3"] = round(r, 4)
        if parts and n_all >= MIN_VALUED_SHARE * total_rounds:
            mean = lambda get: sum(p[1] * get(p) for p in parts) / n_all  # noqa: E731
            res["rating3"] = round(mean(lambda p: p[3]), 4)
            res["swing"] = round(mean(lambda p: p[2]["swing"]), 3)
            res["ekpr"] = round(mean(lambda p: p[2]["ekpr"]), 3)
            res["edpr"] = round(mean(lambda p: p[2]["edpr"]), 3)
            res["eadr"] = round(mean(lambda p: p[2]["eadr"]), 1)
            res["ekast"] = round(mean(lambda p: p[2]["ekast"]), 1)
        out[sid] = res
    return out


def _round_swing(rnd, players, side_of, facts, enemy_deaths, dmg_rows, blinds, tick_rate, window, map_name):
    """Each player's swing (win-probability fraction) in one round, or None when the round cannot be valued."""
    winner = rnd.get("winner")
    fe = rnd.get("freeze_end")
    end_tick = rnd.get("end")
    if winner not in ("CT", "T") or fe is None:
        return None

    equip = {"CT": 0.0, "T": 0.0}
    known_equip = {"CT": 0, "T": 0}
    for sid, p in players.items():
        if p.get("equip") is not None:
            equip[p["side"]] += float(p["equip"])
            known_equip[p["side"]] += 1
    if not known_equip["CT"] or not known_equip["T"]:
        return None

    alive = {"CT": {s for s, sd in side_of.items() if sd == "CT"}, "T": {s for s, sd in side_of.items() if sd == "T"}}
    if len(alive["CT"]) > 5 or len(alive["T"]) > 5 or not alive["CT"] or not alive["T"]:
        return None
    hp = {sid: 100.0 for sid in side_of}
    state = {"planted": False, "plant_tick": None}
    dmg_i = [0]

    def at(tick):
        while dmg_i[0] < len(dmg_rows) and dmg_rows[dmg_i[0]]["tick"] <= tick:
            d = dmg_rows[dmg_i[0]]
            if d["victim"] in hp:
                hp[d["victim"]] = d["after"]
            dmg_i[0] += 1
        hp_side = {s: sum(min(100.0, hp.get(p, 100.0)) for p in alive[s]) for s in ("CT", "T")}
        p_ct = win_probability_ct(
            ct_alive=len(alive["CT"]), t_alive=len(alive["T"]), ct_hp=hp_side["CT"], t_hp=hp_side["T"],
            ct_equip=equip["CT"], t_equip=equip["T"], planted=state["planted"],
            seconds_since_plant=max(0.0, (tick - state["plant_tick"]) / tick_rate) if state["planted"] else None,
            seconds_since_freeze_end=max(0.0, (tick - fe) / tick_rate), map_name=map_name)
        return 1.0 - p_ct  # P(T wins)

    def p_side(p_t, s):
        return p_t if s == "T" else 1.0 - p_t

    credit = defaultdict(float)
    history = []  # [{"dT": float, "credits": [(sid, v)]}]
    plant_at = None
    alive_at_plant = None

    def credited(cr):
        for pl, v in cr:
            credit[pl] += v

    def replay(d_t):
        same = [h for h in history if h["dT"] != 0 and math.copysign(1, h["dT"]) == math.copysign(1, d_t)]
        tot = sum(abs(h["dT"]) for h in same)
        if tot > 0:
            return [(pl, v * abs(d_t) / tot) for h in same for pl, v in h["credits"]]
        gainer = "T" if d_t > 0 else "CT"
        loser = "CT" if gainer == "T" else "T"
        return _evenly(alive[gainer], abs(d_t)) + _evenly(alive[loser], -abs(d_t))

    p_t = at(fe)
    # events: deaths up to round end, then the plant (a death sorts before a plant on the same tick)
    events = [("kill", f["tick"], f) for f in facts if end_tick is None or f["tick"] <= end_tick]
    plant_tick = rnd.get("plant_tick")
    if plant_tick is not None and (end_tick is None or plant_tick <= end_tick):
        events.append(("plant", plant_tick, None))
    events.sort(key=lambda e: (e[1], 0 if e[0] == "kill" else 1))

    for kind, tick, f in events:
        if kind == "plant":
            state["planted"] = True
            state["plant_tick"] = tick
            p = at(tick)
            cr = replay(p - p_t)
            credited(cr)
            plant_at = len(history)
            alive_at_plant = {"CT": set(alive["CT"]), "T": set(alive["T"])}
            history.append({"dT": p - p_t, "credits": cr})
            p_t = p
            continue

        vs = f["victim_side"]
        if f["victim"] not in alive[vs]:
            continue
        alive[vs].discard(f["victim"])
        gainer = "CT" if vs == "T" else "T"
        p = at(tick)
        delta = p_side(p, gainer) - p_side(p_t, gainer)
        p_t = p

        shares = []
        for d in dmg_rows:
            if d["tick"] > tick or d["victim"] != f["victim"] or not d["enemy"]:
                continue
            if d["attacker"] is None or side_of.get(d["attacker"]) != gainer:
                continue
            shares.append((d["attacker"], d["dmg"]))
        failed = None
        if f["enemy"] and f["killer"] is not None:
            shares.append((f["killer"], _E["kill_weight"]))
            flashers = set()
            for b in blinds:
                bt = int(b.get("tick") or 0)
                secs = float(b.get("blind_duration") or 0)
                if bt > tick or tick > bt + secs * tick_rate:
                    continue
                if _sid(b.get("user_steamid")) != f["victim"]:
                    continue
                a = _sid(b.get("attacker_steamid"))
                if a is not None and a != f["killer"] and side_of.get(a) == gainer:
                    flashers.add(a)
            for a in flashers:
                shares.append((a, _E["flash_weight"]))
            traded = next((d for d in enemy_deaths
                           if d["killer"] == f["victim"] and d["victim_side"] == gainer
                           and d["tick"] <= tick and tick - d["tick"] <= window), None)
            if traded:
                shares.append((traded["victim"], _E["trade_weight"]))
            failed = next((d for d in enemy_deaths
                           if d["killer"] == f["killer"] and d["victim_side"] == vs
                           and tick < d["tick"] <= tick + window), None)

        credits = []
        total = sum(w for _, w in shares)
        gain = max(0.0, delta)
        if total > 0:
            for pl, w in shares:
                credits.append((pl, gain * w / total))
        debits = ([(f["victim"], _E["victim_weight"]), (failed["victim"], _E["failed_trade_weight"])]
                  if failed else [(f["victim"], 1.0)])
        dsum = sum(w for _, w in debits)
        for pl, w in debits:
            credits.append((pl, -delta * w / dsum))
        credited(credits)
        history.append({"dT": delta if gainer == "T" else -delta, "credits": credits})

    # ── round end ──
    loser = "CT" if winner == "T" else "T"
    rest = 1.0 - p_side(p_t, winner)
    sign = 1 if winner == "T" else -1
    everyone = {s: [sid for sid, sd in side_of.items() if sd == s] for s in ("CT", "T")}

    def or_all(group, s):
        return list(group) if group else everyone[s]

    def winners_since_plant(amount):
        if plant_at is None:
            return []
        pos = [(pl, v) for h in history[plant_at + 1:] if h["dT"] != 0 and math.copysign(1, h["dT"]) == sign
               for pl, v in h["credits"] if v > 0]
        tot = sum(v for _, v in pos)
        return [(pl, amount * v / tot) for pl, v in pos] if tot > 0 else []

    timed_out = (winner == "CT" and plant_at is None and len(alive["T"]) > 0)
    if rest != 0:
        defuser = rnd.get("defuser")
        if rnd.get("defused") and defuser and plant_at is not None:
            replayed = winners_since_plant(rest * (1 - _E["defuse_share"]))
            own = rest * _E["defuse_share"] if replayed else rest
            losers = or_all(alive_at_plant[loser] if alive_at_plant else None, loser)
            credited([(defuser, own)] + replayed + _evenly(losers, -rest))
        elif rnd.get("exploded") and not rnd.get("defused"):
            replayed = winners_since_plant(rest)
            winners = replayed or _evenly(or_all(alive[winner], winner), rest)
            credited(winners + _evenly(or_all(alive[loser], loser), -rest))
        elif timed_out and alive[winner]:
            credited(_evenly(alive[winner], rest) + _evenly(or_all(alive[loser], loser), -rest))
        else:
            credited(replay(sign * rest))

    return dict(credit)
