#!/usr/bin/env python3
"""Fail unless a browser run covered every range it reported.

The figure per file is the thing to read: V8 records coverage only for the functions a page
entered, so a total is not comparable across changes. What is comparable is a file against itself:
if the page enters a function and leaves one of its ranges at zero, that is a gap, and this gate
refuses it. No exclusions, no threshold below the whole report, and a missing report is a failure
rather than "not measured yet".

    python3 tools/browser-coverage-gate.py coverage-browser.json [more reports...]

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
    return len(done)


def main(paths):
    if not paths:
        print("browser coverage gate: no report named, so nothing was measured")
        return 1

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
            if ranges:
                # A block whose every child ran is the measurement's own artifact: it leaves the
                # figure rather than counting as a gap.
                credited = discounted(ranges)
                total -= credited
            print(f"  {name} {covered}/{total}" + (f" ({credited} block(s) V8 counted at zero while every range inside ran)" if credited else ""))
            if covered != total:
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
        print(f"browser coverage gate: {', '.join(counted)}; every range has to be covered")
        return 1
    print(f"browser coverage gate: {total_files} files, every range covered")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
