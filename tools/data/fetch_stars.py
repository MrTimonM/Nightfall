"""Optional: refresh tools/data/bright_stars.csv from Wikidata (needs internet).

The normal asset build does NOT run this; it reads the committed CSV offline.
Source : https://query.wikidata.org/sparql   Licence: CC0 1.0 (public domain dedication)
Selects: items with a Bright Star Catalogue "HR n" code (P528, qualifier P972 = Q499138),
         right ascension P6257, declination P6258 (degrees), epoch P6259 = J2000.0 (Q1264450)
         or not stated (e.g. Epsilon Sagittarii; checked to be J2000 against the Yale catalogue),
         apparent magnitude P1215 qualified with the V band (P1227 = Q4892529), V < 4.7.
Two bright stars have a Wikidata position but no V-band value. Their V magnitudes (two numbers)
are taken from the Yale Bright Star Catalogue, see VMAG_FILL.
The CSV keeps every returned row; choosing between duplicates happens in build_assets.py.
"""
import csv
import io
import urllib.parse
import urllib.request
from pathlib import Path

LABEL = """
  OPTIONAL { ?item rdfs:label ?en FILTER(lang(?en) = "en") }
  OPTIONAL { ?item rdfs:label ?mul FILTER(lang(?mul) = "mul") }
  BIND(COALESCE(?en, ?mul, "") AS ?label)
"""
QUERY = """
SELECT ?item ?label ?code ?ra ?dec ?mag ?epoch WHERE {
  ?item p:P528 ?c . ?c ps:P528 ?code ; pq:P972 wd:Q499138 .
  ?item p:P1215 ?m . ?m ps:P1215 ?mag ; pq:P1227 wd:Q4892529 .
  FILTER(?mag < 4.7)
  ?item wdt:P6257 ?ra ; wdt:P6258 ?dec .
  OPTIONAL { ?item wdt:P6259 ?epoch }
""" + LABEL + "}"
# HR number -> V magnitude from the Yale catalogue (delta Velorum, beta Muscae)
VMAG_FILL = {3485: 1.96, 4844: 3.05}
FILL_QUERY = """
SELECT ?item ?label ?code ?ra ?dec ?epoch WHERE {
  VALUES ?code { %s }
  ?item p:P528 ?c . ?c ps:P528 ?code ; pq:P972 wd:Q499138 .
  ?item wdt:P6257 ?ra ; wdt:P6258 ?dec .
  OPTIONAL { ?item wdt:P6259 ?epoch }
""" % " ".join(f'"HR {n}"' for n in VMAG_FILL) + LABEL + "}"
J2000 = ("", "http://www.wikidata.org/entity/Q1264450")


def ask(query):
    req = urllib.request.Request(
        "https://query.wikidata.org/sparql",
        data=urllib.parse.urlencode({"query": query}).encode(),
        headers={"Accept": "text/csv", "User-Agent": "star-subset-build/1.0"},
    )
    text = urllib.request.urlopen(req, timeout=90).read().decode("utf-8")
    return [r for r in csv.DictReader(io.StringIO(text)) if r["epoch"] in J2000]


def main():
    rows = set()
    for r in ask(QUERY) + ask(FILL_QUERY):
        hr = r["code"].replace("HR", "").strip()
        if hr.isdigit():
            mag = r.get("mag") or VMAG_FILL[int(hr)]
            rows.add((int(hr), r["item"].rsplit("/", 1)[-1], r["label"],
                      f'{float(r["ra"]):.5f}', f'{float(r["dec"]):.5f}', f'{float(mag):.2f}'))
    out = Path(__file__).with_name("bright_stars.csv")
    with out.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["hr", "wikidata", "label", "ra_deg_j2000", "dec_deg_j2000", "vmag"])
        w.writerows(sorted(rows))
    print(len(rows), "rows ->", out)


if __name__ == "__main__":
    main()
