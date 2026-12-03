"""OWNER: B3. Read-only access to the synthetic fixture files.

index.json keeps the v1 format (`path` like `/fixtures/SPX_2026-12-02.json`).
Only the file name of that path is used, and it must resolve to a file directly
inside `fixtures_dir`: nothing outside that folder is ever read.
"""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from pathlib import Path, PurePosixPath
from typing import Any

from pydantic import ValidationError

from gex_engine.models import SnapshotIndexEntry

log = logging.getLogger(__name__)

INDEX_FILE = "index.json"


class StoreError(Exception):
    """Base class for fixture store errors."""


class NotFound(StoreError):
    """The requested snapshot is not in the index, or its file does not exist."""


class LoadFailed(StoreError):
    """A file exists but cannot be read or parsed."""


@dataclass(frozen=True, slots=True)
class IndexRow:
    entry: SnapshotIndexEntry
    file_name: str


def api_path(underlying: str, trading_date: str) -> str:
    return f"/api/snapshots/{underlying}/{trading_date}"


def _safe_file_name(v1_path: object) -> str | None:
    """File name from a v1 index path, or None when it is not a plain `*.json` name."""
    if not isinstance(v1_path, str):
        return None
    name = PurePosixPath(v1_path).name
    if not name.endswith(".json") or name in (".json", INDEX_FILE) or "\\" in name or name.startswith("."):
        return None
    return name


class FixtureStore:
    def __init__(self, fixtures_dir: Path) -> None:
        self.fixtures_dir = Path(fixtures_dir).resolve()

    # ---- index -------------------------------------------------------------

    def _read_index(self) -> list[IndexRow]:
        raw = self.load_json(self.fixtures_dir / INDEX_FILE, missing_is_not_found=False)
        if not isinstance(raw, list):
            raise LoadFailed(f"{INDEX_FILE} must hold a JSON array.")
        rows: list[IndexRow] = []
        seen: set[tuple[str, str]] = set()
        for i, item in enumerate(raw):
            if not isinstance(item, dict):
                log.warning("index.json entry %d is not an object; skipped", i)
                continue
            file_name = _safe_file_name(item.get("path"))
            if file_name is None:
                log.warning("index.json entry %d has an unusable path %r; skipped", i, item.get("path"))
                continue
            try:
                entry = SnapshotIndexEntry(
                    underlying=item.get("underlying"),
                    trading_date=item.get("tradingDate"),
                    path=api_path(str(item.get("underlying")), str(item.get("tradingDate"))),
                    synthetic=item.get("synthetic"),
                    note=item.get("note"),
                )
            except ValidationError as e:
                log.warning("index.json entry %d is invalid (%s); skipped", i, e.errors()[0]["msg"])
                continue
            key = (entry.underlying, entry.trading_date)
            if key in seen:
                log.warning("index.json entry %d duplicates %s %s; first entry kept", i, *key)
                continue
            seen.add(key)
            rows.append(IndexRow(entry=entry, file_name=file_name))
        return rows

    def list_entries(self) -> list[SnapshotIndexEntry]:
        """Index entries, newest first per underlying (underlyings keep their index order)."""
        groups: dict[str, list[SnapshotIndexEntry]] = {}
        for row in self._read_index():
            groups.setdefault(row.entry.underlying, []).append(row.entry)
        out: list[SnapshotIndexEntry] = []
        for entries in groups.values():
            # YYYY-MM-DD: string order is date order.
            out.extend(sorted(entries, key=lambda e: e.trading_date, reverse=True))
        return out

    # ---- files -------------------------------------------------------------

    def resolve(self, underlying: str, trading_date: str) -> Path:
        """Path of the snapshot file for (underlying, date). NotFound if not indexed or missing."""
        for row in self._read_index():
            if row.entry.underlying == underlying and row.entry.trading_date == trading_date:
                path = (self.fixtures_dir / row.file_name).resolve()
                if path.parent != self.fixtures_dir:
                    raise NotFound(f"Snapshot file for {underlying} {trading_date} is outside the fixtures folder.")
                if not path.is_file():
                    raise NotFound(f"Snapshot file {row.file_name} for {underlying} {trading_date} does not exist.")
                return path
        raise NotFound(f"No snapshot for {underlying} {trading_date} in the index.")

    @staticmethod
    def mtime_ns(path: Path) -> int:
        try:
            return path.stat().st_mtime_ns
        except FileNotFoundError as e:
            raise NotFound(f"Snapshot file {path.name} does not exist.") from e
        except OSError as e:
            raise LoadFailed(f"Cannot read {path.name}: {e.strerror or e}") from e

    def load_json(self, path: Path, *, missing_is_not_found: bool = True) -> Any:
        """Parsed JSON of a file inside fixtures_dir."""
        if path.resolve().parent != self.fixtures_dir:
            raise NotFound(f"{path.name} is outside the fixtures folder.")
        try:
            text = path.read_text(encoding="utf-8")
        except FileNotFoundError as e:
            if missing_is_not_found:
                raise NotFound(f"File {path.name} does not exist.") from e
            raise LoadFailed(f"File {path.name} does not exist.") from e
        except (OSError, UnicodeDecodeError) as e:
            raise LoadFailed(f"Cannot read {path.name}: {e}") from e
        try:
            return json.loads(text)
        except (json.JSONDecodeError, RecursionError) as e:
            raise LoadFailed(f"{path.name} is not valid JSON: {e}") from e
