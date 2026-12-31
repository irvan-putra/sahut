"""The ratchet's tests, and the one that keeps the flag honest.

The value of --totals-json is that it prints what the gate judges on, exclusions applied. If
the flag and the gate drift apart, the floor and the recorded point come from two different
measurements - so that equality is asserted here, against the gate's own printed figures.
"""

import json
import os
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
GATE = os.path.join(ROOT, "tools", "coverage-gate.py")
POINT = os.path.join(ROOT, "tools", "coverage_point.py")
RATCHET = os.path.join(HERE, "coverage_ratchet.py")

REPORT = {"src/a.js": {"statementMap": {"0": {"start": {"line": 1}}},
                       "s": {"0": 1}, "f": {}, "b": {},
                       "branchMap": {}, "fnMap": {}}}
CONFIG = {"statements": 100, "branches": 100, "functions": 100, "lines": 100}


class FlagMatchesTheGate(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()

    def paths(self, covered=True):
        report = os.path.join(self.dir, "coverage-final.json")
        with open(report, "w", encoding="utf-8") as handle:
            json.dump(REPORT, handle)
        config = os.path.join(self.dir, ".c8rc.json")
        with open(config, "w", encoding="utf-8") as handle:
            json.dump(CONFIG, handle)
        exclusions = os.path.join(self.dir, "exclusions.json")
        with open(exclusions, "w", encoding="utf-8") as handle:
            json.dump({"entries": []}, handle)
        return report, config, exclusions

    def test_the_flag_prints_what_the_gate_judges(self):
        report, config, exclusions = self.paths()
        args = ["--report", report, "--config", config, "--exclusions", exclusions]
        out = subprocess.run([sys.executable, GATE, *args, "--totals-json"],
                             capture_output=True, text=True, check=True)
        figures = json.loads(out.stdout)
        gate = subprocess.run([sys.executable, GATE, *args], capture_output=True, text=True)
        # Only the measures the report carries: this fixture has no branches or functions.
        for measure in ("statements", "lines"):
            self.assertIn("%s %d/%d" % (measure, figures[measure + "_covered"],
                                        figures[measure + "_total"]), gate.stdout)
            self.assertIn("%.2f%%" % figures[measure], gate.stdout)

    def test_a_missing_report_is_not_a_pass(self):
        out = subprocess.run([sys.executable, GATE, "--report",
                              os.path.join(self.dir, "none.json"), "--totals-json"],
                             capture_output=True, text=True)
        self.assertEqual(1, out.returncode)
        self.assertEqual("", out.stdout)


class Ratchet(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()

    def write(self, name, payload):
        path = os.path.join(self.dir, name)
        with open(path, "w", encoding="utf-8") as handle:
            json.dump(payload, handle)
        return path

    def totals(self, statements):
        return self.write("t.json", {"statements": statements, "branches": 100.0,
                                     "functions": 100.0, "lines": 100.0})

    def run_ratchet(self, totals, history):
        return subprocess.run([sys.executable, RATCHET, "--totals", totals,
                               "--history", history], capture_output=True, text=True)

    def test_at_the_floor_passes(self):
        out = self.run_ratchet(self.totals(100.0), self.write("h.json", {"points": [
            {"run_id": "1", "scope": "coverage-gate", "statements": 100.0,
             "branches": 100.0, "functions": 100.0, "lines": 100.0}]}))
        self.assertEqual(0, out.returncode, out.stdout + out.stderr)

    def test_below_the_floor_fails(self):
        out = self.run_ratchet(self.totals(90.0), self.write("h.json", {"points": [
            {"run_id": "1", "scope": "coverage-gate", "statements": 100.0,
             "branches": 100.0, "functions": 100.0, "lines": 100.0}]}))
        self.assertEqual(1, out.returncode)
        self.assertIn("statements", out.stdout)

    def test_a_point_from_the_other_scope_sets_no_floor(self):
        # The points before 1 January 2027 were recorded without the gate's exclusions applied.
        out = self.run_ratchet(self.totals(50.0), self.write("old.json", {"points": [
            {"run_id": "1", "statements": 100.0, "branches": 99.87, "functions": 100.0,
             "lines": 100.0}]}))
        self.assertEqual(0, out.returncode)
        self.assertIn("recorded a baseline", out.stdout)

    def test_a_first_run_records_a_baseline_and_says_it_did_not_compare(self):
        out = self.run_ratchet(self.totals(50.0), self.write("e.json", {"points": []}))
        self.assertEqual(0, out.returncode)
        self.assertIn("recorded a baseline", out.stdout)
        self.assertIn("did not compare", out.stdout)

    def test_a_partial_read_is_exit_two(self):
        out = self.run_ratchet(self.write("p.json", {"statements": 100.0}),
                               self.write("h.json", {"points": [
                                   {"run_id": "1", "scope": "coverage-gate", "statements": 100.0,
                                    "branches": 100.0, "functions": 100.0,
                                    "lines": 100.0}]}))
        self.assertEqual(2, out.returncode)
        self.assertIn("partial read", out.stderr)

    def test_a_difference_too_small_to_print_is_not_a_loss(self):
        """The figure is a full-precision float; the page records and prints two decimals.
        44.7685 against a floor of 44.77 prints as a tie on both sides, so it is not a loss."""
        out = self.run_ratchet(self.totals(44.7685), self.write("h.json", {"points": [
            {"run_id": "1", "scope": "coverage-gate", "statements": 44.77, "branches": 100.0,
             "functions": 100.0, "lines": 90.0}]}))
        self.assertEqual(0, out.returncode, out.stdout + out.stderr)

    def test_a_drop_the_page_can_show_still_fails(self):
        """44.76 against a floor of 44.77 differs in the printed digits, so it is a loss."""
        out = self.run_ratchet(self.totals(44.76), self.write("h.json", {"points": [
            {"run_id": "1", "scope": "coverage-gate", "statements": 44.77, "branches": 100.0,
             "functions": 100.0, "lines": 90.0}]}))
        self.assertEqual(1, out.returncode)
        self.assertIn("statements", out.stdout)

if __name__ == "__main__":
    unittest.main()
