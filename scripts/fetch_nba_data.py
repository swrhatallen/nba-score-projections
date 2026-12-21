#!/usr/bin/env python3
"""Fetch SofaScore schedules and TeamRankings metrics into one static JSON snapshot."""

from __future__ import annotations

import json
import logging
import os
import re
import sys
from abc import ABC, abstractmethod
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import requests
from bs4 import BeautifulSoup

from projection import project
from team_mapper import TEAMS, canonical_name, team_code

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "public" / "data" / "nba_data.json"
ISTANBUL = ZoneInfo("Europe/Istanbul")
LOGGER = logging.getLogger("nba_data")
HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; NBAScoreProjection/1.0; +https://github.com/swrhatallen/nba-score-projections)",
    "Accept": "application/json,text/html,application/xhtml+xml",
}

STAT_PAGES = {
    "oeff": ("offensive-efficiency", ("offensive efficiency", "offensive efficiency per possession")),
    "deff": ("defensive-efficiency", ("defensive efficiency", "defensive efficiency per possession")),
    "poss": ("possessions-per-game", ("possessions per game", "possessions per game")),
}


class Provider(ABC):
    """Provider interface; additional authenticated providers can implement this contract."""

    @abstractmethod
    def fetch(self):
        raise NotImplementedError


class SofaScoreProvider(Provider):
    base_url = "https://www.sofascore.com/api/v1/sport/basketball/scheduled-events"

    def __init__(self, session: requests.Session | None = None):
        self.session = session or requests.Session()
        self.session.headers.update(HEADERS)

    def fetch(self, dates: list[date]) -> list[dict]:
        games = []
        for slate_date in dates:
            response = self.session.get(
                f"{self.base_url}/{slate_date.isoformat()}", timeout=25
            )
            response.raise_for_status()
            payload = response.json()
            events = payload.get("events")
            if not isinstance(events, list):
                raise ValueError(f"SofaScore response for {slate_date} has no events list.")
            games.extend(
                event_to_game(event, slate_date)
                for event in events
                if is_nba_event(event)
            )
        if not games:
            raise ValueError("SofaScore returned no NBA events for the requested three-day window.")
        return list({game["id"]: game for game in games}.values())


class TeamRankingsProvider(Provider):
    base_url = "https://www.teamrankings.com/nba/stat/"

    def __init__(self, session: requests.Session | None = None):
        self.session = session or requests.Session()
        self.session.headers.update(HEADERS)

    def fetch(self) -> dict[str, dict]:
        teams: dict[str, dict] = {}
        for metric, (slug, _labels) in STAT_PAGES.items():
            response = self.session.get(f"{self.base_url}{slug}", timeout=25)
            response.raise_for_status()
            parsed = parse_teamrankings_table(response.text, metric)
            for code, values in parsed.items():
                teams.setdefault(code, {})[metric] = values
        missing = sorted(set(TEAMS) - set(teams))
        incomplete = sorted(code for code, stats in teams.items() if len(stats) != 3)
        if missing or incomplete or len(teams) != 30:
            raise ValueError(
                f"TeamRankings team coverage is incomplete (missing={missing}, incomplete={incomplete})."
            )
        return teams


def _to_float(text: str) -> float | None:
    value = text.strip().replace(",", "")
    if not value or value in {"-", "—", "N/A"}:
        return None
    try:
        return float(value)
    except ValueError:
        return None


def _column_index(headers: list[str], expected: str) -> int:
    compact = [re.sub(r"\s+", " ", label.strip().lower()) for label in headers]
    if expected == "2026":
        choices = ("2026", "season")
    else:
        choices = ("last 3", "last three")
    for idx, label in enumerate(compact):
        if any(choice == label or choice in label for choice in choices):
            return idx
    raise ValueError(f"TeamRankings table is missing the required '{expected}' column.")


