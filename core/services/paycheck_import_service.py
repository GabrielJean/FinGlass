import csv
import io
import re
from datetime import date, datetime
from decimal import Decimal
from xml.etree.ElementTree import ParseError
from zipfile import BadZipFile, ZipFile

from defusedxml.common import DefusedXmlException
from django.core.exceptions import ValidationError
from openpyxl import load_workbook
from openpyxl.utils.exceptions import InvalidFileException

from core.models import Paycheck


COLUMNS = (
    ("Pay Date", "pay_date"),
    ("Pay Week", "pay_week"),
    ("Cheque Number", "cheque_number"),
    ("Pay Type", "pay_type"),
    ("Pay Group", "pay_group"),
    ("Department", "department"),
    ("Gross", "gross"),
    ("Taxes", "taxes"),
    ("Deductions", "deductions"),
    ("Net", "net"),
)
MONEY_FIELDS = ("gross", "taxes", "deductions", "net")
AMOUNT_PATTERN = re.compile(r"[+-]?\$?(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)(?:\.[0-9]{1,2})?")
MAX_WORKBOOK_BYTES = 32 * 1024 * 1024
MAX_WORKSHEET_ROWS = 20_000


def _parse_pay_date(value):
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    try:
        return date.fromisoformat(value)
    except ValueError:
        return datetime.strptime(value, "%B %d, %Y").date()


def _parse_amount(value):
    if isinstance(value, float):
        value = format(value, ".15g")
    else:
        value = str(value)
    if value.startswith("(") and value.endswith(")"):
        value = "-" + value[1:-1].strip()
    if not AMOUNT_PATTERN.fullmatch(value):
        raise ValueError("Invalid amount")
    return Decimal(value.replace("$", "").replace(",", ""))


def _columns(cells):
    headers = [str(value or "").strip().casefold() for value in cells]
    if any(headers.count(label.casefold()) != 1 for label, _ in COLUMNS):
        return None
    return [(headers.index(label.casefold()), label, field) for label, field in COLUMNS]


def _parse_row(cells, columns, location):
    row = {}
    for index, label, field in columns:
        value = cells[index]
        if isinstance(value, str):
            value = value.strip()
        try:
            if field == "pay_date":
                value = _parse_pay_date(value)
            elif field in MONEY_FIELDS:
                value = _parse_amount(value)
            elif value is None:
                value = ""
            row[field] = Paycheck._meta.get_field(field).clean(value, None)
        except (TypeError, ValueError, ValidationError):
            raise ValueError(f"{location}: invalid {label}.") from None
    return location, row


def _missing_columns():
    labels = ", ".join(label for label, _ in COLUMNS)
    return ValueError(f"Expected one header column for each of: {labels}.")


def _parse_csv(contents):
    try:
        source = contents.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise ValueError("Save the file as a UTF-8 CSV and try again.") from None

    reader = csv.reader(io.StringIO(source, newline=""), strict=True)
    try:
        headers = next(reader, [])
        columns = _columns(headers)
        if columns is None:
            raise _missing_columns()
        last_column = max(index for index, _, _ in columns)

        paychecks = []
        for cells in reader:
            if not any(value.strip() for value in cells):
                continue
            if len(cells) <= last_column or any(value.strip() for value in cells[len(headers):]):
                raise ValueError(f"CSV line {reader.line_num}: unexpected number of columns.")
            paychecks.append(_parse_row(cells, columns, f"CSV line {reader.line_num}"))
    except csv.Error:
        raise ValueError(f"Invalid CSV near line {reader.line_num}. Check the quoting and delimiters.") from None

    return paychecks


def _workbook_values(cells, cheque_column):
    values = [cell.value for cell in cells]
    cheque = cells[cheque_column]
    if isinstance(cheque.value, int) and re.fullmatch(r"0+", cheque.number_format):
        values[cheque_column] = str(cheque.value).zfill(len(cheque.number_format))
    return values


def _parse_workbook(contents):
    workbook_file = io.BytesIO(contents)
    try:
        with ZipFile(workbook_file) as archive:
            expanded_size = sum(entry.file_size for entry in archive.infolist())
    except BadZipFile:
        raise ValueError("Unable to read this Excel workbook. Choose a valid .xlsx file.") from None
    if expanded_size > MAX_WORKBOOK_BYTES:
        raise ValueError("The Excel workbook is too large to process.")
    try:
        workbook = load_workbook(workbook_file, read_only=True, data_only=True, keep_links=False)
    except (BadZipFile, KeyError, OSError, ParseError, DefusedXmlException, InvalidFileException, ValueError):
        raise ValueError("Unable to read this Excel workbook. Choose a valid .xlsx file.") from None

    paychecks = []
    found_sheet = False
    try:
        for sheet_number, worksheet in enumerate(workbook.worksheets, start=1):
            # Read actual cell positions; the workbook's declared used range can be stale.
            worksheet.reset_dimensions()
            cells_by_row = worksheet.iter_rows(max_col=64)
            columns = _columns([cell.value for cell in next(cells_by_row, ())])
            if columns is None:
                continue
            found_sheet = True
            cheque_column = next(index for index, _, field in columns if field == "cheque_number")
            for row_number, cells in enumerate(cells_by_row, start=2):
                if row_number > MAX_WORKSHEET_ROWS:
                    raise ValueError(f"Worksheet {sheet_number} exceeds {MAX_WORKSHEET_ROWS:,} rows.")
                values = _workbook_values(cells, cheque_column)
                if not any(value is not None and str(value).strip() for value in values):
                    continue
                paychecks.append(_parse_row(values, columns, f"Worksheet {sheet_number}, row {row_number}"))
    except (BadZipFile, KeyError, OSError, ParseError, DefusedXmlException):
        raise ValueError("Unable to read worksheet data. Choose a valid .xlsx file.") from None
    finally:
        workbook.close()

    if not found_sheet:
        raise _missing_columns()
    return paychecks


def parse_paychecks(contents, *, spreadsheet=False):
    paychecks = _parse_workbook(contents) if spreadsheet else _parse_csv(contents)
    if not paychecks:
        raise ValueError("The file does not contain any paychecks.")
    return paychecks
