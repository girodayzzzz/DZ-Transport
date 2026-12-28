"""Build the inquiry directory from the official GeoNames zip downloads.

Download CC.zip into a staging directory from https://download.geonames.org/export/zip/
and the place-only archives into its places/ subdirectory from export/dump/.
Then run python3 scripts/build-inquiry-directory.py path/to/staging.
"""
import gzip
import json
import re
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PLACE_ONLY = {'BA', 'GR', 'ME', 'XK'}
schema = (ROOT / 'src/lib/form-schema.mjs').read_text(encoding='utf-8')
countries = re.search(r"countries = '([A-Z ]+)'", schema)[1].split()
output = ROOT / 'public/inquiry-directory'


def rows(archive, country):
    with zipfile.ZipFile(archive) as source:
        for line in source.read(country + '.txt').decode('utf-8').splitlines():
            yield line.split('\t')


def point(longitude, latitude):
    lon, lat = float(longitude), float(latitude)
    if -180 <= lon <= 180 and -90 <= lat <= 90 and (lon or lat):
        return round(lon, 3), round(lat, 3)


def locations(staging, country):
    if country in PLACE_ONLY:
        for row in rows(staging / 'places' / (country + '.zip'), country):
            if row[6] != 'P' or row[7] in {'PPLH', 'PPLQ', 'PPLW'}:
                continue
            coordinates = point(row[5], row[4])
            if coordinates and row[1]:
                yield '', row[1], *coordinates, row[2] if row[2] != row[1] else ''
    else:
        for row in rows(staging / (country + '.zip'), country):
            if len(row) < 11 or row[0] != country or not row[2]:
                continue
            town = re.sub(r' - (dostava|poštni predali)$', '', row[2]) if country == 'SI' else row[2]
            coordinates = point(row[10], row[9]) if row[9] and row[10] else None
            yield row[1], town, *(coordinates or (None, None))


def main(staging):
    output.mkdir(parents=True, exist_ok=True)
    for country in countries:
        entries = sorted(set(locations(staging, country)), key=lambda row: (row[:2], str(row[2:])))
        if not entries:
            raise ValueError(f'No entries for {country}')
        payload = json.dumps(entries, ensure_ascii=False, separators=(',', ':')).encode()
        with (output / (country + '.json.gz')).open('wb') as file:
            with gzip.GzipFile(filename='', fileobj=file, mode='wb', mtime=0) as compressed:
                compressed.write(payload)
        print(f'{country}: {len(entries)}')


if __name__ == '__main__':
    main(Path(sys.argv[1]))