def parse_teamrankings_table(html: str, metric: str) -> dict[str, dict[str, float]]:
    soup = BeautifulSoup(html, "html.parser")
    table = soup.select_one("table#DataTables_Table_0") or soup.select_one("table.data-table")
    if table is None:
        table = soup.find("table")
    if table is None:
        raise ValueError(f"TeamRankings {metric} page has no data table.")

    header_row = table.select_one("thead tr")
    if header_row is None:
        raise ValueError(f"TeamRankings {metric} table has no header row.")
    headers = [cell.get_text(" ", strip=True) for cell in header_row.find_all(["th", "td"])]
    season_col = _column_index(headers, "2026")
    last3_col = _column_index(headers, "Last 3")
    results: dict[str, dict[str, float]] = {}

    for row in table.select("tbody tr"):
        cells = row.find_all(["td", "th"])
        if len(cells) <= max(season_col, last3_col):
            continue
        name = cells[0].get_text(" ", strip=True)
        code = team_code(name)
        if code is None:
            LOGGER.warning("Unmatched TeamRankings team name: %s", name)
            continue
        season = _to_float(cells[season_col].get_text(" ", strip=True))
        last3 = _to_float(cells[last3_col].get_text(" ", strip=True))
        if season is None or last3 is None or season <= 0 or last3 <= 0:
            raise ValueError(f"Invalid {metric} values for {name}.")
        results[code] = {"value": season, "last3": last3}
    if len(results) != 30:
        raise ValueError(f"TeamRankings {metric} table yielded {len(results)} of 30 mapped teams.")
    return results


def event_to_game(event: dict, slate_date: date) -> dict:
    home = event.get("homeTeam") or {}
    away = event.get("awayTeam") or {}
    home_name = str(home.get("name") or home.get("shortName") or "Unknown")
    away_name = str(away.get("name") or away.get("shortName") or "Unknown")
    home_code = team_code(home_name) or team_code(str(home.get("shortName") or ""))
    away_code = team_code(away_name) or team_code(str(away.get("shortName") or ""))
    timestamp = event.get("startTimestamp")
    if not isinstance(timestamp, (int, float)):
        raise ValueError(f"SofaScore event {event.get('id')} has no valid start timestamp.")
    start = datetime.fromtimestamp(timestamp, timezone.utc)
    status_type = str((event.get("status") or {}).get("type", "notstarted")).lower()
    status = {
        "inprogress": "live",
        "finished": "final",
        "notstarted": "scheduled",
    }.get(status_type, "scheduled")
    return {
        "id": str(event.get("id", f"{slate_date}-{away_name}-{home_name}")),
        "slate_date": start.astimezone(ISTANBUL).date().isoformat(),
        "start_time": start.isoformat().replace("+00:00", "Z"),
        "status": status,
        "home": {"code": home_code, "name": canonical_name(home_code) if home_code else home_name},
        "away": {"code": away_code, "name": canonical_name(away_code) if away_code else away_name},
        "score": {
            "home": event.get("homeScore", {}).get("current"),
            "away": event.get("awayScore", {}).get("current"),
        },
        "mapping_error": [name for name, code in ((home_name, home_code), (away_name, away_code)) if code is None],
    }


def is_nba_event(event: dict) -> bool:
    tournament = event.get("tournament") or {}
    unique_tournament = tournament.get("uniqueTournament") or {}
    return unique_tournament.get("id") == 132 or tournament.get("id") == 132


def dates_in_istanbul(now: datetime | None = None) -> list[date]:
    today = (now or datetime.now(ISTANBUL)).astimezone(ISTANBUL).date()
    return [today + timedelta(days=offset) for offset in (-1, 0, 1)]


def _valid_snapshot(data: object) -> bool:
    if not isinstance(data, dict) or not isinstance(data.get("games"), list):
        return False
    teams = data.get("teams")
    if not isinstance(teams, dict) or len(teams) != 30:
        return False
    for code in TEAMS:
        if not isinstance(teams.get(code), dict):
            return False
        for split in ("2026", "last3"):
            metrics = teams[code].get(split)
            if not isinstance(metrics, dict) or any(
                not isinstance(metrics.get(metric), (int, float))
                for metric in ("oeff", "deff", "poss")
            ):
                return False
    return True


