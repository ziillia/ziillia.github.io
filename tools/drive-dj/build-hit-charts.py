"""Build the library's weekly Billboard index from the supplied archive and newer public weeks."""

import argparse
import csv
import gzip
import io
import json
import re
import time
import unicodedata
from collections import defaultdict
from datetime import date
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qsl, urljoin, urlparse
from urllib.request import urlopen
from zipfile import ZipFile

LATEST = "https://www.billboard-japan.com/charts/detail?a=hot100"


def clean(value):
    return " ".join(unicodedata.normalize("NFKC", value).split())


def song_key(title, artist):
    def identity(value):
        return "".join(character for character in clean(value).lower() if character.isalnum())

    return identity(title), identity(artist)


def chart_page(url):
    from lxml import html

    parsed_url = urlparse(url)
    if (
        parsed_url.scheme != "https"
        or parsed_url.netloc != "www.billboard-japan.com"
        or parsed_url.path.rstrip("/") != "/charts/detail"
        or dict(parse_qsl(parsed_url.query)).get("a") != "hot100"
    ):
        raise ValueError(f"Unexpected chart link: {url}")
    for attempt in range(3):
        try:
            with urlopen(url, timeout=20) as response:
                doc = html.fromstring(response.read())
            break
        except HTTPError as error:
            if attempt == 2 or error.code not in (429, 500, 502, 503, 504):
                raise
            time.sleep(2 ** (attempt + 1))
        except (TimeoutError, URLError):
            if attempt == 2:
                raise
            time.sleep(2 ** (attempt + 1))

    public_date = re.search(r"(20\d{2})/(\d{2})/(\d{2})\s*公開", doc.xpath("string(//p[@class='date'])"))
    if not public_date:
        raise ValueError(f"No publication date on {url}")
    chart_date = date(*map(int, public_date.groups())).isoformat()
    entries = []
    for row in doc.xpath('//tr[td[@headers="rank"] and td[@headers="name"]]'):
        rank = row.xpath('string(./td[@headers="rank"]//span[1])').strip()
        title = clean(row.xpath('string(.//p[contains(@class,"musuc_title")])'))
        artist = clean(row.xpath('string(.//p[contains(@class,"artist_name")])'))
        if rank.isdecimal() and title and artist:
            entries.append({"chart_date": chart_date, "rank": int(rank), "title": title, "artist": artist})
    if len(entries) != 100 or sorted(row["rank"] for row in entries) != list(range(1, 101)):
        raise ValueError(f"Chart ranks are missing or duplicated on {chart_date}")
    previous = doc.xpath('//a[contains(., "LastWeek")]/@href')
    return chart_date, entries, urljoin(url, previous[0]) if previous else ""


def extend_archive(archive_through):
    url, seen, rows = LATEST, set(), []
    while url:
        if url in seen:
            raise ValueError("Previous-week links repeated")
        seen.add(url)
        day, entries, url = chart_page(url)
        if day <= archive_through:
            if day != archive_through:
                raise ValueError(f"Weekly pages did not meet the archive boundary at {archive_through}")
            return rows
        if rows and day >= rows[-1]["chart_date"]:
            raise ValueError(f"Chart dates are out of order at {day}")
        print(f"{day}: {len(entries)} tracks", flush=True)
        rows.extend(entries)
        time.sleep(0.45)
    raise ValueError("Weekly pages ended before reaching the archive")


def snapshots(zip_path, update):
    with ZipFile(zip_path) as archive:
        with archive.open("hot100_all_master.csv") as file:
            master = {}
            for entry in csv.DictReader(io.TextIOWrapper(file, encoding="utf-8-sig")):
                key = song_key(entry["title"], entry["artist"])
                if key in master:
                    raise ValueError(f"Duplicate master key for {entry['record_id']}")
                master[key] = entry
        with archive.open("hot100_weekly_occurrences.csv.gz") as file:
            weekly = list(csv.DictReader(io.TextIOWrapper(gzip.GzipFile(fileobj=file), encoding="utf-8-sig")))
    for row in weekly:
        row["rank"] = int(row["rank"])
    archive_through = max(row["chart_date"] for row in weekly)
    if update:
        weekly.extend(extend_archive(archive_through))
    return master, weekly, archive_through


def build_index(master, weekly):
    by_year = defaultdict(list)
    for row in weekly:
        by_year[row["chart_date"][:4]].append(row)
    result = {}
    for year, rows in sorted(by_year.items()):
        weeks = sorted({row["chart_date"] for row in rows})
        week_index = {day: index for index, day in enumerate(weeks)}
        entries = {}
        for row in sorted(rows, key=lambda item: (item["chart_date"], item["rank"])):
            key = song_key(row["title"], row["artist"])
            meta = master.get(key)
            record = entries.setdefault(key, [
                meta["record_id"] if meta else "",
                clean(meta["title"] if meta else row["title"]),
                clean(meta["artist"] if meta else row["artist"]),
                {},
            ])
            index = week_index[row["chart_date"]]
            record[3][index] = min(record[3].get(index, 101), row["rank"])
        result[year] = {
            "weeks": weeks,
            "songs": [[record_id, title, artist, [value for pair in ranks.items() for value in pair]]
                      for record_id, title, artist, ranks in entries.values()],
        }
    return result


def save(directory, master, weekly, archive_through):
    directory.mkdir(parents=True, exist_ok=True)
    index = build_index(master, weekly)
    latest_day = max(row["chart_date"] for row in weekly)
    latest = sorted((row for row in weekly if row["chart_date"] == latest_day), key=lambda row: row["rank"])
    manifest = {
        "schema": 1,
        "first": min(row["chart_date"] for row in weekly),
        "through": latest_day,
        "archiveThrough": archive_through,
        "weekCount": len({row["chart_date"] for row in weekly}),
        "years": list(index),
        "latest": [{"rank": row["rank"], "title": clean(row["title"]), "artist": clean(row["artist"])}
                   for row in latest if row["rank"] <= 20],
    }
    for name, content in [(year, data) for year, data in index.items()] + [("index", manifest)]:
        (directory / f"{name}.json").write_text(
            json.dumps(content, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8"
        )
    print(f"{len(weekly)} weekly entries, {manifest['weekCount']} published weeks, {manifest['first']} to {latest_day}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path, help="Original Billboard Japan weekly Hot 100 ZIP")
    parser.add_argument("--output", type=Path, default=Path("drive-dj-charts"))
    parser.add_argument("--update", action="store_true", help="Follow official previous-week links to the archive boundary (requires lxml)")
    args = parser.parse_args()
    save(args.output, *snapshots(args.archive, args.update))
