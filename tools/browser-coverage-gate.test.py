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


def run(data, cwd, merged=None):
    path = pathlib.Path(cwd) / "coverage-browser.json"
    path.write_text(json.dumps(data))
    argv = [sys.executable, str(GATE), str(path)]
    if merged:
        argv += ["--merged", merged]
    done = subprocess.run(argv, cwd=cwd, capture_output=True, text=True)
    return done.returncode, done.stdout


def merged_report(covered_lines, uncovered_lines, path):
    """A merged c8 report carrying one statement per line, covered or not."""
    statements = {}
    counts = {}
    for index, line in enumerate(sorted(set(covered_lines) | set(uncovered_lines))):
        statements[str(index)] = {
            "start": {"line": line, "column": 0},
            "end": {"line": line, "column": 1},
        }
        counts[str(index)] = 1 if line in covered_lines else 0
    return {
        str(pathlib.Path(path).resolve()): {
            "path": str(pathlib.Path(path).resolve()),
            "statementMap": statements,
            "s": counts,
            "branchMap": {},
            "b": {},
            "f": {},
        }
    }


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


def a_gap_the_merged_report_covers_does_not_fail():
    with tempfile.TemporaryDirectory() as tmp:
        source = pathlib.Path(tmp) / "app" / "one.js"
        source.parent.mkdir(parents=True)
        # The zero range starts on line 3.
        source.write_text("one\ntwo\nthree\nfour\n")
        data = report(
            [{"file": "app/one.js", "covered": 1, "total": 2}],
            [script("http://127.0.0.1:1/app/one.js", [
                {"startOffset": 0, "endOffset": 20, "count": 1},
                {"startOffset": 8, "endOffset": 12, "count": 0},
            ])],
        )
        merged = merged_report(covered_lines=[3], uncovered_lines=[], path=source)
        (pathlib.Path(tmp) / "merged.json").write_text(json.dumps(merged))
        code, out = run(data, tmp, merged="merged.json")
        assert code == 0, out
        assert "cross-checked against merged.json" in out, out
        assert "1 range(s) the merged report covers" in out, out


def a_gap_uncovered_in_both_fails():
    with tempfile.TemporaryDirectory() as tmp:
        source = pathlib.Path(tmp) / "app" / "one.js"
        source.parent.mkdir(parents=True)
        source.write_text("one\ntwo\nthree\nfour\n")
        data = report(
            [{"file": "app/one.js", "covered": 1, "total": 2}],
            [script("http://127.0.0.1:1/app/one.js", [
                {"startOffset": 0, "endOffset": 20, "count": 1},
                {"startOffset": 8, "endOffset": 12, "count": 0},
            ])],
        )
        merged = merged_report(covered_lines=[], uncovered_lines=[3], path=source)
        (pathlib.Path(tmp) / "merged.json").write_text(json.dumps(merged))
        code, out = run(data, tmp, merged="merged.json")
        assert code != 0, out
        assert "1 file(s) with at least one uncovered range" in out, out


def a_gap_the_merged_report_does_not_carry_fails():
    with tempfile.TemporaryDirectory() as tmp:
        source = pathlib.Path(tmp) / "app" / "one.js"
        source.parent.mkdir(parents=True)
        source.write_text("one\ntwo\nthree\nfour\n")
        data = report(
            [{"file": "app/one.js", "covered": 1, "total": 2}],
            [script("http://127.0.0.1:1/app/one.js", [
                {"startOffset": 0, "endOffset": 20, "count": 1},
                {"startOffset": 8, "endOffset": 12, "count": 0},
            ])],
        )
        merged = merged_report(covered_lines=[9], uncovered_lines=[], path=source)
        (pathlib.Path(tmp) / "merged.json").write_text(json.dumps(merged))
        code, out = run(data, tmp, merged="merged.json")
        assert code != 0, out
        assert "1 file(s) with at least one uncovered range" in out, out


check("a zero block whose children all ran is discounted", a_zero_block_whose_children_all_ran_is_discounted)
check("a zero block with an uncovered child still fails", a_zero_block_with_an_uncovered_child_still_fails)
check("a leaf range nothing reached still fails", a_leaf_range_nothing_reached_still_fails)
check("a report without ranges falls back to its counts", a_report_without_ranges_falls_back_to_its_counts)
check("a gap the merged report covers does not fail", a_gap_the_merged_report_covers_does_not_fail)
check("a gap uncovered in both fails", a_gap_uncovered_in_both_fails)
check("a gap the merged report does not carry fails", a_gap_the_merged_report_does_not_carry_fails)

print(f"browser-coverage-gate: {checks} checks passed")