def _team_bundle(source: dict[str, dict]) -> dict[str, dict]:
    teams = {}
    for code, (_name, _aliases) in TEAMS.items():
        metrics = source[code]
        teams[code] = {
            "name": canonical_name(code),
            "2026": {metric: metrics[metric]["value"] for metric in ("oeff", "deff", "poss")},
            "last3": {metric: metrics[metric]["last3"] for metric in ("oeff", "deff", "poss")},
        }
    return teams


def add_projections(games: list[dict], teams: dict[str, dict]) -> list[dict]:
    for game in games:
        game["projections"] = {}
        home, away = game["home"]["code"], game["away"]["code"]
        if home not in teams or away not in teams:
            game["mapping_error"] = game.get("mapping_error", []) or [home or "home", away or "away"]
            continue
        for split in ("2026", "last3"):
            h, a = teams[home][split], teams[away][split]
            projection = project(
                h["oeff"], h["deff"], h["poss"], a["oeff"], a["deff"], a["poss"]
            )
            game["projections"][split] = {
                "home": round(projection.home, 4),
                "away": round(projection.away, 4),
            }
    return games


def _read_existing() -> dict | None:
    try:
        data = json.loads(OUTPUT.read_text(encoding="utf-8"))
        return data if _valid_snapshot(data) else None
    except (OSError, json.JSONDecodeError):
        return None


def collect() -> dict:
    existing = _read_existing()
    dates = dates_in_istanbul()
    health = {}
    games = None
    teams = None

    try:
        games = SofaScoreProvider().fetch(dates)
        health["sofascore"] = {"status": "live", "message": None}
    except (requests.RequestException, ValueError, KeyError, TypeError) as error:
        LOGGER.error("SofaScore fetch failed: %s", error)
        health["sofascore"] = {"status": "cached", "message": str(error)}

    try:
        teams = _team_bundle(TeamRankingsProvider().fetch())
        health["teamrankings"] = {"status": "live", "message": None}
    except (requests.RequestException, ValueError, KeyError, TypeError) as error:
        LOGGER.error("TeamRankings fetch failed: %s", error)
        health["teamrankings"] = {"status": "cached", "message": str(error)}

    if existing is not None:
        games = games if games else existing["games"]
        teams = teams if teams else existing["teams"]
    else:
        # Preserve the shipped demo snapshot rather than producing a partial or empty bundle.
        if not games or not teams:
            data = json.loads(OUTPUT.read_text(encoding="utf-8"))
            data["source_status"] = "fallback_demo"
            data["sources"] = health
            data["health_checked_at"] = datetime.now(timezone.utc).isoformat()
            return data

    status = "live" if all(source["status"] == "live" for source in health.values()) else "cached"
    if status != "live" and existing and existing.get("source_status") == "fallback_demo":
        status = "fallback_demo"
    now = datetime.now(timezone.utc).isoformat()
    previous_health = existing.get("sources") if existing else None
    health_changed = previous_health != health
    return {
        "last_updated": now if status == "live" or existing is None else existing["last_updated"],
        "health_checked_at": now if health_changed or existing is None else existing.get("health_checked_at", now),
        "timezone": "Europe/Istanbul",
        "source_status": status,
        "demo_only": status == "fallback_demo",
        "sources": health,
        "games": add_projections(games or [], teams or {}),
        "teams": teams or {},
    }


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    if os.getenv("SPORTS_API_KEY"):
        LOGGER.info("SPORTS_API_KEY is configured; provider adapters can be extended for authenticated sources.")
    data = collect()
    if not _valid_snapshot(data):
        LOGGER.error("Refusing to write an invalid or incomplete data snapshot.")
        return 1
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    LOGGER.info("Wrote %d games (%s).", len(data["games"]), data["source_status"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
