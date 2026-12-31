#!/usr/bin/env python3
"""The gate's own rules: an entry excuses, a stale entry fails, and the counts say so.

    python3 tools/test_coverage_gate.py
"""
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GATE = ROOT / "tools" / "coverage-gate.py"


def report(short_statement=False, short_branch=False):
    """One file, one statement and one branch, each optionally short."""
    return {
        "app/thing.js": {
            "path": "app/thing.js",
            "statementMap": {
                "0": {"start": {"line": 10, "column": 0}, "end": {"line": 10, "column": 5}},
                "1": {"start": {"line": 20, "column": 0}, "end": {"line": 20, "column": 5}},
            },
            "s": {"0": 0 if short_statement else 1, "1": 1},
            "branchMap": {
                "0": {
                    "type": "branch",
                    "loc": {"start": {"line": 30, "column": 0}, "end": {"line": 30, "column": 9}},
                    "locations": [
                        {"start": {"line": 30, "column": 0}, "end": {"line": 30, "column": 3}},
                        {"start": {"line": 30, "column": 6}, "end": {"line": 30, "column": 9}},
                    ],
                }
            },
            "b": {"0": [0, 1] if short_branch else [1, 1]},
            "f": {"0": 1},
        }
    }


class Gate(unittest.TestCase):
    def run_gate(self, report_data, entries, threshold=100):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            (tmp / "report.json").write_text(json.dumps(report_data))
            (tmp / "exclusions.json").write_text(json.dumps({"entries": entries}))
            (tmp / ".c8rc.json").write_text(
                json.dumps({m: threshold for m in ("statements", "branches", "functions", "lines")})
            )
            done = subprocess.run(
                [
                    sys.executable,
                    str(GATE),
                    "--report", str(tmp / "report.json"),
                    "--exclusions", str(tmp / "exclusions.json"),
                    "--config", str(tmp / ".c8rc.json"),
                ],
                capture_output=True,
                text=True,
                cwd=tmp,
            )
            return done.returncode, done.stdout, done.stderr

    def test_an_entry_excuses_what_is_short_at_its_line(self):
        code, out, err = self.run_gate(
            report(short_branch=True),
            [{"file": "app/thing.js", "measure": "branch", "line": 30, "why": "cannot be reached"}],
        )
        self.assertEqual(code, 0, err)
        self.assertIn("excused branch app/thing.js line 30 (1 short): cannot be reached", out)
        self.assertIn("1 range(s) excluded as unmeasurable", out)
        self.assertIn("every measure at or above its threshold", out)

    def test_an_entry_whose_line_is_covered_now_fails(self):
        code, out, err = self.run_gate(
            report(),
            [{"file": "app/thing.js", "measure": "branch", "line": 30, "why": "gone"}],
        )
        self.assertEqual(code, 1)
        self.assertIn("stale exclusion app/thing.js line 30", err)
        self.assertIn("nothing short on it any more", err)

    def test_an_entry_naming_a_file_the_report_does_not_carry_fails(self):
        code, out, err = self.run_gate(
            report(),
            [{"file": "app/missing.js", "measure": "branch", "line": 30, "why": "gone"}],
        )
        self.assertEqual(code, 1)
        self.assertIn("app/missing.js is not in the report", err)

    def test_a_short_statement_with_no_entry_fails_the_gate(self):
        code, out, err = self.run_gate(report(short_statement=True), [])
        self.assertEqual(code, 1)
        self.assertIn("statements 50.00% is below 100%", err)

    def test_the_counts_include_what_the_entry_excused(self):
        code, out, err = self.run_gate(
            report(short_statement=True, short_branch=True),
            [
                {"file": "app/thing.js", "measure": "statement", "line": 10, "why": "a"},
                {"file": "app/thing.js", "measure": "branch", "line": 30, "why": "b"},
            ],
        )
        self.assertEqual(code, 0, err)
        self.assertIn("statements 2/2 (100.00%)", out)
        self.assertIn("branches 2/2 (100.00%)", out)


if __name__ == "__main__":
    unittest.main()
