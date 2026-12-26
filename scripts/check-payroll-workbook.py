"""Second check of a payroll Excel: recalculate every formula in it and compare with the figure beside it.

A payroll sheet carries each formula with the result Phoenix worked out. Excel recalculates the
formulas when the file is opened, so a formula that does not reproduce its result shows a different
salary from the one Phoenix saved. This reads the file with an engine that has nothing to do with
Phoenix (the free `formulas` package, EUPL) and lists every cell where the two part. It reads one
file, writes nothing, and opens no connection.

    python -m venv <folder>
    <folder>/Scripts/python -m pip install formulas openpyxl        (Linux: <folder>/bin/python)
    <folder>/Scripts/python scripts/check-payroll-workbook.py <file.xlsx> [--show]

Exit 0 = every formula reproduces its figure. 1 = at least one does not. 2 = the file could not be
checked in full, which is never a pass. Amounts are printed only with --show: the file holds salaries.
A formula with no saved figure beside it (the "Working Days Calc" helper sheet) has nothing to
compare and is counted apart.
"""

import argparse
import os
import sys
import warnings

TOLERANCE = 0.011
HEADER_ROW = 5


def main() -> int:
    parser = argparse.ArgumentParser(allow_abbrev=False, description="Recalculate a payroll Excel and compare every formula with its saved figure.")
    parser.add_argument("file")
    parser.add_argument("--show", action="store_true", help="print the amounts as well as the cells")
    args = parser.parse_args()
    if not os.path.isfile(args.file):
        print(f"No such file: {args.file}")
        return 2

    warnings.filterwarnings("ignore")
    try:
        import formulas
        import numpy
        import openpyxl
    except ImportError as missing:
        print(f"Not checked: {missing.name} is not installed (pip install formulas openpyxl).")
        return 2

    written = openpyxl.load_workbook(args.file)
    saved = openpyxl.load_workbook(args.file, data_only=True)
    solution = formulas.ExcelModel().loads(args.file).finish().calculate()
    recalculated = {}
    for answer in solution.values():
        ranges = getattr(answer, "ranges", None)
        if ranges:
            recalculated[(ranges[0]["sheet"].upper(), ranges[0]["ref"])] = numpy.asarray(answer.value).ravel()[0]

    agreed = 0
    nothing_saved = 0
    not_calculated = []
    differing = []
    for sheet in written.worksheets:
        for row in sheet.iter_rows():
            for cell in row:
                if not (isinstance(cell.value, str) and cell.value.startswith("=")):
                    continue
                before = saved[sheet.title][cell.coordinate].value
                if before is None:
                    nothing_saved += 1
                    continue
                key = (sheet.title.upper(), cell.coordinate)
                if key not in recalculated:
                    not_calculated.append(f"{sheet.title}!{cell.coordinate}")
                    continue
                after = recalculated[key]
                try:
                    same = abs(float(after) - float(before)) <= TOLERANCE
                except (TypeError, ValueError):
                    same = str(after) == str(before)
                if same:
                    agreed += 1
                else:
                    heading = sheet.cell(row=HEADER_ROW, column=cell.column).value
                    differing.append((sheet.title, cell.coordinate, heading, before, after))

    print(f"{os.path.basename(args.file)}: {agreed} formulas agree, {len(differing)} differ, {len(not_calculated)} not calculated, {nothing_saved} with no saved figure to compare.")
    for title, where, heading, before, after in differing:
        amounts = f": saved {before}, recalculated {after}" if args.show else ""
        print(f"  {title}!{where} {heading or ''}{amounts}")
    for where in not_calculated:
        print(f"  not calculated: {where}")
    if differing:
        return 1
    if not_calculated or (agreed == 0 and nothing_saved == 0 and not has_figures(saved)):
        return 2
    return 0


def has_figures(workbook) -> bool:
    """A file with no formula is right as it stands, as long as it holds figures at all."""
    return any(isinstance(cell.value, (int, float)) for sheet in workbook.worksheets for row in sheet.iter_rows() for cell in row)


if __name__ == "__main__":
    sys.exit(main())
