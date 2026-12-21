#!/usr/bin/env python3
"""Validate the static data bundle before it can be committed or deployed."""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from team_mapper import TEAMS


def validate(path: Path) -> None:
    data = json.loads(path.read_text(encoding="utf-8"))
    required = {"last_updated", "source_status", "sources", "games", "teams"}
    if not required.issubset(data):
        raise ValueError(f"Missing required top-level keys: {sorted(required - data.keys())}")
    if data["source_status"] not in {"live", "cached", "fallback_demo"}:
        raise ValueError("Invalid source_status.")
    if not isinstance(data["games"], list) or not isinstance(data["teams"], dict):
        raise ValueError("games must be a list and teams must be an object.")
    if not set(TEAMS).issubset(data["teams"]):
        raise ValueError("The bundle must include metrics for all 30 NBA teams.")
    for code in TEAMS:
        for split in ("2026", "last3"):
            metrics = data["teams"][code].get(split, {})
            if any(not isinstance(metrics.get(key), (int, float)) for key in ("oeff", "deff", "poss")):
                raise ValueError(f"Invalid {split} metrics for {code}.")
    for game in data["games"]:
        if not all(key in game for key in ("id", "slate_date", "start_time", "status", "home", "away")):
            raise ValueError(f"Invalid game record: {game.get('id', 'unknown')}")


if __name__ == "__main__":
    try:
        validate(Path(sys.argv[1] if len(sys.argv) > 1 else "public/data/nba_data.json"))
    except (OSError, ValueError, json.JSONDecodeError) as error:
        print(f"Data validation failed: {error}", file=sys.stderr)
        sys.exit(1)
    print("NBA data bundle is valid.")
