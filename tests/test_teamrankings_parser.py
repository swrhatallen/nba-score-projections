import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from fetch_nba_data import is_nba_event, parse_teamrankings_table
from team_mapper import TEAMS


class TeamRankingsParserTests(unittest.TestCase):
    def test_schedule_filter_only_accepts_nba_tournament_id(self):
        self.assertTrue(is_nba_event({"tournament": {"uniqueTournament": {"id": 132}}}))
        self.assertTrue(is_nba_event({"tournament": {"id": 132}}))
        self.assertFalse(is_nba_event({"tournament": {"uniqueTournament": {"id": 1}}}))

    def test_extracts_season_and_last_three_for_all_mapped_teams(self):
        rows = "".join(
            f"<tr><td>{name}</td><td>1.10</td><td>1.20</td></tr>"
            for name, _aliases in TEAMS.values()
        )
        html = (
            "<table><thead><tr><th>Team</th><th>2026</th><th>Last 3</th></tr></thead>"
            f"<tbody>{rows}</tbody></table>"
        )

        result = parse_teamrankings_table(html, "oeff")

        self.assertEqual(len(result), 30)
        self.assertEqual(result["BOS"], {"value": 1.1, "last3": 1.2})

    def test_rejects_missing_required_split_columns(self):
        html = "<table><thead><tr><th>Team</th><th>2026</th></tr></thead></table>"
        with self.assertRaisesRegex(ValueError, "Last 3"):
            parse_teamrankings_table(html, "poss")


if __name__ == "__main__":
    unittest.main()
