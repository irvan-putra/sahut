#!/usr/bin/env python3
"""Fail unless every range the browser left uncovered was reached by some other measurement.

The figure per file is the thing to read: V8 records coverage only for the functions a page
entered, so a total is not comparable across changes. What is comparable is a file against itself:
if the page enters a function and leaves one of its ranges at zero, that is a question.

This gate used to answer that question itself and fail on every such range, on the rule that a
browser gap is a gap. That rule was right while this was the only measurement. It is wrong now that
the unit run is folded into the same report: the unit tests reach arms a browser never will - a
storage transaction that aborts, a guard for a bonfire that left the list - and this gate was
reporting them as missing when the merged figure already counts them.

So it cross-checks. A range the browser left uncovered is a gap only if the merged report does not
cover it either. The output says which report it read and what it found there, so the cross-check is
never invisible:

    python3 tools/browser-coverage-gate.py coverage-browser.json \
        --merged coverage/coverage-final.json

Without a merged report every uncovered range is a gap again, and the gate says so rather than
passing quietly: an excuse needs evidence, and the absence of the evidence is not the excuse.

A report names its files as `file` (the page's own paths) or `url` (what the browser asked for);
either is read, because the flows that collect from playwright write the URL and the ones that
drive Chrome over CDP write the path.
"""
import json
import pathlib
import sys


def name_of(entry):
    return entry.get("file") or entry.get("url") or "(unnamed)"


def ranges_by_file(report):
    """Every range each file reported, keyed the way the report names its files.

    The browser writes a script's URL; the report also lists the page's own path. Ranges are the only
    thing a discount can be computed from, so a report without them falls back to its counts.
    """
    by_url = {}
    for script in report.get("scripts") or []:
        url = script.get("url") or ""
        path = url.split("://", 1)[-1]
        path = path.split("/", 1)[-1] if "/" in path else path
        path = path.split("?", 1)[0]
        ranges = by_url.setdefault(path, [])
        for fn in script.get("functions") or []:
            for r in fn.get("ranges") or []:
                ranges.append(r)
    out = {}
    for entry in report.get("files") or []:
        name = name_of(entry)
        key = name
        if key not in by_url:
            for candidate in by_url:
                if candidate.endswith(name):
                    key = candidate
                    break
        out[name] = by_url.get(key, [])
    return out


def discounted(ranges):
    return len(discounted_keys(ranges))


def discounted_keys(ranges):
    """How many of these ranges are a block V8 counted through a different counter than its
    statements.

    V8 sometimes reports a block at zero while every range inside it is covered: the statements ran,
    the block's own counter did not follow. That is an artifact of the measurement, not a gap - a
    block whose every child ran did run - and discounting it cannot hide a real gap, because a
    range nothing reached has no covered child.

    A block is discounted when it has children and every child is covered or discounted itself. The
    pass repeats until nothing more changes, so a chain of nested blocks resolves bottom-up.
    """
    zeros = [r for r in ranges if r.get("count", 0) == 0]
    done = set()
    changed = True
    while changed:
        changed = False
        for r in zeros:
            key = (r["startOffset"], r["endOffset"])
            if key in done:
                continue
            children = [
                c
                for c in ranges
                if c is not r
                and c["startOffset"] >= r["startOffset"]
                and c["endOffset"] <= r["endOffset"]
                and (c["startOffset"] > r["startOffset"] or c["endOffset"] < r["endOffset"])
            ]
            if not children:
                continue
            if all(
                c.get("count", 0) > 0 or (c["startOffset"], c["endOffset"]) in done
                for c in children
            ):
                done.add(key)
                changed = True
    return done


def merged_cover(merged_path):
    """The merged report's covered and uncovered positions, keyed by file and line."""
    if not merged_path or not merged_path.exists():
        return None
    merged = json.loads(merged_path.read_text())
    by_file = {}
    for name, found in merged.items():
        lines = {}
        for key, where in found.get("statementMap", {}).items():
            line = where["start"]["line"]
            lines.setdefault(line, []).append(found["s"][key] > 0)
        for key, where in found.get("branchMap", {}).items():
            for index, count in enumerate(found["b"][key]):
                at = where["locations"][index] if index < len(where.get("locations", [])) else where["loc"]
                lines.setdefault(at["start"]["line"], []).append(count > 0)
        by_file[name] = lines
    return by_file


