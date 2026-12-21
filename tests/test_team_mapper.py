import unittest

from scripts.team_mapper import TEAMS, canonical_name, team_code


class TeamMapperTests(unittest.TestCase):
    def test_maps_all_thirty_canonical_codes_and_city_names(self):
        self.assertEqual(len(TEAMS), 30)
        for code, (name, aliases) in TEAMS.items():
            self.assertEqual(team_code(code), code)
            self.assertEqual(team_code(name), code)
            for alias in aliases:
                self.assertEqual(team_code(alias), code)
            self.assertEqual(canonical_name(code), name)

    def test_does_not_guess_partial_city_names(self):
        self.assertIsNone(team_code("Los"))
        self.assertIsNone(team_code("York"))


if __name__ == "__main__":
    unittest.main()
