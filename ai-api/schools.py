"""TutorMina Schools — API routes.

Kept separate from main.py so the schools offshoot can evolve without touching the marketplace
endpoints. Reuses main.py's Supabase service-role client, auth dependency, PDF extractor,
Daily.co helpers, and outbound mailer.
"""

import base64
import csv
import html
import io
import json
import logging
import re
import secrets
import uuid
import xml.etree.ElementTree as ET
import zipfile
from datetime import date, datetime, timedelta, timezone
from typing import Any, Optional

import httpx
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from pydantic import BaseModel

logger = logging.getLogger("tutormina-schools")

INTERNAL_EMAIL_DOMAIN = "accounts.tutormina.africa"
USERNAME_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{2,31}$")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
VALID_ROLES = {"super_admin", "admin", "teacher", "coach", "parent", "student", "class_rep"}
PHOTO_BUCKET = "professional-photos"
SCHOOL_BUCKET = "school-files"


# ---------------------------------------------------------------------------
# Request Schemas
# ---------------------------------------------------------------------------

class LiveClassJoinRequest(BaseModel):
    live_class_id: str


class SchoolLoginRequest(BaseModel):
    identifier: str
    password: str


class CompletePasswordResetRequest(BaseModel):
    new_password: str


class CreateAccountRequest(BaseModel):
    school_id: str
    full_name: str
    first_name: Optional[str] = None
    middle_name: Optional[str] = None
    last_name: Optional[str] = None
    username: str
    password: str
    email: Optional[str] = None
    phone: Optional[str] = None
    avatar_url: Optional[str] = None
    role: str
    member_title: Optional[str] = None
    must_reset_password: bool = True
    cohort_id: Optional[str] = None
    grade: Optional[str] = None
    sport: Optional[str] = None
    subject: Optional[str] = None
    student_id: Optional[str] = None
    relationship: Optional[str] = None


class ResetPasswordRequest(BaseModel):
    school_id: str
    user_id: str
    password: str
    must_reset_password: bool = True


class UpdateAccountRequest(BaseModel):
    school_id: str
    full_name: Optional[str] = None
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    username: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    avatar_url: Optional[str] = None


class SendCredentialsEmailRequest(BaseModel):
    school_id: str
    to: str
    full_name: str
    role_label: str
    username: str
    password: str
    login_url: str
    is_reset: bool = False


class ReviewSchoolApplicationRequest(BaseModel):
    decision: str  # 'approved' | 'declined'
    reason: Optional[str] = None


class EnrollStudentRequest(BaseModel):
    school_id: str
    cohort_id: str
    first_name: str
    middle_name: Optional[str] = None
    last_name: str
    age: Optional[int] = None
    sex: Optional[str] = None
    grade: Optional[str] = None
    parent_first_name: Optional[str] = None
    parent_last_name: Optional[str] = None
    parent_phone: Optional[str] = None
    parent_email: Optional[str] = None
    account_holder_title: str = "student"  # 'student' | 'parent'
    create_separate_parent_account: bool = False
    is_student_rep: bool = False
    is_parent_rep: bool = False
    student_username: Optional[str] = None
    student_password: Optional[str] = None
    parent_username: Optional[str] = None
    parent_password: Optional[str] = None


class LibraryStudentRequest(BaseModel):
    """A learner added to the school's student library. No class and no login yet."""
    school_id: str
    first_name: str
    middle_name: Optional[str] = None
    last_name: str
    age: Optional[int] = None
    sex: Optional[str] = None
    grade: Optional[str] = None
    parent_first_name: Optional[str] = None
    parent_last_name: Optional[str] = None
    parent_phone: Optional[str] = None
    parent_email: Optional[str] = None
    account_holder_title: str = "student"


class AddLibraryStudentToClassRequest(BaseModel):
    """Place an existing library learner into a class. Logins are created on first use."""
    school_id: str
    cohort_id: str
    account_holder_title: str = "student"  # 'student' | 'parent'
    create_separate_parent_account: bool = False
    is_student_rep: bool = False
    is_parent_rep: bool = False


class ToggleClassRepRequest(BaseModel):
    school_id: str
    cohort_id: str
    is_student_rep: Optional[bool] = None
    is_parent_rep: Optional[bool] = None


class SpreadsheetSheet(BaseModel):
    name: str
    rows: list[list[str]]
    highlightedRows: Optional[list[int]] = None


class ExportExcelRequest(BaseModel):
    school_id: str
    title: str
    sheets: list[SpreadsheetSheet]
    teacher_notes: Optional[str] = None
    save_to_storage: bool = True


# ---------------------------------------------------------------------------
# Pure-Python Word (.docx) & Excel (.xlsx / .csv) Helpers
# ---------------------------------------------------------------------------

def _extract_docx_text(file_bytes: bytes) -> str:
    """Extract paragraphs and tables from a .docx OOXML archive using standard library XML."""
    ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
    try:
        with zipfile.ZipFile(io.BytesIO(file_bytes)) as zf:
            if "word/document.xml" not in zf.namelist():
                raise ValueError("Not a valid Word .docx document.")
            xml_bytes = zf.read("word/document.xml")
    except zipfile.BadZipFile as exc:
        raise ValueError("Corrupted or unsupported .docx file.") from exc

    try:
        root = ET.fromstring(xml_bytes)
    except ET.ParseError as exc:
        raise ValueError("Could not parse .docx XML structure.") from exc
    body = root.find("w:body", ns)
    if body is None:
        return ""

    blocks: list[str] = []
    for child in body:
        tag = child.tag.rsplit("}", 1)[-1]
        if tag == "p":
            runs = [t.text for t in child.findall(".//w:t", ns) if t.text]
            line = "".join(runs).strip()
            if line:
                blocks.append(line)
        elif tag == "tbl":
            table_lines: list[str] = []
            for tr in child.findall(".//w:tr", ns):
                cells: list[str] = []
                for tc in tr.findall("./w:tc", ns):
                    cell_text = " ".join(
                        "".join(t.text for t in p.findall(".//w:t", ns) if t.text).strip()
                        for p in tc.findall(".//w:p", ns)
                    ).strip()
                    cells.append(cell_text)
                if any(cells):
                    table_lines.append(" | ".join(cells))
            if table_lines:
                blocks.append("\n".join(table_lines))
    return "\n\n".join(blocks)


def _col_letters_to_index(cell_ref: str) -> int:
    letters = "".join(ch for ch in cell_ref if ch.isalpha()).upper()
    idx = 0
    for ch in letters:
        idx = idx * 26 + (ord(ch) - ord("A") + 1)
    return max(0, idx - 1)


def _index_to_col_letters(idx: int) -> str:
    n = idx + 1
    chars: list[str] = []
    while n > 0:
        n, rem = divmod(n - 1, 26)
        chars.append(chr(ord("A") + rem))
    return "".join(reversed(chars))


def _parse_xlsx_bytes(file_bytes: bytes) -> list[dict[str, Any]]:
    """Parse an .xlsx workbook into [{ name, rows: string[][] }] using standard library XML."""
    ns_main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    ns_rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    try:
        zf = zipfile.ZipFile(io.BytesIO(file_bytes))
    except zipfile.BadZipFile as exc:
        raise ValueError("Invalid .xlsx file.") from exc

    with zf:
        shared_strings: list[str] = []
        if "xl/sharedStrings.xml" in zf.namelist():
            ss_root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in ss_root.findall(f"{{{ns_main}}}si"):
                texts = [t.text or "" for t in si.findall(f".//{{{ns_main}}}t")]
                shared_strings.append("".join(texts))

        rels_map: dict[str, str] = {}
        if "xl/_rels/workbook.xml.rels" in zf.namelist():
            rels_root = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
            for rel in rels_root:
                rid = rel.attrib.get("Id", "")
                target = rel.attrib.get("Target", "").lstrip("/")
                if target and not target.startswith("xl/"):
                    target = f"xl/{target}"
                rels_map[rid] = target

        sheet_Specs: list[tuple[str, str]] = []
        if "xl/workbook.xml" in zf.namelist():
            wb_root = ET.fromstring(zf.read("xl/workbook.xml"))
            for i, sh in enumerate(wb_root.findall(f".//{{{ns_main}}}sheet"), start=1):
                name = sh.attrib.get("name") or f"Sheet{i}"
                rid = sh.attrib.get(f"{{{ns_rel}}}id", "")
                path = rels_map.get(rid) or f"xl/worksheets/sheet{i}.xml"
                if path in zf.namelist():
                    sheet_Specs.append((name, path))

        if not sheet_Specs:
            for name in sorted(zf.namelist()):
                if name.startswith("xl/worksheets/sheet") and name.endswith(".xml"):
                    sheet_Specs.append((name.rsplit("/", 1)[-1].replace(".xml", ""), name))

        sheets: list[dict[str, Any]] = []
        for sheet_name, sheet_path in sheet_Specs:
            sh_root = ET.fromstring(zf.read(sheet_path))
            parsed_rows: list[list[str]] = []
            max_cols = 0
            for row_el in sh_root.findall(f".//{{{ns_main}}}sheetData/{{{ns_main}}}row"):
                row_cells: dict[int, str] = {}
                next_col = 0
                for c_el in row_el.findall(f"{{{ns_main}}}c"):
                    ref = c_el.attrib.get("r", "")
                    col_idx = _col_letters_to_index(ref) if ref else next_col
                    next_col = col_idx + 1
                    ctype = c_el.attrib.get("t", "")
                    val = ""
                    if ctype == "inlineStr":
                        val = "".join(t.text or "" for t in c_el.findall(f".//{{{ns_main}}}t"))
                    else:
                        v_el = c_el.find(f"{{{ns_main}}}v")
                        raw_v = v_el.text if v_el is not None and v_el.text is not None else ""
                        if ctype == "s":
                            try:
                                val = shared_strings[int(raw_v)]
                            except (ValueError, IndexError):
                                val = raw_v
                        elif ctype == "b":
                            val = "TRUE" if raw_v == "1" else "FALSE"
                        else:
                            val = raw_v
                    row_cells[col_idx] = val
                if row_cells:
                    row_len = max(row_cells.keys()) + 1
                    max_cols = max(max_cols, row_len)
                    parsed_rows.append([row_cells.get(ci, "") for ci in range(row_len)])
                else:
                    parsed_rows.append([])
            # Pad rows to uniform width (at least 4 cols, 5 rows for convenient editing)
            width = max(max_cols, 4)
            normalized = [r + [""] * (width - len(r)) for r in parsed_rows]
            if not normalized:
                normalized = [["" for _ in range(width)] for _ in range(5)]
            sheets.append({"name": sheet_name, "rows": normalized})
        return sheets


