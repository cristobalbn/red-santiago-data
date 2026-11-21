"""Local CLI.

    uv run python -m rsd_ingestion sweep --lake ../data/lake --limit 3

Calls the LIVE red.cl API (politely). Prefer small --limit/--routes values
during development; tests never use the live API.
"""

from __future__ import annotations

import argparse
import sys
from datetime import date

from .redcl import RedClClient
from .storage import LocalStore
from .sweep import run_sweep


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="rsd_ingestion")
    sub = parser.add_subparsers(dest="command", required=True)
    sweep = sub.add_parser("sweep", help="fetch routes into a local bronze layer")
    sweep.add_argument("--lake", default="../data/lake", help="local data lake root")
    sweep.add_argument("--routes", help="comma-separated route codes (default: all)")
    sweep.add_argument("--limit", type=int, help="max number of routes to fetch")
    args = parser.parse_args(argv)

    only = args.routes.split(",") if args.routes else None
    report = run_sweep(RedClClient(), LocalStore(args.lake), date.today(), only, args.limit)

    print(f"run {report.run_id}: {report.status} ({report.routes_listed} routes listed)")
    print("counts:", report.counts())
    if report.routes_added or report.routes_removed:
        print("added:", report.routes_added, "removed:", report.routes_removed)
    if report.error:
        print("error:", report.error, file=sys.stderr)
    return 0 if report.status == "succeeded" else 1


if __name__ == "__main__":
    raise SystemExit(main())
