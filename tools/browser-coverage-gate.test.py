#!/usr/bin/env python3
"""The gate's own rules, tested against reports written for the case.

The gate discounts one shape: a block V8 reports at zero while every range inside it is covered.
That discount is only safe if it cannot swallow a real gap, so both directions are tested - the
artifact is discounted, and a block with any uncovered range inside it still fails.
"""
import json
import pathlib
import subprocess
import sys
import tempfile

HERE = pathlib.Path(__file__).resolve().parent
GATE = HERE / "browser-coverage-gate.py"

checks = 0


def report(files, scripts=None):
    data = {"files": files}
    if scripts is not None:
        data["scripts"] = scripts
    return data


def script(url, ranges):
    return {"url": url, "functions": [{"functionName": "f", "ranges": ranges}]}


def run(data, cwd):
    path = pathlib.Path(cwd) / "coverage-browser.json"
    path.write_text(json.dumps(data))
    done = subprocess.run([sys.executable, str(GATE), str(path)], cwd=cwd, capture_output=True, text=True)
    return done.returncode, done.stdout


def check(name, fn):
    global checks
    fn()
    checks += 1
    print(f"PASS {name}")


def a_zero_block_whose_children_all_ran_is_discounted():
    with tempfile.TemporaryDirectory() as tmp:
        # The block 10-90 is zero, and the two statements inside it ran.
        data = report(
            [{"file": "app/one.js", "covered": 2, "total": 3}],
            [script("http://127.0.0.1:1/app/one.js", [
                {"startOffset": 0, "endOffset": 200, "count": 1},
                {"startOffset": 10, "endOffset": 90, "count": 0},
                {"startOffset": 20, "endOffset": 50, "count": 4},
                {"startOffset": 55, "endOffset": 88, "count": 2},
            ])],
        )
        code, out = run(data, tmp)
        assert code == 0, out
        assert "app/one.js 2/2" in out, out
        assert "1 block(s) V8 counted at zero" in out, out
        assert "every range covered" in out, out


def a_zero_block_with_an_uncovered_child_still_fails():
    with tempfile.TemporaryDirectory() as tmp:
        # The block is zero and one statement inside it never ran: a real gap, not an artifact.
        data = report(
            [{"file": "app/one.js", "covered": 1, "total": 2}],
            [script("http://127.0.0.1:1/app/one.js", [
                {"startOffset": 0, "endOffset": 200, "count": 1},
                {"startOffset": 10, "endOffset": 90, "count": 0},
                {"startOffset": 20, "endOffset": 50, "count": 4},
                {"startOffset": 55, "endOffset": 88, "count": 0},
            ])],
        )
        code, out = run(data, tmp)
        assert code != 0, out
        assert "1 file(s) with at least one uncovered range" in out, out


def a_leaf_range_nothing_reached_still_fails():
    with tempfile.TemporaryDirectory() as tmp:
        data = report(
            [{"file": "app/one.js", "covered": 1, "total": 2}],
            [script("http://127.0.0.1:1/app/one.js", [
                {"startOffset": 0, "endOffset": 200, "count": 1},
                {"startOffset": 10, "endOffset": 90, "count": 0},
            ])],
        )
        code, out = run(data, tmp)
        assert code != 0, out
        assert "app/one.js 1/2" in out, out


def a_report_without_ranges_falls_back_to_its_counts():
    with tempfile.TemporaryDirectory() as tmp:
        data = report([{"file": "app/one.js", "covered": 2, "total": 3}])
        code, out = run(data, tmp)
        assert code != 0, out
        assert "app/one.js 2/3" in out, out


check("a zero block whose children all ran is discounted", a_zero_block_whose_children_all_ran_is_discounted)
check("a zero block with an uncovered child still fails", a_zero_block_with_an_uncovered_child_still_fails)
check("a leaf range nothing reached still fails", a_leaf_range_nothing_reached_still_fails)
check("a report without ranges falls back to its counts", a_report_without_ranges_falls_back_to_its_counts)

print(f"browser-coverage-gate: {checks} checks passed")