def line_of(path, offset):
    """The 1-based line a byte offset falls on, or None when the source is not there to read."""
    try:
        text = pathlib.Path(path).read_text()
    except OSError:
        return None
    return text.count("\n", 0, offset) + 1


def covered_elsewhere(merged, name, line):
    """True when the merged report covers something at this file and line, False when it does not,
    and None when the merged report does not carry that file or line at all."""
    if merged is None or line is None:
        return None
    for key in (name, str(pathlib.Path(name).resolve())):
        if key in merged:
            hits = merged[key].get(line)
            if hits is None:
                return None
            return any(hits)
    return None


def main(paths, merged_path=None):
    if not paths:
        print("browser coverage gate: no report named, so nothing was measured")
        return 1

    merged = merged_cover(merged_path)
    if merged is None:
        print(
            "browser coverage gate: no merged report was read, so every uncovered browser range "
            "counts as a gap; name one with --merged to let the unit run answer for its own arms"
        )
    else:
        print(
            f"browser coverage gate: cross-checked against {merged_path}: a range counts as a gap "
            "only when that report does not cover its line either"
        )

    gaps = 0
    problems = 0
    total_files = 0
    for raw in paths:
        path = pathlib.Path(raw)
        if not path.exists():
            print(f"browser coverage gate: {path} is missing; the run that writes it did not")
            problems += 1
            continue
        report = json.loads(path.read_text())
        files = report.get("files") or []
        if not files:
            print(f"browser coverage gate: {path} names no files, so it measured nothing")
            problems += 1
            continue
        total_files += len(files)
        by_file = ranges_by_file(report)
        print(f"{path}:")
        for entry in files:
            name = name_of(entry)
            ranges = by_file.get(name) or []
            covered, total = entry["covered"], entry["total"]
            credited = 0
            excused = 0
            missing = 0
            if ranges:
                # A block whose every child ran is the measurement's own artifact: it leaves the
                # figure rather than counting as a gap.
                keys = discounted_keys(ranges)
                credited = len(keys)
                total -= credited
                for found in ranges:
                    if found.get("count", 0) != 0:
                        continue
                    if (found["startOffset"], found["endOffset"]) in keys:
                        continue
                    line = line_of(name, found["startOffset"])
                    verdict = covered_elsewhere(merged, name, line)
                    if verdict:
                        excused += 1
                    else:
                        missing += 1
            note = ""
            if credited:
                note += f" ({credited} block(s) V8 counted at zero while every range inside ran)"
            if excused:
                note += f" ({excused} range(s) the merged report covers)"
            print(f"  {name} {covered}/{total}{note}")
            if missing or (covered != total and not ranges):
                gaps += 1

    if gaps or problems:
        # Say what was counted. This used to print "<n> gap(s)" while counting files with at least
        # one uncovered range, so a file with four short ranges read as one gap and a missing
        # report read as one too.
        counted = []
        if gaps:
            counted.append(f"{gaps} file(s) with at least one uncovered range")
        if problems:
            counted.append(f"{problems} report problem(s)")
        print(
            f"browser coverage gate: {', '.join(counted)}; every range has to be covered "
            "by the browser run or by the report it was checked against"
        )
        return 1
    print(f"browser coverage gate: {total_files} files, every range covered")
    return 0


if __name__ == "__main__":
    args = sys.argv[1:]
    merged = None
    if "--merged" in args:
        at = args.index("--merged")
        merged = pathlib.Path(args[at + 1])
        del args[at : at + 2]
    else:
        default = pathlib.Path("coverage/coverage-final.json")
        merged = default if default.exists() else None
    sys.exit(main(args, merged))