def _parse_csv_bytes(file_bytes: bytes, delimiter: str = ",") -> list[dict[str, Any]]:
    text = file_bytes.decode("utf-8-sig", errors="replace")
    reader = csv.reader(io.StringIO(text), delimiter=delimiter)
    rows = [list(r) for r in reader]
    width = max((len(r) for r in rows), default=4)
    width = max(width, 4)
    normalized = [r + [""] * (width - len(r)) for r in rows] or [["" for _ in range(width)] for _ in range(5)]
    return [{"name": "Sheet1", "rows": normalized}]


def _build_xlsx_bytes(sheets: list[SpreadsheetSheet], teacher_notes: Optional[str] = None) -> bytes:
    """Create a valid OOXML .xlsx workbook in pure Python so it opens natively in Excel/Sheets."""
    export_sheets = list(sheets) if sheets else [SpreadsheetSheet(name="Sheet1", rows=[[""]])]
    if teacher_notes and teacher_notes.strip():
        note_rows = [["Teacher Notes"]] + [[line] for line in teacher_notes.strip().splitlines()]
        export_sheets.append(SpreadsheetSheet(name="Teacher Notes", rows=note_rows))

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        overrides = "\n".join(
            f'  <Override PartName="/xl/worksheets/sheet{i}.xml" '
            f'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            for i in range(1, len(export_sheets) + 1)
        )
        zf.writestr(
            "[Content_Types].xml",
            f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
{overrides}
</Types>""",
        )
        zf.writestr(
            "_rels/.rels",
            """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>""",
        )
        sheet_tags = "\n".join(
            f'    <sheet name="{html.escape((sh.name or f"Sheet{i}")[:31])}" sheetId="{i}" r:id="rId{i}"/>'
            for i, sh in enumerate(export_sheets, start=1)
        )
        zf.writestr(
            "xl/workbook.xml",
            f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
          xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
{sheet_tags}
  </sheets>
</workbook>""",
        )
        wb_rels = "\n".join(
            f'  <Relationship Id="rId{i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet{i}.xml"/>'
            for i in range(1, len(export_sheets) + 1)
        )
        zf.writestr(
            "xl/_rels/workbook.xml.rels",
            f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
{wb_rels}
</Relationships>""",
        )
        for i, sh in enumerate(export_sheets, start=1):
            row_xml_parts: list[str] = []
            for r_idx, row in enumerate(sh.rows, start=1):
                cell_parts: list[str] = []
                for c_idx, val in enumerate(row):
                    sval = str(val if val is not None else "")
                    if sval == "":
                        continue
                    ref = f"{_index_to_col_letters(c_idx)}{r_idx}"
                    # Check if purely numeric
                    if re.fullmatch(r"-?\d+(\.\d+)?", sval.strip()):
                        cell_parts.append(f'<c r="{ref}"><v>{sval.strip()}</v></c>')
                    else:
                        escaped = html.escape(sval)
                        cell_parts.append(
                            f'<c r="{ref}" t="inlineStr"><is><t xml:space="preserve">{escaped}</t></is></c>'
                        )
                row_xml_parts.append(f'    <row r="{r_idx}">{"".join(cell_parts)}</row>')
            zf.writestr(
                f"xl/worksheets/sheet{i}.xml",
                f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
{chr(10).join(row_xml_parts)}
  </sheetData>
</worksheet>""",
            )
    return buf.getvalue()


# ---------------------------------------------------------------------------
# Validation & Auth Helpers
# ---------------------------------------------------------------------------

def _normalize_username(raw: str) -> str:
    return raw.strip().lower().lstrip("@")


def _validate_username(raw: str) -> str:
    username = _normalize_username(raw)
    if not USERNAME_RE.match(username):
        raise HTTPException(
            status_code=400,
            detail="Username must be 3–32 characters using lowercase letters, numbers, dots, underscores, or hyphens.",
        )
    return username


def _validate_password(password: str, min_len: int = 6) -> str:
    if not password or len(password) < min_len:
        raise HTTPException(status_code=400, detail=f"Password must be at least {min_len} characters long.")
    return password


def _normalize_optional_email(raw: Optional[str]) -> Optional[str]:
    if not raw or not raw.strip():
        return None
    email = raw.strip().lower()
    if not EMAIL_RE.match(email):
        raise HTTPException(status_code=400, detail="Please enter a valid email address (or leave it blank).")
    return email


def _split_name(full_name: str) -> tuple[str, str]:
    parts = full_name.strip().split()
    if not parts:
        return "", ""
    return parts[0], " ".join(parts[1:])


def _generate_temp_password() -> str:
    upper = "ABCDEFGHJKLMNPQRSTUVWXYZ"
    lower = "abcdefghjkmnpqrstuvwxyz"
    digits = "23456789"
    p1 = secrets.choice(upper) + secrets.choice(lower) + secrets.choice(lower) + secrets.choice(digits)
    p2 = secrets.choice(upper) + secrets.choice(lower) + secrets.choice(digits) + secrets.choice(digits)
    return f"{p1}-{p2}"


def _make_unique_username(supabase, base_hint: str) -> str:
    cleaned = re.sub(r"[^a-z0-9._-]+", ".", base_hint.strip().lower()).strip("._-")
    if len(cleaned) < 3:
        cleaned = f"user.{cleaned or 'sch'}"
    cleaned = cleaned[:26]
    candidate = cleaned
    suffix = 1
    while True:
        clash = (
            supabase.table("sch_accounts")
            .select("user_id")
            .eq("username", candidate)
            .limit(1)
            .execute()
        ).data
        if not clash:
            return candidate
        suffix += 1
        candidate = f"{cleaned[:24]}.{suffix}"


def _is_platform_admin(supabase, user_id: str) -> bool:
    rows = (
        supabase.table("profiles")
        .select("role, status")
        .eq("id", user_id)
        .limit(1)
        .execute()
    ).data or []
    return bool(rows and rows[0].get("role") == "admin" and rows[0].get("status") == "approved")


def _caller_roles(supabase, school_id: str, user_id: str) -> list[dict[str, Any]]:
    return (
        supabase.table("sch_role_assignments")
        .select("role, cohort_id, grade, sport")
        .eq("school_id", school_id)
        .eq("user_id", user_id)
        .execute()
    ).data or []


def _caller_authority(supabase, school_id: str, user_id: str) -> tuple[bool, bool, bool]:
    rows = _caller_roles(supabase, school_id, user_id)
    is_super_admin = any(r.get("role") == "super_admin" for r in rows)
    is_admin = any(r.get("role") == "admin" for r in rows)
    is_staff = any(r.get("role") in ("super_admin", "admin", "teacher", "coach") for r in rows)
    return is_super_admin, is_admin, is_staff


def _caller_manages_cohort(supabase, school_id: str, cohort_id: str, user_id: str) -> bool:
    """True if the caller may enrol students into this class.

    Super Admins and unscoped Admins manage class structure. Teachers and coaches may
    only enrol into classes they teach (mirrors SQL sch_teaches_cohort).
    """
    cohorts = (
        supabase.table("sch_cohorts")
        .select("id, school_id, kind, grade, sport, teacher_id")
        .eq("id", cohort_id)
        .limit(1)
        .execute()
    ).data or []
    if not cohorts or cohorts[0].get("school_id") != school_id:
        return False
    c = cohorts[0]
    for r in _caller_roles(supabase, school_id, user_id):
        role = r.get("role")
        if role == "super_admin":
            return True
        if role == "admin" and not (r.get("cohort_id") or r.get("grade") or r.get("sport")):
            return True
        if role not in ("teacher", "coach"):
            continue
        if c.get("teacher_id") == user_id:
            return True
        if r.get("cohort_id") == c["id"]:
            return True
        if role == "teacher" and not r.get("cohort_id") and c.get("kind") == "class" and r.get("grade") and r.get("grade") == c.get("grade"):
            return True
        if role == "coach" and not r.get("cohort_id") and c.get("kind") == "team" and r.get("sport") and r.get("sport") == c.get("sport"):
            return True
    return False


def _count_role_holders(supabase, school_id: str, role_name: str, exclude_user_id: Optional[str] = None) -> int:
    rows = (
        supabase.table("sch_role_assignments")
        .select("user_id")
        .eq("school_id", school_id)
        .eq("role", role_name)
        .execute()
    ).data or []
    uids = {r["user_id"] for r in rows if r.get("user_id") and r.get("user_id") != exclude_user_id}
    return len(uids)


def _require_account_manager(
    supabase,
    school_id: str,
    caller_id: str,
    *,
    target_role: Optional[str] = None,
    target_user_id: Optional[str] = None,
    allow_teacher_for_learners: bool = False,
) -> tuple[bool, bool]:
    is_super_admin, is_admin, is_staff = _caller_authority(supabase, school_id, caller_id)
    if allow_teacher_for_learners and is_staff and target_role in ("student", "parent", "class_rep"):
        return is_super_admin, is_admin

    if not (is_super_admin or is_admin):
        raise HTTPException(status_code=403, detail="Only school administrators can manage user accounts.")

    if target_role in ("admin", "super_admin") and not is_super_admin:
        raise HTTPException(
            status_code=403,
            detail="Only a Super Admin can assign Admin or Super Admin roles.",
        )

    if is_admin and not is_super_admin and target_role and target_role not in ("teacher", "coach", "student", "parent", "class_rep"):
        raise HTTPException(
            status_code=403,
            detail="Admins can only add Teacher and Coach accounts.",
        )

    if target_user_id:
        member = (
            supabase.table("sch_members")
            .select("id")
            .eq("school_id", school_id)
            .eq("user_id", target_user_id)
            .limit(1)
            .execute()
        ).data
        if not member:
            raise HTTPException(status_code=404, detail="That user is not a member of this school.")
        if not is_super_admin:
            target_roles = (
                supabase.table("sch_role_assignments")
                .select("role")
                .eq("school_id", school_id)
                .eq("user_id", target_user_id)
                .execute()
            ).data or []
            if any(r.get("role") in ("admin", "super_admin") for r in target_roles):
                raise HTTPException(
                    status_code=403,
                    detail="Only a Super Admin can view or manage Admin and Super Admin accounts.",
                )

    return is_super_admin, is_admin


async def _supabase_password_signin(
    supabase_url: str, supabase_service_key: str, auth_email: str, password: str
) -> Optional[dict[str, Any]]:
    token_url = f"{supabase_url.rstrip('/')}/auth/v1/token?grant_type=password"
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            token_url,
            headers={"apikey": supabase_service_key, "Content-Type": "application/json"},
            json={"email": auth_email, "password": password},
        )
    if resp.status_code != 200:
        return None
    data = resp.json()
    if not data.get("access_token") or not data.get("refresh_token"):
        return None
    return data


