"""NBA projection formula shared by the data pipeline and its tests."""

from dataclasses import dataclass


@dataclass(frozen=True)
class Projection:
    home: float
    away: float
    home_efficiency_normalized: bool
    away_efficiency_normalized: bool


def _per_possession_efficiency(value: float) -> tuple[float, bool]:
    if value <= 0:
        raise ValueError("Efficiency values must be positive.")
    if value > 10:
        return value / 100, True
    return value, False


def project(
    home_offense: float,
    home_defense: float,
    home_pace: float,
    away_offense: float,
    away_defense: float,
    away_pace: float,
    blended_pace: bool = False,
) -> Projection:
    values = (home_pace, away_pace)
    if any(value <= 0 for value in values):
        raise ValueError("Possessions per game must be positive.")

    home_offense, home_normalized = _per_possession_efficiency(home_offense)
    away_defense, away_defense_normalized = _per_possession_efficiency(away_defense)
    away_offense, away_normalized = _per_possession_efficiency(away_offense)
    home_defense, home_defense_normalized = _per_possession_efficiency(home_defense)

    if blended_pace:
        home_pace = away_pace = (home_pace + away_pace) / 2

    return Projection(
        home=((home_offense * home_pace) + (away_defense * home_pace)) / 2,
        away=((away_offense * away_pace) + (home_defense * away_pace)) / 2,
        home_efficiency_normalized=home_normalized or away_defense_normalized,
        away_efficiency_normalized=away_normalized or home_defense_normalized,
    )
