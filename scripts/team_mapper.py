"""Canonical NBA team names and aliases used by both data providers."""

import re
import unicodedata


TEAMS = {
    "ATL": ("Atlanta Hawks", ["Atlanta", "Atlanta Hawks", "Hawks"]),
    "BOS": ("Boston Celtics", ["Boston", "Boston Celtics", "Celtics"]),
    "BKN": ("Brooklyn Nets", ["Brooklyn", "Brooklyn Nets", "New Jersey Nets", "Nets"]),
    "CHA": ("Charlotte Hornets", ["Charlotte", "Charlotte Hornets", "Hornets"]),
    "CHI": ("Chicago Bulls", ["Chicago", "Chicago Bulls", "Bulls"]),
    "CLE": ("Cleveland Cavaliers", ["Cleveland", "Cleveland Cavaliers", "Cavs"]),
    "DAL": ("Dallas Mavericks", ["Dallas", "Dallas Mavericks", "Mavericks"]),
    "DEN": ("Denver Nuggets", ["Denver", "Denver Nuggets", "Nuggets"]),
    "DET": ("Detroit Pistons", ["Detroit", "Detroit Pistons", "Pistons"]),
    "GSW": ("Golden State Warriors", ["Golden State", "Golden State Warriors", "Warriors"]),
    "HOU": ("Houston Rockets", ["Houston", "Houston Rockets", "Rockets"]),
    "IND": ("Indiana Pacers", ["Indiana", "Indiana Pacers", "Pacers"]),
    "LAC": ("LA Clippers", ["LA Clippers", "Los Angeles Clippers", "L.A. Clippers", "Clippers"]),
    "LAL": ("Los Angeles Lakers", ["LA Lakers", "Los Angeles Lakers", "L.A. Lakers", "Lakers"]),
    "MEM": ("Memphis Grizzlies", ["Memphis", "Memphis Grizzlies", "Grizzlies"]),
    "MIA": ("Miami Heat", ["Miami", "Miami Heat", "Heat"]),
    "MIL": ("Milwaukee Bucks", ["Milwaukee", "Milwaukee Bucks", "Bucks"]),
    "MIN": ("Minnesota Timberwolves", ["Minnesota", "Minnesota Timberwolves", "Minnesota T-Wolves", "Timberwolves"]),
    "NOP": ("New Orleans Pelicans", ["New Orleans", "New Orleans Pelicans", "New Orleans Hornets", "Pelicans"]),
    "NYK": ("New York Knicks", ["New York", "New York Knicks", "Knicks"]),
    "OKC": ("Oklahoma City Thunder", ["Oklahoma City", "OKC", "Oklahoma City Thunder", "Thunder"]),
    "ORL": ("Orlando Magic", ["Orlando", "Orlando Magic", "Magic"]),
    "PHI": ("Philadelphia 76ers", ["Philadelphia", "Philadelphia 76ers", "Philadelphia Sixers", "Sixers", "76ers"]),
    "PHX": ("Phoenix Suns", ["Phoenix", "Phoenix Suns", "Suns"]),
    "POR": ("Portland Trail Blazers", ["Portland", "Portland Trail Blazers", "Portland Trailblazers", "Trail Blazers"]),
    "SAC": ("Sacramento Kings", ["Sacramento", "Sacramento Kings", "Kings"]),
    "SAS": ("San Antonio Spurs", ["San Antonio", "San Antonio Spurs", "Spurs"]),
    "TOR": ("Toronto Raptors", ["Toronto", "Toronto Raptors", "Raptors"]),
    "UTA": ("Utah Jazz", ["Utah", "Utah Jazz"]),
    "WAS": ("Washington Wizards", ["Washington", "Washington Wizards", "Wizards"]),
}


def _key(value: str) -> str:
    ascii_name = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]", "", ascii_name.lower())


ALIASES = {
    _key(alias): code
    for code, (_canonical, aliases) in TEAMS.items()
    for alias in [code, _canonical, *aliases]
}


def team_code(name: str) -> str | None:
    """Return a code only for a known exact alias; never guess on partial matches."""
    return ALIASES.get(_key(name))


def canonical_name(code: str) -> str:
    return TEAMS[code][0]