def _provision_managed_user(
    supabase,
    *,
    creator_id: Optional[str],
    school_id: str,
    full_name: str,
    first_name: str,
    middle_name: Optional[str],
    last_name: str,
    username: str,
    password: str,
    contact_email: Optional[str],
    phone: Optional[str],
    avatar_url: Optional[str],
    role: str,
    member_title: str,
    must_reset_password: bool,
    cohort_id: Optional[str] = None,
    grade: Optional[str] = None,
    sport: Optional[str] = None,
    subject: Optional[str] = None,
) -> dict[str, Any]:
    """Create a Supabase Auth user + sch_accounts + sch_members + sch_role_assignments atomically."""
    auth_email = contact_email or f"{username}@{INTERNAL_EMAIL_DOMAIN}"
    try:
        created = supabase.auth.admin.create_user(
            {
                "email": auth_email,
                "password": password,
                "email_confirm": True,
                "user_metadata": {
                    "full_name": full_name,
                    "first_name": first_name,
                    "last_name": last_name,
                    "username": username,
                    "member_title": member_title,
                    "app": "schools",
                    "managed_account": True,
                },
            }
        )
        new_user_id = created.user.id
    except Exception as exc:
        msg = str(exc)
        if "already" in msg.lower() or "registered" in msg.lower() or "duplicate" in msg.lower():
            raise HTTPException(
                status_code=409,
                detail=f"An account with email '{contact_email}' already exists. Leave email blank for a username-only login, or use another email.",
            ) from exc
        logger.exception("Failed to create auth user for %s", username)
        raise HTTPException(status_code=500, detail=f"Could not create user account: {msg}") from exc

    try:
        # Sync profiles metadata (avatar_url + learner_type='student' when applicable)
        profile_patch: dict[str, Any] = {
            "first_name": first_name,
            "last_name": last_name,
        }
        if member_title == "student":
            profile_patch["learner_type"] = "student"
        if avatar_url:
            profile_patch["avatar_url"] = avatar_url
        supabase.table("profiles").update(profile_patch).eq("id", new_user_id).execute()

        supabase.table("sch_accounts").insert(
            {
                "user_id": new_user_id,
                "username": username,
                "must_reset_password": must_reset_password,
                "created_by": creator_id,
            }
        ).execute()

        member_res = (
            supabase.table("sch_members")
            .insert(
                {
                    "school_id": school_id,
                    "user_id": new_user_id,
                    "full_name": full_name,
                    "first_name": first_name,
                    "middle_name": middle_name,
                    "last_name": last_name,
                    "member_title": member_title,
                    "username": username,
                    "email": contact_email,
                    "phone": phone,
                    "avatar_url": avatar_url,
                }
            )
            .execute()
        )
        member_id = member_res.data[0]["id"] if member_res.data else None

        supabase.table("sch_role_assignments").insert(
            {
                "school_id": school_id,
                "user_id": new_user_id,
                "role": role,
                "cohort_id": cohort_id or None,
                "grade": grade or None,
                "sport": sport or None,
                "subject": (subject or "").strip() or None,
            }
        ).execute()

        return {
            "user_id": new_user_id,
            "member_id": member_id,
            "full_name": full_name,
            "username": username,
            "password": password,
            "email": contact_email,
            "phone": phone,
            "avatar_url": avatar_url,
            "role": role,
            "member_title": member_title,
        }
    except Exception as exc:
        logger.exception("Rolling back auth user %s after DB insert failure", new_user_id)
        try:
            supabase.auth.admin.delete_user(new_user_id)
        except Exception:
            logger.exception("Failed to clean up auth user %s during rollback", new_user_id)
        msg = str(exc)
        if "most 2 Super Admins" in msg or "most 5 Admins" in msg:
            raise HTTPException(status_code=409, detail=msg) from exc
        raise HTTPException(status_code=500, detail="Could not finish setting up this account. Please try again.") from exc


# ---------------------------------------------------------------------------
# Route Registration
# ---------------------------------------------------------------------------

