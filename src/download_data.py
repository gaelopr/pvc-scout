"""Download the MIT-BIH Arrhythmia Database (PhysioNet, open access) into data/mitdb/.

Usage:
    python src/download_data.py            # all 48 records (~100 MB)
    python src/download_data.py 100 101    # only the named records (fast smoke test)

Data source: Moody GB, Mark RG. The impact of the MIT-BIH Arrhythmia Database.
IEEE Eng in Med and Biol 20(3):45-50 (May-June 2001). doi:10.1109/51.932724
PhysioNet: https://physionet.org/content/mitdb/1.0.0/ (ODC-BY 1.0)
"""
import sys
from pathlib import Path

import wfdb

RECORDS = [
    "100", "101", "102", "103", "104", "105", "106", "107", "108", "109",
    "111", "112", "113", "114", "115", "116", "117", "118", "119", "121",
    "122", "123", "124", "200", "201", "202", "203", "205", "207", "208",
    "209", "210", "212", "213", "214", "215", "217", "219", "220", "221",
    "222", "223", "228", "230", "231", "232", "233", "234",
]

DATA_DIR = Path(__file__).resolve().parent.parent / "data" / "mitdb"


def main(records):
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    for rec in records:
        if (DATA_DIR / f"{rec}.dat").exists() and (DATA_DIR / f"{rec}.atr").exists():
            print(f"  {rec}: cached")
            continue
        wfdb.dl_files("mitdb", str(DATA_DIR), [f"{rec}.dat", f"{rec}.hea", f"{rec}.atr"])
        print(f"  {rec}: downloaded")


if __name__ == "__main__":
    recs = sys.argv[1:] or RECORDS
    main(recs)
    print(f"done -> {DATA_DIR}")
