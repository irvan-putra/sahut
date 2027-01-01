#!/usr/bin/env python3
"""The gate: c8's own report, with every excused range printed above the verdict.

c8 can excuse a range only with a comment in the source, which a reader of the figure never
sees. An exception has to be printed, so it lives in a file here instead, and this reads
both and says what it did.

    python3 tools/coverage-gate.py
    python3 tools/coverage-gate.py --report coverage/coverage-final.json \
        --exclusions coverage-exclusions.json --config .c8rc.json

An entry names the file, the measure, the line and the argument. It excuses only what is
short at that line: an entry whose line is gone, or whose line is covered now, fails the
gate, so an exception cannot outlive its reason.
"""
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MEASURES = ("statements", "branches", "functions", "lines")


def load(path):
    return json.loads(Path(path).read_text())


def short_at(entry_file, report, line, measure):
    """The short items at one line: statement ids, or (branch id, path index) pairs."""
    found = report.get(entry_file)
    if found is None:
        entry_file = str((ROOT / entry_file).resolve())
        found = report.get(entry_file)
    if found is None:
        return None
    short = []
    if measure == "statement":
        for key, where in found["statementMap"].items():
            if where["start"]["line"] == line and found["s"][key] == 0:
                short.append(key)
    else:
        for key, where in found["branchMap"].items():
            for index, count in enumerate(found["b"][key]):
                if count:
                    continue
                at = where["locations"][index] if index < len(where.get("locations", [])) else where["loc"]
                if at["start"]["line"] == line:
                    short.append((key, index))
    return entry_file, short


def excused_sets(report, exclusions, narration=None):
    """Check every entry, print it, and return what it excuses. Raises SystemExit when stale.

    `narration` is where the excused lines go. It is stdout by default, which is what a reader
    of a plain run wants. --totals-json sends it to stderr instead: the package script writes
    that output straight into coverage-totals.json for the ratchet to read, and a narration
    line ahead of the JSON made the file unreadable (exit 2, "no usable figures") on any
    repository whose exclusion list excused something.
    """
    narration = narration or sys.stdout
    excused = {}
    stale = []
    for entry in exclusions.get("entries", []):
        name = entry["file"]
        measure = entry["measure"]
        line = entry["line"]
        resolved = short_at(name, report, line, measure)
        if resolved is None:
            stale.append((entry, f"{name} is not in the report"))
            continue
        name, short = resolved
        if not short:
            stale.append((entry, f"line {line} has nothing short on it any more"))
            continue
        bucket = excused.setdefault((name, measure), set())
        bucket.update(short)
        print(
            f"coverage gate: excused {measure} {entry['file']} line {line} "
            f"({len(short)} short): {entry['why']}",
            file=narration,
        )
    if stale:
        for entry, why in stale:
            print(
                f"coverage gate: stale exclusion {entry['file']} line {entry['line']}: {why}",
                file=sys.stderr,
            )
        print(
            "coverage gate: an exclusion outlived its reason; take it out of "
            f"{exclusions.get('_path', 'the exclusion list')}",
            file=sys.stderr,
        )
        raise SystemExit(1)
    return excused


def totals(report, excused):
    counts = {name: {"covered": 0, "total": 0} for name in MEASURES}
    for name, found in report.items():
        for key, where in found["statementMap"].items():
            counts["statements"]["total"] += 1
            counts["lines"]["total"] += 1
            hit = found["s"][key] > 0 or key in excused.get((name, "statement"), set())
            counts["statements"]["covered"] += 1 if hit else 0
            counts["lines"]["covered"] += 1 if hit else 0
        for key, where in found["branchMap"].items():
            for index, count in enumerate(found["b"][key]):
                counts["branches"]["total"] += 1
                hit = count > 0 or (key, index) in excused.get((name, "branch"), set())
                counts["branches"]["covered"] += 1 if hit else 0
        for key, count in found["f"].items():
            counts["functions"]["total"] += 1
            counts["functions"]["covered"] += 1 if count > 0 else 0
    return counts