def register(
    app,
    *,
    get_supabase,
    get_current_user,
    create_daily_room,
    create_meeting_token,
    supabase_url: str = "",
    supabase_service_key: str = "",
    send_email=None,
    extract_pdf_text=None,
):
    router = APIRouter(prefix="/schools", tags=["schools"])

    # ---- 1. Public School Registration Application (Vetting Queue) ----

    @router.post("/register-application")
    async def register_school_application(
        registered_name: str = Form(...),
        trading_name: str = Form(""),
        school_phase: str = Form("primary"),
        ownership_type: str = Form("public"),
        emis_or_reg_number: str = Form(...),
        office_phone: str = Form(...),
        admin_phone: str = Form(...),
        school_email: str = Form(...),
        street_address_json: str = Form(...),
        postal_same_as_street: bool = Form(True),
        postal_address_json: str = Form("{}"),
        contact_first_name: str = Form(...),
        contact_last_name: str = Form(...),
        contact_id_passport: str = Form(...),
        contact_email: str = Form(...),
        password: str = Form(...),
        certificate: UploadFile = File(...),
        admin_photo: Optional[UploadFile] = File(None),
    ):
        """Submit a new school registration application for TutorMina Admin approval."""
        supabase = get_supabase()
        if not supabase:
            raise HTTPException(status_code=503, detail="Database not configured.")

        reg_name = registered_name.strip()
        trad_name = trading_name.strip() or reg_name
        if not reg_name:
            raise HTTPException(status_code=400, detail="School Registered Name is required.")
        if school_phase not in ("primary", "high"):
            raise HTTPException(status_code=400, detail="Choose whether the school is a Primary School or High School.")
        if ownership_type not in ("public", "private"):
            raise HTTPException(status_code=400, detail="Choose whether the school is Public or Private.")
        if not emis_or_reg_number.strip():
            label = "DBE EMIS Number" if ownership_type == "public" else "Registration Number"
            raise HTTPException(status_code=400, detail=f"{label} is required.")

        clean_school_email = _normalize_optional_email(school_email)
        clean_contact_email = _normalize_optional_email(contact_email)
        if not clean_school_email or not clean_contact_email:
            raise HTTPException(status_code=400, detail="Both school email and administrator email are required.")
        if clean_school_email == clean_contact_email:
            raise HTTPException(
                status_code=400,
                detail="The administrator's email address cannot be the same as the school's email address.",
            )

        _validate_password(password, min_len=8)
        c_first = contact_first_name.strip()
        c_last = contact_last_name.strip()
        c_id = contact_id_passport.strip()
        if not c_first or not c_last or not c_id:
            raise HTTPException(status_code=400, detail="Administrator name, surname, and ID/Passport number are required.")

        try:
            street_addr = json.loads(street_address_json or "{}")
            postal_addr = street_addr if postal_same_as_street else json.loads(postal_address_json or "{}")
        except json.JSONDecodeError as exc:
            raise HTTPException(status_code=400, detail="Invalid address format.") from exc

        # Check duplicate school name
        existing_schools = (
            supabase.table("sch_schools")
            .select("id, name")
            .ilike("name", reg_name)
            .execute()
        ).data or []
        if any(s["name"].strip().lower() == reg_name.lower() for s in existing_schools):
            raise HTTPException(status_code=409, detail="A school with that registered name already exists.")

        cert_bytes = await certificate.read()
        if not cert_bytes:
            raise HTTPException(status_code=400, detail="Please upload the school's registration certificate.")
        if len(cert_bytes) > 25 * 1024 * 1024:
            raise HTTPException(status_code=413, detail="Registration certificate must be under 25 MB.")

        photo_bytes: Optional[bytes] = None
        photo_ext = "jpg"
        photo_mime = "image/jpeg"
        if admin_photo and admin_photo.filename:
            photo_bytes = await admin_photo.read()
            if len(photo_bytes) > 10 * 1024 * 1024:
                raise HTTPException(status_code=413, detail="Administrator photo must be under 10 MB.")
            photo_ext = (admin_photo.filename.rsplit(".", 1)[-1] if "." in admin_photo.filename else "jpg").lower()
            photo_mime = admin_photo.content_type or "image/jpeg"

        full_name = f"{c_first} {c_last}".strip()
        username = _make_unique_username(supabase, f"{c_first}.{c_last}")

        # 1. Create Supabase Auth user for the primary Super Admin
        try:
            created = supabase.auth.admin.create_user(
                {
                    "email": clean_contact_email,
                    "password": password,
                    "email_confirm": True,
                    "user_metadata": {
                        "full_name": full_name,
                        "first_name": c_first,
                        "last_name": c_last,
                        "username": username,
                        "app": "schools",
                        "managed_account": True,
                    },
                }
            )
            new_user_id = created.user.id
        except Exception as exc:
            msg = str(exc)
            if "already" in msg.lower() or "registered" in msg.lower() or "duplicate" in msg.lower():
                raise HTTPException(
                    status_code=409,
                    detail="An account with this administrator email address already exists. Please sign in or use another email.",
                ) from exc
            logger.exception("Failed creating school applicant auth user")
            raise HTTPException(status_code=500, detail="Could not create administrator account.") from exc

        school_id = str(uuid.uuid4())
        try:
            # 2. Upload photo if provided
            photo_url: Optional[str] = None
            if photo_bytes:
                photo_path = f"schools/{new_user_id}/admin_{uuid.uuid4().hex[:8]}.{photo_ext}"
                supabase.storage.from_(PHOTO_BUCKET).upload(
                    photo_path,
                    photo_bytes,
                    {"content-type": photo_mime, "upsert": "true"},
                )
                photo_url = supabase.storage.from_(PHOTO_BUCKET).get_public_url(photo_path)

            # 3. Upload registration certificate to private school-files bucket
            safe_cert_name = re.sub(r"[^\w.-]+", "_", certificate.filename or "certificate.pdf")
            cert_path = f"{school_id}/registration_certificate_{uuid.uuid4().hex[:8]}_{safe_cert_name}"
            supabase.storage.from_(SCHOOL_BUCKET).upload(
                cert_path,
                cert_bytes,
                {"content-type": certificate.content_type or "application/octet-stream", "upsert": "true"},
            )

            address_summary = ", ".join(
                part for part in [street_addr.get("street"), street_addr.get("suburb"), street_addr.get("city"), street_addr.get("code")] if part
            )

            # 4. Insert school application row (pending approval)
            supabase.table("sch_schools").insert(
                {
                    "id": school_id,
                    "name": reg_name,
                    "trading_name": trad_name,
                    "school_phase": school_phase,
                    "ownership_type": ownership_type,
                    "emis_or_reg_number": emis_or_reg_number.strip(),
                    "email": clean_school_email,
                    "phone": office_phone.strip(),
                    "office_phone": office_phone.strip(),
                    "admin_phone": admin_phone.strip(),
                    "address": address_summary or None,
                    "street_address": street_addr,
                    "postal_same_as_street": postal_same_as_street,
                    "postal_address": postal_addr,
                    "registration_cert_path": cert_path,
                    "primary_contact": {
                        "first_name": c_first,
                        "last_name": c_last,
                        "id_passport": c_id,
                        "email": clean_contact_email,
                        "phone": admin_phone.strip(),
                        "photo_url": photo_url,
                    },
                    "approval_status": "pending",
                    "onboarding_completed": False,
                    "submitted_at": datetime.now(timezone.utc).isoformat(),
                    "created_by": new_user_id,
                }
            ).execute()

            # 5. Update profile + sch_accounts + sch_members + super_admin role
            profile_patch: dict[str, Any] = {"first_name": c_first, "last_name": c_last}
            if photo_url:
                profile_patch["avatar_url"] = photo_url
            supabase.table("profiles").update(profile_patch).eq("id", new_user_id).execute()

            supabase.table("sch_accounts").insert(
                {
                    "user_id": new_user_id,
                    "username": username,
                    "must_reset_password": False,
                    "created_by": new_user_id,
                }
            ).execute()

            supabase.table("sch_members").insert(
                {
                    "school_id": school_id,
                    "user_id": new_user_id,
                    "full_name": full_name,
                    "first_name": c_first,
                    "last_name": c_last,
                    "member_title": "super_admin",
                    "id_passport": c_id,
                    "username": username,
                    "email": clean_contact_email,
                    "phone": admin_phone.strip(),
                    "avatar_url": photo_url,
                }
            ).execute()

            supabase.table("sch_role_assignments").insert(
                {"school_id": school_id, "user_id": new_user_id, "role": "super_admin"}
            ).execute()

            # 6. Create in-app notification
            supabase.table("notifications").insert(
                {
                    "user_id": new_user_id,
                    "type": "application_received",
                    "title": "School application received",
                    "body": f"Thank you for registering {reg_name}. Our team is reviewing your application.",
                    "link": "/app",
                }
            ).execute()
        except Exception as exc:
            logger.exception("Rolling back school application for %s", reg_name)
            try:
                supabase.table("sch_schools").delete().eq("id", school_id).execute()
                supabase.auth.admin.delete_user(new_user_id)
            except Exception:
                logger.exception("Cleanup error after failed school registration")
            raise HTTPException(status_code=500, detail=f"Could not submit school application: {exc}") from exc

        # 7. Best-effort confirmation email (same UX as TutorMina vetting)
        if send_email:
            safe_school = html.escape(reg_name)
            safe_contact = html.escape(full_name)
            confirm_html = f"""
            <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #1f2933; line-height: 1.55;">
              <h2 style="color: #2f6f4f;">We’ve received your TutorMina Schools application</h2>
              <p>Hi {safe_contact},</p>
              <p>Thank you for submitting the registration application for <strong>{safe_school}</strong> on TutorMina Schools.</p>
              <p>Our administration team will verify your school details and registration certificate and notify you by email as soon as a decision is made.</p>
              <p>Once approved, you will be able to sign in using your school name (<strong>{safe_school}</strong>) and the password you created.</p>
            </div>
            """
            for recipient in {clean_contact_email, clean_school_email}:
                try:
                    send_email(recipient, f"We've received your TutorMina Schools application — {reg_name}", confirm_html)
                except Exception:
                    logger.warning("Failed sending school application confirmation email to %s", recipient)

        return {
            "school_id": school_id,
            "school_name": reg_name,
            "username": username,
            "approval_status": "pending",
        }

    @router.post("/resubmit-application/{school_id}")
    async def resubmit_school_application(
        school_id: str,
        registered_name: str = Form(...),
        trading_name: str = Form(""),
        school_phase: str = Form("primary"),
        ownership_type: str = Form("public"),
        emis_or_reg_number: str = Form(...),
        office_phone: str = Form(...),
        admin_phone: str = Form(...),
        school_email: str = Form(...),
        street_address_json: str = Form(...),
        postal_same_as_street: bool = Form(True),
        postal_address_json: str = Form("{}"),
        certificate: Optional[UploadFile] = File(None),
        user=Depends(get_current_user),
    ):
        """Allow a Super Admin of a declined school application to update details and resubmit."""
        supabase = get_supabase()
        if not supabase or not user:
            raise HTTPException(status_code=401, detail="Not authenticated.")
        is_super, _, _ = _caller_authority(supabase, school_id, user.id)
        if not is_super:
            raise HTTPException(status_code=403, detail="Only the school's Super Admin can resubmit this application.")

        street_addr = json.loads(street_address_json or "{}")
        postal_addr = street_addr if postal_same_as_street else json.loads(postal_address_json or "{}")
        updates: dict[str, Any] = {
            "name": registered_name.strip(),
            "trading_name": trading_name.strip() or registered_name.strip(),
            "school_phase": school_phase,
            "ownership_type": ownership_type,
            "emis_or_reg_number": emis_or_reg_number.strip(),
            "email": _normalize_optional_email(school_email),
            "phone": office_phone.strip(),
            "office_phone": office_phone.strip(),
            "admin_phone": admin_phone.strip(),
            "street_address": street_addr,
            "postal_same_as_street": postal_same_as_street,
            "postal_address": postal_addr,
            "approval_status": "pending",
            "approval_reason": None,
            "reviewed_by": None,
            "reviewed_at": None,
            "submitted_at": datetime.now(timezone.utc).isoformat(),
        }
        if certificate and certificate.filename:
            cert_bytes = await certificate.read()
            safe_cert_name = re.sub(r"[^\w.-]+", "_", certificate.filename)
            cert_path = f"{school_id}/registration_certificate_{uuid.uuid4().hex[:8]}_{safe_cert_name}"
            supabase.storage.from_(SCHOOL_BUCKET).upload(
                cert_path,
                cert_bytes,
                {"content-type": certificate.content_type or "application/octet-stream", "upsert": "true"},
            )
            updates["registration_cert_path"] = cert_path

        supabase.table("sch_schools").update(updates).eq("id", school_id).execute()
        return {"ok": True, "approval_status": "pending"}

    # ---- 2. TutorMina Platform Admin School Application Review ----

    @router.get("/admin/applications")
    async def list_school_applications(
        status: str = Query("pending"),
        user=Depends(get_current_user),
    ):
        """Return pending (or filtered) school applications for TutorMina Platform Admins."""
        supabase = get_supabase()
        if not supabase:
            raise HTTPException(status_code=503, detail="Database not configured.")
        if not user or not _is_platform_admin(supabase, user.id):
            raise HTTPException(status_code=403, detail="Platform admin access required.")

        q = supabase.table("sch_schools").select("*").order("submitted_at", desc=False)
        if status != "all":
            q = q.eq("approval_status", status)
        schools = q.execute().data or []

        enriched = []
        for s in schools:
            cert_url = None
            if s.get("registration_cert_path"):
                try:
                    signed = supabase.storage.from_(SCHOOL_BUCKET).create_signed_url(
                        s["registration_cert_path"], 3600
                    )
                    cert_url = signed.get("signedURL") or signed.get("signedUrl")
                except Exception:
                    logger.warning("Could not sign certificate URL for school %s", s.get("id"))
            enriched.append({**s, "registration_cert_url": cert_url})
        return enriched

    @router.post("/admin/applications/{school_id}/review")
    async def review_school_application(
        school_id: str,
        payload: ReviewSchoolApplicationRequest,
        user=Depends(get_current_user),
    ):
        """Approve or decline a school registration application (TutorMina Platform Admin)."""
        supabase = get_supabase()
        if not supabase:
            raise HTTPException(status_code=503, detail="Database not configured.")
        if not user or not _is_platform_admin(supabase, user.id):
            raise HTTPException(status_code=403, detail="Platform admin access required.")

        if payload.decision not in ("approved", "declined"):
            raise HTTPException(status_code=400, detail="Decision must be 'approved' or 'declined'.")
        reason = (payload.reason or "").strip()
        if payload.decision == "declined" and not reason:
            raise HTTPException(status_code=400, detail="A reason is required when declining an application.")

        school_rows = supabase.table("sch_schools").select("*").eq("id", school_id).limit(1).execute().data
        if not school_rows:
            raise HTTPException(status_code=404, detail="School application not found.")
        school = school_rows[0]

        now_iso = datetime.now(timezone.utc).isoformat()
        supabase.table("sch_schools").update(
            {
                "approval_status": payload.decision,
                "approval_reason": reason or None,
                "reviewed_by": user.id,
                "reviewed_at": now_iso,
            }
        ).eq("id", school_id).execute()

        applicant_id = school.get("created_by")
        if applicant_id:
            title = (
                f"{school['name']} has been approved!"
                if payload.decision == "approved"
                else f"Update on {school['name']} application"
            )
            body = (
                f"Your school registration is approved. Sign in with your school name ({school['name']}) and password to complete your school profile."
                if payload.decision == "approved"
                else f"Your school application was declined. Reason: {reason}"
            )
            try:
                supabase.table("notifications").insert(
                    {
                        "user_id": applicant_id,
                        "type": f"school_application_{payload.decision}",
                        "title": title,
                        "body": body,
                        "link": "/app",
                    }
                ).execute()
            except Exception:
                logger.warning("Could not insert approval notification for %s", applicant_id)

        if send_email:
            contact = school.get("primary_contact") or {}
            recipients = {e for e in [contact.get("email"), school.get("email")] if e}
            safe_school = html.escape(school["name"])
            if payload.decision == "approved":
                subj = f"Your TutorMina Schools application for {school['name']} has been approved"
                html_body = f"""
                <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #1f2933; line-height: 1.55;">
                  <h2 style="color: #2f6f4f;">Congratulations! {safe_school} is approved</h2>
                  <p>Your application to register <strong>{safe_school}</strong> on TutorMina Schools has been approved.</p>
                  <p>You can now sign in using your <strong>School Name ({safe_school})</strong> and the password you chose during registration, and complete your school’s initial profile setup.</p>
                </div>
                """
            else:
                subj = f"Your TutorMina Schools application for {school['name']} was declined"
                html_body = f"""
                <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #1f2933; line-height: 1.55;">
                  <h2 style="color: #b3261e;">Application update for {safe_school}</h2>
                  <p>Your application to register <strong>{safe_school}</strong> on TutorMina Schools was not approved at this time.</p>
                  <p><strong>Reason:</strong> {html.escape(reason)}</p>
                  <p>You may sign in to update your application details and resubmit.</p>
                </div>
                """
            for r_email in recipients:
                try:
                    send_email(r_email, subj, html_body)
                except Exception:
                    logger.warning("Failed sending decision email to %s", r_email)

        return {"ok": True, "approval_status": payload.decision}

    # ---- 3. Authentication (School Name / Username / Email) & First-Login Reset ----

    @router.post("/auth/login")
    async def login_with_identifier(payload: SchoolLoginRequest):
        """Authenticate using School Registered Name, Trading As Name, Username, or Email."""
        supabase = get_supabase()
        if not supabase or not supabase_url or not supabase_service_key:
            raise HTTPException(status_code=503, detail="Authentication service is not configured.")

        raw_id = (payload.identifier or "").strip()
        if not raw_id or not payload.password:
            raise HTTPException(status_code=400, detail="Enter your school name, username, or email and password.")

        invalid_msg = "Those login details don't match. Check your school name/username and password."
        candidate_user_ids: list[str] = []
        direct_emails: list[str] = []

        if "@" in raw_id:
            direct_emails.append(raw_id.lower())
        else:
            # 1. Exact username lookup
            uname = _normalize_username(raw_id)
            acct = (
                supabase.table("sch_accounts")
                .select("user_id")
                .eq("username", uname)
                .limit(1)
                .execute()
            ).data or []
            if acct:
                candidate_user_ids.append(acct[0]["user_id"])

            # 2. School Registered Name or Trading As Name lookup -> Super Admin(s) of matching school
            by_reg = (
                supabase.table("sch_schools")
                .select("id, name, trading_name, created_by")
                .ilike("name", raw_id)
                .execute()
            ).data or []
            by_trad = (
                supabase.table("sch_schools")
                .select("id, name, trading_name, created_by")
                .ilike("trading_name", raw_id)
                .execute()
            ).data or []
            matched_schools = [
                s for s in (by_reg + by_trad)
                if (s.get("name") or "").strip().lower() == raw_id.lower()
                or (s.get("trading_name") or "").strip().lower() == raw_id.lower()
            ]
            seen_schools: set[str] = set()
            for s in matched_schools:
                if s["id"] in seen_schools:
                    continue
                seen_schools.add(s["id"])
                if s.get("created_by") and s["created_by"] not in candidate_user_ids:
                    candidate_user_ids.append(s["created_by"])
                sa_rows = (
                    supabase.table("sch_role_assignments")
                    .select("user_id")
                    .eq("school_id", s["id"])
                    .eq("role", "super_admin")
                    .execute()
                ).data or []
                for sa in sa_rows:
                    if sa["user_id"] not in candidate_user_ids:
                        candidate_user_ids.append(sa["user_id"])

        for uid in candidate_user_ids:
            try:
                user_resp = supabase.auth.admin.get_user_by_id(uid)
                em = getattr(getattr(user_resp, "user", None), "email", None)
                if em and em not in direct_emails:
                    direct_emails.append(em)
            except Exception:
                logger.warning("Failed resolving auth email for user %s", uid)

        if not direct_emails:
            raise HTTPException(status_code=401, detail=invalid_msg)

        tokens: Optional[dict[str, Any]] = None
        signed_in_uid: Optional[str] = None
        for auth_email in direct_emails:
            try:
                res_data = await _supabase_password_signin(
                    supabase_url, supabase_service_key, auth_email, payload.password
                )
            except Exception as exc:
                logger.exception("Supabase password sign-in request failed")
                raise HTTPException(status_code=502, detail="Could not reach the sign-in service.") from exc
            if res_data:
                tokens = res_data
                signed_in_uid = (res_data.get("user") or {}).get("id")
                break

        if not tokens:
            raise HTTPException(status_code=401, detail=invalid_msg)

        must_reset = False
        if signed_in_uid:
            acct_row = (
                supabase.table("sch_accounts")
                .select("must_reset_password")
                .eq("user_id", signed_in_uid)
                .limit(1)
                .execute()
            ).data or []
            if acct_row:
                must_reset = bool(acct_row[0].get("must_reset_password"))

        return {
            "access_token": tokens["access_token"],
            "refresh_token": tokens["refresh_token"],
            "must_reset_password": must_reset,
        }

    @router.post("/auth/complete-password-reset")
    async def complete_first_login_password_reset(
        payload: CompletePasswordResetRequest,
        user=Depends(get_current_user),
    ):
        """Let a signed-in user replace their temporary password and clear must_reset_password."""
        supabase = get_supabase()
        if not supabase or not user:
            raise HTTPException(status_code=401, detail="Not authenticated.")
        new_pw = _validate_password(payload.new_password, min_len=8)
        try:
            supabase.auth.admin.update_user_by_id(user.id, {"password": new_pw})
            supabase.table("sch_accounts").update(
                {"must_reset_password": False, "updated_at": datetime.now(timezone.utc).isoformat()}
            ).eq("user_id", user.id).execute()
        except Exception as exc:
            logger.exception("Failed completing first-login password reset for %s", user.id)
            raise HTTPException(status_code=500, detail="Could not update password. Please try again.") from exc
        return {"ok": True}

    # ---- 4. Photo / Emblem Upload Helper ----

    @router.post("/upload-photo")
    async def upload_school_photo(
        school_id: str = Form(...),
        file: UploadFile = File(...),
        user=Depends(get_current_user),
    ):
        """Upload a teacher/coach headshot or school emblem and return its public URL."""
        supabase = get_supabase()
        if not supabase or not user:
            raise HTTPException(status_code=401, detail="Not authenticated.")
        _, _, is_staff = _caller_authority(supabase, school_id, user.id)
        if not is_staff:
            raise HTTPException(status_code=403, detail="Only school staff can upload images.")
        data = await file.read()
        if not data:
            raise HTTPException(status_code=400, detail="Uploaded image is empty.")
        if len(data) > 10 * 1024 * 1024:
            raise HTTPException(status_code=413, detail="Image must be under 10 MB.")
        ext = (file.filename.rsplit(".", 1)[-1] if file.filename and "." in file.filename else "jpg").lower()
        path = f"schools/{school_id}/{uuid.uuid4().hex}.{ext}"
        supabase.storage.from_(PHOTO_BUCKET).upload(
            path,
            data,
            {"content-type": file.content_type or "image/jpeg", "upsert": "true"},
        )
        url = supabase.storage.from_(PHOTO_BUCKET).get_public_url(path)
        return {"url": url, "path": path}

    # ---- 5. Managed Staff & Role Account Creation / Management ----

    @router.post("/accounts")
    async def create_account(payload: CreateAccountRequest, user=Depends(get_current_user)):
        """Create a ready-to-use school account with role caps & first-login password reset."""
        supabase = get_supabase()
        if not supabase:
            raise HTTPException(status_code=503, detail="Database not configured.")
        if not user:
            raise HTTPException(status_code=401, detail="Not authenticated.")
        if payload.role not in VALID_ROLES:
            raise HTTPException(status_code=400, detail="Invalid role selected.")

        _require_account_manager(
            supabase,
            payload.school_id,
            user.id,
            target_role=payload.role,
            allow_teacher_for_learners=True,
        )

        # Enforce Super Admin (max 2) & Admin (max 5) caps with friendly messages
        if payload.role == "super_admin" and _count_role_holders(supabase, payload.school_id, "super_admin") >= 2:
            raise HTTPException(status_code=409, detail="This school already has the maximum of 2 Super Admins.")
        if payload.role == "admin" and _count_role_holders(supabase, payload.school_id, "admin") >= 5:
            raise HTTPException(status_code=409, detail="This school already has the maximum of 5 Admins.")

        full_name = (payload.full_name or "").strip()
        if not full_name and (payload.first_name or payload.last_name):
            full_name = " ".join(p for p in [payload.first_name, payload.middle_name, payload.last_name] if p and p.strip())
        if not full_name:
            raise HTTPException(status_code=400, detail="Enter the person's name.")

        f_name = (payload.first_name or "").strip()
        l_name = (payload.last_name or "").strip()
        if not f_name and not l_name:
            f_name, l_name = _split_name(full_name)

        raw_uname = (payload.username or "").strip()
        username = _validate_username(raw_uname) if raw_uname else _make_unique_username(supabase, f"{f_name}.{l_name}")
        password = _validate_password(payload.password) if payload.password else _generate_temp_password()
        contact_email = _normalize_optional_email(payload.email)
        phone = (payload.phone or "").strip() or None

        existing_uname = (
            supabase.table("sch_accounts")
            .select("user_id")
            .eq("username", username)
            .limit(1)
            .execute()
        ).data
        if existing_uname:
            raise HTTPException(
                status_code=409,
                detail="That username is already taken. Please choose a different username.",
            )

        title = payload.member_title or (payload.role if payload.role != "class_rep" else "student")
        created = _provision_managed_user(
            supabase,
            creator_id=user.id,
            school_id=payload.school_id,
            full_name=full_name,
            first_name=f_name,
            middle_name=(payload.middle_name or "").strip() or None,
            last_name=l_name,
            username=username,
            password=password,
            contact_email=contact_email,
            phone=phone,
            avatar_url=payload.avatar_url,
            role=payload.role,
            member_title=title,
            must_reset_password=payload.must_reset_password,
            cohort_id=payload.cohort_id,
            grade=payload.grade,
            sport=payload.sport,
            subject=payload.subject,
        )

        if payload.role == "parent" and payload.student_id:
            supabase.table("sch_guardians").upsert(
                {
                    "school_id": payload.school_id,
                    "student_id": payload.student_id,
                    "user_id": created["user_id"],
                    "relationship": (payload.relationship or "").strip() or "Parent",
                },
                on_conflict="student_id,user_id",
            ).execute()

        return created

    # ---- 6. Teacher / Coach Class List Enrollment & Class Representatives ----

    @router.post("/students/enroll")
    async def enroll_student_with_account(payload: EnrollStudentRequest, user=Depends(get_current_user)):
        """Add a student to a class/extra-mural and auto-create their Student (and optional Parent) login."""
        supabase = get_supabase()
        if not supabase or not user:
            raise HTTPException(status_code=401, detail="Not authenticated.")

        _, _, is_staff = _caller_authority(supabase, payload.school_id, user.id)
        if not is_staff:
            raise HTTPException(status_code=403, detail="Only teachers, coaches, and admins can enroll students.")
        if not _caller_manages_cohort(supabase, payload.school_id, payload.cohort_id, user.id):
            raise HTTPException(status_code=403, detail="You can only enrol students into classes you teach.")

        if payload.account_holder_title not in ("student", "parent"):
            raise HTTPException(status_code=400, detail="Title must be recorded as 'student' or 'parent'.")

        s_first = payload.first_name.strip()
        s_mid = (payload.middle_name or "").strip() or None
        s_last = payload.last_name.strip()
        if not s_first or not s_last:
            raise HTTPException(status_code=400, detail="Student first name and surname are required.")

        p_first = (payload.parent_first_name or "").strip() or None
        p_last = (payload.parent_last_name or "").strip() or None
        p_phone = (payload.parent_phone or "").strip() or None
        p_email = _normalize_optional_email(payload.parent_email)

        s_full = " ".join(p for p in [s_first, s_mid, s_last] if p)
        s_uname = (
            _validate_username(payload.student_username)
            if payload.student_username and payload.student_username.strip()
            else _make_unique_username(supabase, f"{s_first}.{s_last}")
        )
        s_pw = _validate_password(payload.student_password) if payload.student_password else _generate_temp_password()

        primary_role = "parent" if payload.account_holder_title == "parent" else "student"
        primary_contact_email = p_email if (payload.account_holder_title == "parent" and not payload.create_separate_parent_account) else None

        primary_acct = _provision_managed_user(
            supabase,
            creator_id=user.id,
            school_id=payload.school_id,
            full_name=f"{p_first or ''} {p_last or ''}".strip() or s_full if payload.account_holder_title == "parent" else s_full,
            first_name=p_first or s_first if payload.account_holder_title == "parent" else s_first,
            middle_name=None if payload.account_holder_title == "parent" else s_mid,
            last_name=p_last or s_last if payload.account_holder_title == "parent" else s_last,
            username=s_uname,
            password=s_pw,
            contact_email=primary_contact_email,
            phone=p_phone if payload.account_holder_title == "parent" else None,
            avatar_url=None,
            role=primary_role,
            member_title=payload.account_holder_title,
            must_reset_password=True,
            cohort_id=payload.cohort_id,
            grade=payload.grade,
        )

        parent_acct: Optional[dict[str, Any]] = None
        if payload.create_separate_parent_account and (p_first or p_last):
            p_full = " ".join(p for p in [p_first, p_last] if p) or f"Parent of {s_first}"
            p_uname = (
                _validate_username(payload.parent_username)
                if payload.parent_username and payload.parent_username.strip()
                else _make_unique_username(supabase, f"{p_first or 'parent'}.{p_last or s_last}")
            )
            p_pw = _validate_password(payload.parent_password) if payload.parent_password else _generate_temp_password()
            parent_acct = _provision_managed_user(
                supabase,
                creator_id=user.id,
                school_id=payload.school_id,
                full_name=p_full,
                first_name=p_first or "Parent",
                middle_name=None,
                last_name=p_last or s_last,
                username=p_uname,
                password=p_pw,
                contact_email=p_email,
                phone=p_phone,
                avatar_url=None,
                role="parent",
                member_title="parent",
                must_reset_password=True,
                cohort_id=payload.cohort_id,
                grade=payload.grade,
            )

        student_uid = primary_acct["user_id"] if payload.account_holder_title == "student" else None
        parent_uid = (
            parent_acct["user_id"]
            if parent_acct
            else (primary_acct["user_id"] if payload.account_holder_title == "parent" else None)
        )

        student_res = (
            supabase.table("sch_students")
            .insert(
                {
                    "school_id": payload.school_id,
                    "first_name": s_first,
                    "middle_name": s_mid,
                    "last_name": s_last,
                    "age": payload.age,
                    "sex": payload.sex,
                    "grade": payload.grade,
                    "gender": payload.sex,
                    "user_id": student_uid,
                    "parent_first_name": p_first,
                    "parent_last_name": p_last,
                    "parent_phone": p_phone,
                    "parent_email": p_email,
                    "parent_user_id": parent_uid,
                    "account_holder_title": payload.account_holder_title,
                }
            )
            .execute()
        )
        student_row = student_res.data[0]
        student_id = student_row["id"]

        supabase.table("sch_cohort_students").insert(
            {
                "cohort_id": payload.cohort_id,
                "student_id": student_id,
                "is_student_rep": bool(payload.is_student_rep),
                "is_parent_rep": bool(payload.is_parent_rep),
            }
        ).execute()

        if parent_uid:
            supabase.table("sch_guardians").upsert(
                {
                    "school_id": payload.school_id,
                    "student_id": student_id,
                    "user_id": parent_uid,
                    "relationship": "Parent",
                },
                on_conflict="student_id,user_id",
            ).execute()

        # Grant additional 'class_rep' role if requested
        if payload.is_student_rep and student_uid:
            supabase.table("sch_role_assignments").insert(
                {
                    "school_id": payload.school_id,
                    "user_id": student_uid,
                    "role": "class_rep",
                    "cohort_id": payload.cohort_id,
                }
            ).execute()
        if payload.is_parent_rep and parent_uid:
            supabase.table("sch_role_assignments").insert(
                {
                    "school_id": payload.school_id,
                    "user_id": parent_uid,
                    "role": "class_rep",
                    "cohort_id": payload.cohort_id,
                }
            ).execute()

        return {
            "student": student_row,
            "primary_credentials": primary_acct,
            "parent_credentials": parent_acct,
        }

    @router.post("/students/library")
    async def create_library_student(payload: LibraryStudentRequest, user=Depends(get_current_user)):
        """Add a learner to the school's student library without placing them in a class."""
        supabase = get_supabase()
        if not supabase or not user:
            raise HTTPException(status_code=401, detail="Not authenticated.")
        _, _, is_staff = _caller_authority(supabase, payload.school_id, user.id)
        if not is_staff:
            raise HTTPException(status_code=403, detail="Only teachers, coaches, and admins can add students.")
        first = payload.first_name.strip()
        last = payload.last_name.strip()
        if not first or not last:
            raise HTTPException(status_code=400, detail="Student first name and surname are required.")
        row = (
            supabase.table("sch_students")
            .insert({
                "school_id": payload.school_id,
                "first_name": first,
                "middle_name": (payload.middle_name or "").strip() or None,
                "last_name": last,
                "age": payload.age,
                "sex": payload.sex,
                "gender": payload.sex,
                "grade": payload.grade,
                "parent_first_name": (payload.parent_first_name or "").strip() or None,
                "parent_last_name": (payload.parent_last_name or "").strip() or None,
                "parent_phone": (payload.parent_phone or "").strip() or None,
                "parent_email": _normalize_optional_email(payload.parent_email),
                "account_holder_title": payload.account_holder_title if payload.account_holder_title in ("student", "parent") else "student",
            })
            .execute()
        ).data
        return {"student": row[0]}

    @router.post("/students/{student_id}/add-to-class")
    async def add_library_student_to_class(
        student_id: str, payload: AddLibraryStudentToClassRequest, user=Depends(get_current_user)
    ):
        """Place a library learner in a class, creating their login the first time they are placed."""
        supabase = get_supabase()
        if not supabase or not user:
            raise HTTPException(status_code=401, detail="Not authenticated.")
        if not _caller_manages_cohort(supabase, payload.school_id, payload.cohort_id, user.id):
            raise HTTPException(status_code=403, detail="You can only add students to classes you teach.")
        if payload.account_holder_title not in ("student", "parent"):
            raise HTTPException(status_code=400, detail="Title must be recorded as 'student' or 'parent'.")

        found = (
            supabase.table("sch_students").select("*").eq("id", student_id).eq("school_id", payload.school_id).limit(1).execute()
        ).data or []
        if not found:
            raise HTTPException(status_code=404, detail="Student not found in this school's library.")
        student = found[0]

        already = (
            supabase.table("sch_cohort_students").select("student_id")
            .eq("cohort_id", payload.cohort_id).eq("student_id", student_id).limit(1).execute()
        ).data or []
        if already:
            raise HTTPException(status_code=409, detail="This student is already in that class.")

        s_first = student["first_name"]
        s_mid = student.get("middle_name")
        s_last = student["last_name"]
        p_first = student.get("parent_first_name")
        p_last = student.get("parent_last_name")
        p_phone = student.get("parent_phone")
        p_email = student.get("parent_email")

        primary_acct: Optional[dict[str, Any]] = None
        parent_acct: Optional[dict[str, Any]] = None
        student_uid = student.get("user_id")
        parent_uid = student.get("parent_user_id")

        # First placement: create the logins. Later placements reuse them.
        if not student_uid and not parent_uid:
            s_full = " ".join(p for p in [s_first, s_mid, s_last] if p)
            title = payload.account_holder_title
            s_uname = _make_unique_username(supabase, f"{s_first}.{s_last}")
            primary_pw = _generate_temp_password()
            primary_acct = _provision_managed_user(
                supabase,
                creator_id=user.id,
                school_id=payload.school_id,
                full_name=(f"{p_first or ''} {p_last or ''}".strip() or s_full) if title == "parent" else s_full,
                first_name=(p_first or s_first) if title == "parent" else s_first,
                middle_name=None if title == "parent" else s_mid,
                last_name=(p_last or s_last) if title == "parent" else s_last,
                username=s_uname,
                password=primary_pw,
                contact_email=p_email if (title == "parent" and not payload.create_separate_parent_account) else None,
                phone=p_phone if title == "parent" else None,
                avatar_url=None,
                role="parent" if title == "parent" else "student",
                member_title=title,
                must_reset_password=True,
                cohort_id=payload.cohort_id,
                grade=student.get("grade"),
            )
            if title == "student":
                student_uid = primary_acct["user_id"]
            else:
                parent_uid = primary_acct["user_id"]
            if payload.create_separate_parent_account and title == "student" and (p_first or p_last):
                p_full = " ".join(p for p in [p_first, p_last] if p) or f"Parent of {s_first}"
                parent_acct = _provision_managed_user(
                    supabase,
                    creator_id=user.id,
                    school_id=payload.school_id,
                    full_name=p_full,
                    first_name=p_first or "Parent",
                    middle_name=None,
                    last_name=p_last or s_last,
                    username=_make_unique_username(supabase, f"{p_first or 'parent'}.{p_last or s_last}"),
                    password=_generate_temp_password(),
                    contact_email=p_email,
                    phone=p_phone,
                    avatar_url=None,
                    role="parent",
                    member_title="parent",
                    must_reset_password=True,
                    cohort_id=payload.cohort_id,
                    grade=student.get("grade"),
                )
                parent_uid = parent_acct["user_id"]

            update = {"user_id": student_uid, "parent_user_id": parent_uid, "account_holder_title": title}
            student = (
                supabase.table("sch_students").update(update).eq("id", student_id).execute()
            ).data[0]

        supabase.table("sch_cohort_students").insert({
            "cohort_id": payload.cohort_id,
            "student_id": student_id,
            "is_student_rep": bool(payload.is_student_rep),
            "is_parent_rep": bool(payload.is_parent_rep),
        }).execute()

        if parent_uid:
            supabase.table("sch_guardians").upsert(
                {"school_id": payload.school_id, "student_id": student_id, "user_id": parent_uid, "relationship": "Parent"},
                on_conflict="student_id,user_id",
            ).execute()
        if payload.is_student_rep and student_uid:
            supabase.table("sch_role_assignments").insert({
                "school_id": payload.school_id, "user_id": student_uid, "role": "class_rep", "cohort_id": payload.cohort_id,
            }).execute()
        if payload.is_parent_rep and parent_uid:
            supabase.table("sch_role_assignments").insert({
                "school_id": payload.school_id, "user_id": parent_uid, "role": "class_rep", "cohort_id": payload.cohort_id,
            }).execute()

        return {
            "student": student,
            "primary_credentials": primary_acct,
            "parent_credentials": parent_acct,
        }

    @router.post("/students/{student_id}/class-rep")
    async def toggle_class_rep(
        student_id: str,
        payload: ToggleClassRepRequest,
        user=Depends(get_current_user),
    ):
        """Assign or remove the Class Representative role for a student and/or their parent."""
        supabase = get_supabase()
        if not supabase or not user:
            raise HTTPException(status_code=401, detail="Not authenticated.")
        _, _, is_staff = _caller_authority(supabase, payload.school_id, user.id)
        if not is_staff:
            raise HTTPException(status_code=403, detail="Only teachers, coaches, and admins can assign Class Reps.")

        s_rows = (
            supabase.table("sch_students")
            .select("id, user_id, parent_user_id")
            .eq("id", student_id)
            .eq("school_id", payload.school_id)
            .limit(1)
            .execute()
        ).data
        if not s_rows:
            raise HTTPException(status_code=404, detail="Student not found.")
        s_row = s_rows[0]

        cs_patch: dict[str, Any] = {}
        if payload.is_student_rep is not None:
            cs_patch["is_student_rep"] = payload.is_student_rep
        if payload.is_parent_rep is not None:
            cs_patch["is_parent_rep"] = payload.is_parent_rep
        if cs_patch:
            supabase.table("sch_cohort_students").update(cs_patch).eq("cohort_id", payload.cohort_id).eq(
                "student_id", student_id
            ).execute()

        def _sync_rep_role(target_uid: Optional[str], enabled: Optional[bool]):
            if not target_uid or enabled is None:
                return
            supabase.table("sch_role_assignments").delete().eq("school_id", payload.school_id).eq(
                "user_id", target_uid
            ).eq("role", "class_rep").eq("cohort_id", payload.cohort_id).execute()
            if enabled:
                supabase.table("sch_role_assignments").insert(
                    {
                        "school_id": payload.school_id,
                        "user_id": target_uid,
                        "role": "class_rep",
                        "cohort_id": payload.cohort_id,
                    }
                ).execute()

        _sync_rep_role(s_row.get("user_id"), payload.is_student_rep)
        _sync_rep_role(s_row.get("parent_user_id"), payload.is_parent_rep)
        return {"ok": True}

    # ---- 7. Account Reset / Update / Delete / Email Sharing ----

    @router.post("/accounts/reset-password")
    async def reset_account_password(payload: ResetPasswordRequest, user=Depends(get_current_user)):
        """Set a new temporary password for a school member and flag must_reset_password."""
        supabase = get_supabase()
        if not supabase or not user:
            raise HTTPException(status_code=401, detail="Not authenticated.")

        _require_account_manager(
            supabase,
            payload.school_id,
            user.id,
            target_user_id=payload.user_id,
        )
        password = _validate_password(payload.password)

        try:
            supabase.auth.admin.update_user_by_id(payload.user_id, {"password": password})
            supabase.table("sch_accounts").update(
                {"must_reset_password": payload.must_reset_password, "updated_at": datetime.now(timezone.utc).isoformat()}
            ).eq("user_id", payload.user_id).execute()
        except Exception as exc:
            logger.exception("Failed to reset password for user %s", payload.user_id)
            raise HTTPException(status_code=500, detail="Could not update password. Please try again.") from exc

        member_rows = (
            supabase.table("sch_members")
            .select("full_name, username, email, phone")
            .eq("school_id", payload.school_id)
            .eq("user_id", payload.user_id)
            .limit(1)
            .execute()
        ).data or []
        acct_rows = (
            supabase.table("sch_accounts")
            .select("username")
            .eq("user_id", payload.user_id)
            .limit(1)
            .execute()
        ).data or []
        member = member_rows[0] if member_rows else {}
        username = (acct_rows[0]["username"] if acct_rows else None) or member.get("username")

        return {
            "ok": True,
            "user_id": payload.user_id,
            "full_name": member.get("full_name") or "",
            "username": username,
            "email": member.get("email"),
            "phone": member.get("phone"),
        }

    @router.patch("/accounts/{target_user_id}")
    async def update_account(target_user_id: str, payload: UpdateAccountRequest, user=Depends(get_current_user)):
        """Update a school member's details (or allow a user to update their own contact details)."""
        supabase = get_supabase()
        if not supabase or not user:
            raise HTTPException(status_code=401, detail="Not authenticated.")

        is_self = target_user_id == user.id
        if not is_self:
            _require_account_manager(
                supabase,
                payload.school_id,
                user.id,
                target_user_id=target_user_id,
            )

        member_rows = (
            supabase.table("sch_members")
            .select("*")
            .eq("school_id", payload.school_id)
            .eq("user_id", target_user_id)
            .limit(1)
            .execute()
        ).data
        if not member_rows:
            raise HTTPException(status_code=404, detail="Member not found.")
        current = member_rows[0]

        # Students & Parents editing their own profile may ONLY update contact info (email, phone)
        is_super, is_adm, is_staff = _caller_authority(supabase, payload.school_id, user.id)
        if is_self and not is_staff:
            if payload.full_name is not None or payload.username is not None:
                raise HTTPException(
                    status_code=403,
                    detail="Students and parents can only update their contact information and password.",
                )

        member_updates: dict[str, Any] = {}
        auth_meta_updates: dict[str, Any] = {}

        if payload.full_name is not None and (not is_self or is_staff):
            cleaned_name = payload.full_name.strip()
            if not cleaned_name:
                raise HTTPException(status_code=400, detail="Full name cannot be empty.")
            member_updates["full_name"] = cleaned_name
            f_n, l_n = _split_name(cleaned_name)
            member_updates["first_name"] = payload.first_name or f_n
            member_updates["last_name"] = payload.last_name or l_n
            auth_meta_updates.update(full_name=cleaned_name, first_name=member_updates["first_name"], last_name=member_updates["last_name"])

        if payload.avatar_url is not None:
            member_updates["avatar_url"] = payload.avatar_url or None
            supabase.table("profiles").update({"avatar_url": payload.avatar_url or None}).eq("id", target_user_id).execute()

        new_username = None
        if payload.username is not None and (not is_self or is_super or is_adm):
            raw_u = payload.username.strip()
            if raw_u:
                new_username = _validate_username(raw_u)
                clash = (
                    supabase.table("sch_accounts")
                    .select("user_id")
                    .eq("username", new_username)
                    .neq("user_id", target_user_id)
                    .limit(1)
                    .execute()
                ).data
                if clash:
                    raise HTTPException(status_code=409, detail="That username is already taken.")
                member_updates["username"] = new_username
                auth_meta_updates["username"] = new_username

        new_contact_email = current.get("email")
        email_changed = False
        if payload.email is not None:
            new_contact_email = _normalize_optional_email(payload.email)
            member_updates["email"] = new_contact_email
            email_changed = new_contact_email != current.get("email")

        if payload.phone is not None:
            member_updates["phone"] = payload.phone.strip() or None

        try:
            user_resp = supabase.auth.admin.get_user_by_id(target_user_id)
            auth_user = getattr(user_resp, "user", None)
            existing_meta = dict(getattr(auth_user, "user_metadata", None) or {})
            is_managed = bool(existing_meta.get("managed_account"))
            auth_patch: dict[str, Any] = {}
            if auth_meta_updates:
                existing_meta.update(auth_meta_updates)
                auth_patch["user_metadata"] = existing_meta
            if email_changed and is_managed:
                effective_username = new_username or current.get("username")
                target_auth_email = new_contact_email or (
                    f"{effective_username}@{INTERNAL_EMAIL_DOMAIN}" if effective_username else None
                )
                if target_auth_email:
                    auth_patch["email"] = target_auth_email
                    auth_patch["email_confirm"] = True
            if auth_patch:
                supabase.auth.admin.update_user_by_id(target_user_id, auth_patch)
        except Exception as exc:
            msg = str(exc)
            if "already" in msg.lower() or "duplicate" in msg.lower():
                raise HTTPException(status_code=409, detail="That email address is already used by another account.") from exc
            logger.exception("Failed updating auth user %s", target_user_id)
            raise HTTPException(status_code=500, detail="Could not update user account details.") from exc

        if new_username:
            supabase.table("sch_accounts").upsert(
                {"user_id": target_user_id, "username": new_username, "created_by": user.id},
                on_conflict="user_id",
            ).execute()
            supabase.table("sch_members").update({"username": new_username}).eq("user_id", target_user_id).execute()

        if member_updates:
            supabase.table("sch_members").update(member_updates).eq("school_id", payload.school_id).eq(
                "user_id", target_user_id
            ).execute()

        updated = (
            supabase.table("sch_members")
            .select("*")
            .eq("school_id", payload.school_id)
            .eq("user_id", target_user_id)
            .single()
            .execute()
        ).data
        return updated

    @router.delete("/accounts/{target_user_id}")
    async def remove_account(
        target_user_id: str,
        school_id: str = Query(...),
        user=Depends(get_current_user),
    ):
        """Remove a person from the school; if managed with no other schools, delete login too."""
        supabase = get_supabase()
        if not supabase or not user:
            raise HTTPException(status_code=401, detail="Not authenticated.")
        if target_user_id == user.id:
            raise HTTPException(status_code=400, detail="You cannot remove your own account.")

        _require_account_manager(supabase, school_id, user.id, target_user_id=target_user_id)

        supabase.table("sch_role_assignments").delete().eq("school_id", school_id).eq("user_id", target_user_id).execute()
        supabase.table("sch_guardians").delete().eq("school_id", school_id).eq("user_id", target_user_id).execute()
        supabase.table("sch_members").delete().eq("school_id", school_id).eq("user_id", target_user_id).execute()

        remaining = (
            supabase.table("sch_members")
            .select("id")
            .eq("user_id", target_user_id)
            .limit(1)
            .execute()
        ).data or []

        auth_deleted = False
        if not remaining:
            try:
                user_resp = supabase.auth.admin.get_user_by_id(target_user_id)
                meta = getattr(getattr(user_resp, "user", None), "user_metadata", None) or {}
                if meta.get("managed_account"):
                    supabase.auth.admin.delete_user(target_user_id)
                    auth_deleted = True
            except Exception:
                logger.exception("Could not clean up managed auth user %s", target_user_id)

        return {"ok": True, "auth_deleted": auth_deleted}

    @router.post("/accounts/send-credentials-email")
    async def send_credentials_email(payload: SendCredentialsEmailRequest, user=Depends(get_current_user)):
        """Send login credentials directly via the configured SMTP / Resend mailer."""
        supabase = get_supabase()
        if not supabase or not user:
            raise HTTPException(status_code=401, detail="Not authenticated.")
        if not send_email:
            raise HTTPException(status_code=503, detail="Email delivery is not configured.")

        _, _, is_staff = _caller_authority(supabase, payload.school_id, user.id)
        if not is_staff:
            raise HTTPException(status_code=403, detail="Only school staff can send login emails.")

        to_email = _normalize_optional_email(payload.to)
        if not to_email:
            raise HTTPException(status_code=400, detail="Enter a recipient email address.")

        school_rows = (
            supabase.table("sch_schools")
            .select("name")
            .eq("id", payload.school_id)
            .limit(1)
            .execute()
        ).data or []
        school_name = school_rows[0]["name"] if school_rows else "Your school"

        safe_school = html.escape(school_name)
        safe_name = html.escape(payload.full_name or "there")
        safe_role = html.escape(payload.role_label)
        safe_username = html.escape(payload.username)
        safe_password = html.escape(payload.password)
        safe_url = html.escape(payload.login_url)

        subject = (
            f"Your updated {school_name} login details"
            if payload.is_reset
            else f"Your {school_name} TutorMina Schools login details"
        )
        intro = (
            f"Your password for <strong>{safe_school}</strong> on TutorMina Schools has been updated."
            if payload.is_reset
            else f"<strong>{safe_school}</strong> has created a TutorMina Schools account for you ({safe_role}). Sign in with the temporary password below — you will be prompted to create your own password on first login."
        )
        body_html = f"""
        <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #1f2933; line-height: 1.55;">
          <h2 style="color: #2f6f4f; margin-bottom: 8px;">{safe_school} · TutorMina Schools</h2>
          <p>Hi {safe_name},</p>
          <p>{intro}</p>
          <div style="background: #f4f7f5; border: 1px solid #d7e3dc; border-radius: 10px; padding: 16px; margin: 18px 0;">
            <p style="margin: 0 0 8px 0;"><strong>Sign-in link:</strong> <a href="{safe_url}">{safe_url}</a></p>
            <p style="margin: 0 0 8px 0;"><strong>Username:</strong> <code>{safe_username}</code></p>
            <p style="margin: 0;"><strong>Temporary Password:</strong> <code>{safe_password}</code></p>
          </div>
          <p style="font-size: 13px; color: #52606d;">You’ll choose your own personal password right after signing in.</p>
        </div>
        """
        try:
            send_email(to_email, subject, body_html)
        except Exception as exc:
            logger.exception("Failed sending credentials email to %s", to_email)
            raise HTTPException(status_code=502, detail=f"Could not send email: {exc}") from exc

        return {"ok": True}

    # ---- 8. Teacher's Room Document & Excel Spreadsheet Ingestion / Export ----

    @router.post("/teachers-room/parse-file")
    async def parse_teachers_room_file(
        file: UploadFile = File(...),
        user=Depends(get_current_user),
    ):
        """Parse PDF, Word (.docx), Excel (.xlsx / .csv / .tsv), or text files for Teacher's Room editing."""
        if not user:
            raise HTTPException(status_code=401, detail="Not authenticated.")

        fname = (file.filename or "document").strip()
        lower_name = fname.lower()
        file_bytes = await file.read()
        if not file_bytes:
            raise HTTPException(status_code=400, detail="Uploaded file is empty.")
        if len(file_bytes) > 25 * 1024 * 1024:
            raise HTTPException(status_code=413, detail="File must be under 25 MB.")

        if lower_name.endswith(".pdf"):
            text = extract_pdf_text(file_bytes) if extract_pdf_text else ""
            if not text.strip():
                raise HTTPException(
                    status_code=422,
                    detail="Could not extract text from this PDF. If it is a scanned image PDF, try the Image OCR tool.",
                )
            return {"kind": "pdf", "filename": fname, "text": text, "sheets": None}

        if lower_name.endswith(".docx"):
            try:
                text = _extract_docx_text(file_bytes)
            except ValueError as exc:
                raise HTTPException(status_code=422, detail=str(exc)) from exc
            return {"kind": "word", "filename": fname, "text": text, "sheets": None}

        if lower_name.endswith(".xlsx"):
            try:
                sheets = _parse_xlsx_bytes(file_bytes)
            except ValueError as exc:
                raise HTTPException(status_code=422, detail=str(exc)) from exc
            preview_lines = []
            for sh in sheets:
                preview_lines.append(f"### {sh['name']}")
                for r in sh["rows"][:30]:
                    if any(r):
                        preview_lines.append(" | ".join(str(c) for c in r))
            return {"kind": "excel", "filename": fname, "text": "\n".join(preview_lines), "sheets": sheets}

        if lower_name.endswith(".csv") or lower_name.endswith(".tsv"):
            delim = "\t" if lower_name.endswith(".tsv") else ","
            sheets = _parse_csv_bytes(file_bytes, delimiter=delim)
            preview_lines = [" | ".join(r) for r in sheets[0]["rows"][:30] if any(r)]
            return {"kind": "excel", "filename": fname, "text": "\n".join(preview_lines), "sheets": sheets}

        if lower_name.endswith((".txt", ".md")):
            text = file_bytes.decode("utf-8-sig", errors="replace")
            return {"kind": "text", "filename": fname, "text": text, "sheets": None}

        raise HTTPException(
            status_code=400,
            detail="Unsupported file format. Upload PDF (.pdf), Word (.docx), Excel (.xlsx, .csv), Text (.txt, .md), or use Image OCR / Speech-to-Text.",
        )

    @router.post("/teachers-room/export-excel")
    async def export_teachers_room_excel(
        payload: ExportExcelRequest,
        user=Depends(get_current_user),
    ):
        """Build a valid .xlsx file from edited Teacher's Room spreadsheet cells & upload to school-files."""
        supabase = get_supabase()
        if not supabase or not user:
            raise HTTPException(status_code=401, detail="Not authenticated.")
        _, _, is_staff = _caller_authority(supabase, payload.school_id, user.id)
        if not is_staff:
            raise HTTPException(status_code=403, detail="Only school staff can export spreadsheets.")

        xlsx_bytes = _build_xlsx_bytes(payload.sheets, teacher_notes=payload.teacher_notes)
        safe_title = re.sub(r"[^\w.-]+", "_", (payload.title or "spreadsheet").strip()) or "spreadsheet"
        file_name = f"{safe_title}.xlsx" if not safe_title.lower().endswith(".xlsx") else safe_title
        file_path = None

        if payload.save_to_storage:
            file_path = f"{payload.school_id}/{uuid.uuid4().hex}-{file_name}"
            supabase.storage.from_(SCHOOL_BUCKET).upload(
                file_path,
                xlsx_bytes,
                {
                    "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    "upsert": "true",
                },
            )

        return {
            "file_name": file_name,
            "file_path": file_path,
            "base64": base64.b64encode(xlsx_bytes).decode("ascii"),
        }

    # ---- 9. Automated Learning Zone Landmark Reminders ----

    @router.post("/reminders/check")
    async def check_and_fire_landmark_reminders(
        school_id: str = Query(...),
        user=Depends(get_current_user),
    ):
        """Generate platform notifications for due/upcoming opt-in landmarks assigned by this teacher/coach."""
        supabase = get_supabase()
        if not supabase or not user:
            raise HTTPException(status_code=401, detail="Not authenticated.")

        today = date.today()
        landmarks = (
            supabase.table("sch_landmarks")
            .select("id, title, subject, landmark_type, due_date, reminder_days_before, reminder_last_sent_at")
            .eq("school_id", school_id)
            .eq("teacher_id", user.id)
            .eq("reminder_opt_in", True)
            .is_("reminder_last_sent_at", "null")
            .execute()
        ).data or []

        fired = 0
        now_iso = datetime.now(timezone.utc).isoformat()
        for lm in landmarks:
            due_raw = lm.get("due_date")
            if not due_raw:
                continue
            try:
                due_dt = date.fromisoformat(str(due_raw)[:10])
            except ValueError:
                continue
            lead_days = int(lm.get("reminder_days_before") or 1)
            if today >= (due_dt - timedelta(days=lead_days)):
                days_diff = (due_dt - today).days
                when_str = (
                    "today"
                    if days_diff == 0
                    else (f"in {days_diff} day(s)" if days_diff > 0 else f"{abs(days_diff)} day(s) overdue")
                )
                supabase.table("notifications").insert(
                    {
                        "user_id": user.id,
                        "type": "school_landmark_reminder",
                        "title": f"Reminder: {lm['title']} ({lm['subject']})",
                        "body": f"{lm['landmark_type'].capitalize()} due {when_str} ({due_dt.isoformat()}).",
                        "link": "/app/learning-zone",
                        "related_id": lm["id"],
                    }
                ).execute()
                supabase.table("sch_landmarks").update({"reminder_last_sent_at": now_iso}).eq("id", lm["id"]).execute()
                fired += 1

        return {"fired": fired}

    # ---- 10. Live Classes (kept for school assemblies / optional video) ----

    @router.post("/live-classes/join")
    async def join_live_class(payload: LiveClassJoinRequest, user=Depends(get_current_user)):
        supabase = get_supabase()
        if not supabase:
            raise HTTPException(status_code=503, detail="Database not configured.")
        if not user:
            raise HTTPException(status_code=401, detail="Not authenticated.")

        res = (
            supabase.table("sch_live_classes")
            .select("id, school_id, host_id, title, status, daily_room_name, daily_room_url")
            .eq("id", payload.live_class_id)
            .single()
            .execute()
        )
        live_class = res.data
        if not live_class:
            raise HTTPException(status_code=404, detail="Live class not found.")
        if live_class.get("status") == "ended":
            raise HTTPException(status_code=409, detail="This class has already ended.")

        allowed = supabase.rpc(
            "sch_user_can_join_live_class", {"p_class": live_class["id"], "p_user": user.id}
        ).execute().data
        if not allowed:
            raise HTTPException(status_code=403, detail="You don't have access to this class.")

        is_host = user.id == live_class["host_id"]
        updates = {}
        if not live_class.get("daily_room_name"):
            room = await create_daily_room()
            updates.update(daily_room_name=room["name"], daily_room_url=room["url"])
            live_class.update(updates)
        if is_host and live_class.get("status") == "scheduled":
            updates["status"] = "live"
        if updates:
            supabase.table("sch_live_classes").update(updates).eq("id", live_class["id"]).execute()

        member = (
            supabase.table("sch_members")
            .select("full_name")
            .eq("school_id", live_class["school_id"])
            .eq("user_id", user.id)
            .limit(1)
            .execute()
        ).data
        user_name = (member[0]["full_name"] if member else "") or "Participant"

        token = await create_meeting_token(live_class["daily_room_name"], user_name, is_owner=is_host)
        return {"room_url": live_class["daily_room_url"], "token": token, "is_host": is_host}

    app.include_router(router)
