import unittest

from scripts.projection import project


class ProjectionFormulaTests(unittest.TestCase):
    def test_parenthesized_formula_for_season_and_last_three(self):
        season = project(1.131, 1.08, 100.1, 1.12, 1.065, 99.7)
        last_three = project(1.131, 1.08, 100.1, 1.08, 1.065, 97.4)

        self.assertAlmostEqual(season.home, 109.9098, places=10)
        self.assertAlmostEqual(last_three.home, 109.9098, places=10)
        self.assertNotAlmostEqual(season.home, 166.52, places=2)

    def test_per_100_efficiency_is_normalized(self):
        result = project(113.1, 108.0, 100.1, 112.0, 106.5, 99.7)
        self.assertAlmostEqual(result.home, 109.9098, places=10)
        self.assertTrue(result.home_efficiency_normalized)
        self.assertTrue(result.away_efficiency_normalized)

    def test_blended_pace_uses_average_possessions(self):
        result = project(1.1, 1.0, 100, 1.0, 1.1, 90, blended_pace=True)
        self.assertAlmostEqual(result.home, 104.5)


if __name__ == "__main__":
    unittest.main()