def history_counts(report_path, exclusions_path=None, config_path=None):
    """The counts the point carries, in exactly the scope this gate judges.

    tools/coverage_point.py calls this for a c8 report, so the figure recorded and the
    figure judged are one computation - the exclusions included, because they are part of
    what the gate measures.
    """
    report = load(report_path)
    exclusions = load(exclusions_path) if exclusions_path and Path(exclusions_path).exists() else {"entries": []}
    excused = excused_sets(report, exclusions)
    counts = totals(report, excused)
    out = {}
    for measure in MEASURES:
        found = counts[measure]
        if not found["total"]:
            continue
        out[measure] = found["covered"]
        out[measure + "_total"] = found["total"]
    return out


def totals_json(counts, scope="coverage-gate"):
    """The four measures this gate judges on, under the names the history records.

    Printed for the ratchet, so the floor and the recorded point come from one scope: this
    reads the same `counts` the gate itself judges, exclusions already applied.
    """
    # The scope these figures were measured in, so a floor recorded here cannot be compared with a
    # run judged somewhere else. ci/coverage_ratchet.py refuses that comparison.
    out = {"scope": scope}
    for measure in MEASURES:
        found = counts[measure]
        covered, whole = found["covered"], found["total"]
        if not whole:
            continue
        out[measure] = 100.0 if covered >= whole else math.floor(10000.0 * covered / whole) / 100.0
        out[measure + "_covered"], out[measure + "_total"] = covered, whole
    return out


def main(argv):
    report_path = ROOT / "coverage" / "coverage-final.json"
    exclusions_path = ROOT / "coverage-exclusions.json"
    config_path = ROOT / ".c8rc.json"
    for flag, target in (("--report", "report_path"), ("--exclusions", "exclusions_path"), ("--config", "config_path")):
        if flag in argv:
            value = Path(argv[argv.index(flag) + 1])
            if target == "report_path":
                report_path = value
            elif target == "exclusions_path":
                exclusions_path = value
            else:
                config_path = value

    if not report_path.exists():
        print(f"coverage gate: {report_path} is missing; nothing was measured, so nothing can pass", file=sys.stderr)
        return 1
    report = load(report_path)
    exclusions = load(exclusions_path) if exclusions_path.exists() else {"entries": []}
    exclusions["_path"] = str(exclusions_path.relative_to(ROOT)) if exclusions_path.is_relative_to(ROOT) else str(exclusions_path)
    config = load(config_path) if config_path.exists() else {}

    to_json = "--totals-json" in argv
    excused = excused_sets(report, exclusions, narration=sys.stderr if to_json else None)
    counts = totals(report, excused)
    if to_json:
        print(json.dumps(totals_json(counts), sort_keys=True))
        return 0
    report_only = "--report-only" in argv

    failed = []
    for measure in MEASURES:
        threshold = config.get(measure)
        if threshold is None:
            continue
        found = counts[measure]
        pct = 100.0 * found["covered"] / found["total"] if found["total"] else 100.0
        print(f"coverage gate: {measure} {found['covered']}/{found['total']} ({pct:.2f}%)")
        if pct < threshold:
            failed.append(f"{measure} {pct:.2f}% is below {threshold}%")

    entries = len(exclusions.get("entries", []))
    if entries:
        print(f"coverage gate: {entries} range(s) excluded as unmeasurable, each printed above")
    if failed:
        for line in failed:
            print(f"coverage gate: {line}", file=sys.stderr)
        if report_only:
            # The 100 goal, printed and not failed: the gate is ci/coverage_ratchet.py, held to
            # the best this repository has recorded. A missing report still fails above, and so
            # does a stale exclusion entry.
            print("coverage goal: printed and not failed - the gate is the ratchet at the recorded best")
            return 0
        return 1
    print("coverage gate: every measure at or above its threshold")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
