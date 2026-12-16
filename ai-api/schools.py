"""TutorMina Schools — API routes.

Kept separate from main.py so the schools offshoot can evolve without touching the marketplace
endpoints. It reuses main.py's Supabase client, auth dependency, Daily.co helpers, and mailer,
which are passed in by register() to avoid a circular import.
"""

import html
import logging
import re
from typing import Optional

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

logger = logging.getLogger("tutormina-schools")

INTERNAL_EMAIL_DOMAIN = "accounts.tutormina.africa"
USERNAME_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{2,31}$")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
VALID_ROLES = {"super_admin", "admin", "teacher", "coach", "parent"}


class LiveClassJoinRequest(BaseModel):
    live_class_id: str


class SchoolLoginRequest(BaseModel):
    identifier: str
    password: str


class CreateAccountRequest(BaseModel):
    school_id: str
    full_name: str
    username: str
    password: str
    email: Optional[str] = None
    phone: Optional[str] = None
    role: str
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


class UpdateAccountRequest(BaseModel):
    school_id: str
    full_name: Optional[str] = None
    username: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None


class SendCredentialsEmailRequest(BaseModel):
    school_id: str
    to: str
    full_name: str
    role_label: str
    username: str
    password: str
    login_url: str
    is_reset: bool = False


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


def _validate_password(password: str) -> str:
    if not password or len(password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters long.")
    return password


def _normalize_optional_email(raw: Optional[str]) -> Optional[str]:
    if not raw or not raw.strip():
        return None
    email = raw.strip().lower()
    if not EMAIL_RE.match(email):
        raise HTTPException(status_code=400, detail="Please enter a valid email address (or leave it blank).")
    return email


def _caller_authority(supabase, school_id: str, user_id: str) -> tuple[bool, bool]:
    rows = (
        supabase.table("sch_role_assignments")
        .select("role, cohort_id, grade, sport")
        .eq("school_id", school_id)
        .eq("user_id", user_id)
        .execute()
    ).data or []
    is_super_admin = any(r.get("role") == "super_admin" for r in rows)
    is_unscoped_admin = any(
        r.get("role") == "admin"
        and not r.get("cohort_id")
        and not r.get("grade")
        and not r.get("sport")
        for r in rows
    )
    return is_super_admin, is_unscoped_admin


def _require_account_manager(
    supabase,
    school_id: str,
    caller_id: str,
    *,
    target_role: Optional[str] = None,
    target_user_id: Optional[str] = None,
) -> tuple[bool, bool]:
    is_super_admin, is_unscoped_admin = _caller_authority(supabase, school_id, caller_id)
    if not (is_super_admin or is_unscoped_admin):
        raise HTTPException(status_code=403, detail="Only school administrators can manage user accounts.")
    if target_role in ("admin", "super_admin") and not is_super_admin:
        raise HTTPException(status_code=403, detail="Only a Super Admin can assign Admin or Super Admin roles.")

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
                    detail="Only a Super Admin can manage Admin or Super Admin accounts.",
                )

    return is_super_admin, is_unscoped_admin


def _split_name(full_name: str) -> tuple[str, str]:
    parts = full_name.strip().split()
    if not parts:
        return "", ""
    return parts[0], " ".join(parts[1:])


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
):
    router = APIRouter(prefix="/schools", tags=["schools"])

    @router.post("/auth/login")
    async def login_with_identifier(payload: SchoolLoginRequest):
        """Authenticate a Schools user using either a username or an email address."""
        supabase = get_supabase()
        if not supabase or not supabase_url or not supabase_service_key:
            raise HTTPException(status_code=503, detail="Authentication service is not configured.")

        raw_id = (payload.identifier or "").strip()
        if not raw_id or not payload.password:
            raise HTTPException(status_code=400, detail="Enter your username (or email) and password.")

        invalid_msg = "That username/email and password don't match. Please try again."

        if "@" in raw_id:
            auth_email = raw_id.lower()
        else:
            username = _normalize_username(raw_id)
            acct = (
                supabase.table("sch_accounts")
                .select("user_id")
                .eq("username", username)
                .limit(1)
                .execute()
            ).data
            if not acct:
                raise HTTPException(status_code=401, detail=invalid_msg)
            user_id = acct[0]["user_id"]
            try:
                user_resp = supabase.auth.admin.get_user_by_id(user_id)
                auth_email = getattr(getattr(user_resp, "user", None), "email", None)
            except Exception:
                logger.exception("Failed to resolve auth email for username %s", username)
                auth_email = None
            if not auth_email:
                raise HTTPException(status_code=401, detail=invalid_msg)

        token_url = f"{supabase_url.rstrip('/')}/auth/v1/token?grant_type=password"
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.post(
                    token_url,
                    headers={
                        "apikey": supabase_service_key,
                        "Content-Type": "application/json",
                    },
                    json={"email": auth_email, "password": payload.password},
                )
        except Exception as exc:
            logger.exception("Supabase password sign-in request failed")
            raise HTTPException(status_code=502, detail="Could not reach the sign-in service.") from exc

        if resp.status_code != 200:
            raise HTTPException(status_code=401, detail=invalid_msg)

        data = resp.json()
        if not data.get("access_token") or not data.get("refresh_token"):
            raise HTTPException(status_code=401, detail=invalid_msg)

        return {
            "access_token": data["access_token"],
            "refresh_token": data["refresh_token"],
        }

    @router.post("/accounts")
    async def create_account(payload: CreateAccountRequest, user=Depends(get_current_user)):
        """Create a ready-to-use school account with username & password and assign their role."""
        supabase = get_supabase()
        if not supabase:
            raise HTTPException(status_code=503, detail="Database not configured.")
        if not user:
            raise HTTPException(status_code=401, detail="Not authenticated.")

        if payload.role not in VALID_ROLES:
            raise HTTPException(status_code=400, detail="Invalid role selected.")

        _require_account_manager(supabase, payload.school_id, user.id, target_role=payload.role)

        full_name = (payload.full_name or "").strip()
        if not full_name:
            raise HTTPException(status_code=400, detail="Enter the person's full name.")

        username = _validate_username(payload.username)
        password = _validate_password(payload.password)
        contact_email = _normalize_optional_email(payload.email)
        phone = (payload.phone or "").strip() or None

        if payload.role == "teacher" and not payload.cohort_id and not payload.grade:
            raise HTTPException(status_code=400, detail="Choose a class or a grade for this teacher.")
        if payload.role == "coach" and not payload.cohort_id and not payload.sport:
            raise HTTPException(status_code=400, detail="Choose a team or a sport for this coach.")
        if payload.role == "parent" and not payload.student_id:
            raise HTTPException(status_code=400, detail="Choose the parent's child.")

        existing_uname = (
            supabase.table("sch_accounts")
            .select("user_id")
            .eq("username", username)
            .limit(1)
            .execute()
        ).data
        if existing_uname:
            in_school = (
                supabase.table("sch_members")
                .select("id")
                .eq("school_id", payload.school_id)
                .eq("user_id", existing_uname[0]["user_id"])
                .limit(1)
                .execute()
            ).data
            if in_school:
                raise HTTPException(
                    status_code=409,
                    detail="That username already exists in this school. Open their profile to add another role or reset their password.",
                )
            raise HTTPException(
                status_code=409,
                detail="That username is already taken. Please choose a different username.",
            )

        auth_email = contact_email or f"{username}@{INTERNAL_EMAIL_DOMAIN}"
        first_name, last_name = _split_name(full_name)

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
                    detail="An account with that email address already exists. Leave the email blank for a username-only login, or use a different email.",
                ) from exc
            logger.exception("Failed to create auth user for %s", username)
            raise HTTPException(status_code=500, detail=f"Could not create user account: {msg}") from exc

        try:
            supabase.table("sch_accounts").insert(
                {
                    "user_id": new_user_id,
                    "username": username,
                    "created_by": user.id,
                }
            ).execute()

            member_res = (
                supabase.table("sch_members")
                .insert(
                    {
                        "school_id": payload.school_id,
                        "user_id": new_user_id,
                        "full_name": full_name,
                        "username": username,
                        "email": contact_email,
                        "phone": phone,
                    }
                )
                .execute()
            )
            member_id = member_res.data[0]["id"] if member_res.data else None

            supabase.table("sch_role_assignments").insert(
                {
                    "school_id": payload.school_id,
                    "user_id": new_user_id,
                    "role": payload.role,
                    "cohort_id": payload.cohort_id or None,
                    "grade": payload.grade or None,
                    "sport": payload.sport or None,
                    "subject": (payload.subject or "").strip() or None,
                }
            ).execute()

            if payload.role == "parent" and payload.student_id:
                supabase.table("sch_guardians").upsert(
                    {
                        "school_id": payload.school_id,
                        "student_id": payload.student_id,
                        "user_id": new_user_id,
                        "relationship": (payload.relationship or "").strip() or "Parent",
                    },
                    on_conflict="student_id,user_id",
                ).execute()
        except Exception as exc:
            logger.exception("Rolling back auth user %s after DB insert failure", new_user_id)
            try:
                supabase.auth.admin.delete_user(new_user_id)
            except Exception:
                logger.exception("Failed to clean up auth user %s during rollback", new_user_id)
            raise HTTPException(status_code=500, detail="Could not finish setting up this account. Please try again.") from exc

        return {
            "user_id": new_user_id,
            "member_id": member_id,
            "full_name": full_name,
            "username": username,
            "email": contact_email,
            "phone": phone,
            "role": payload.role,
        }

    @router.post("/accounts/reset-password")
    async def reset_account_password(payload: ResetPasswordRequest, user=Depends(get_current_user)):
        """Set a new password for a member of the school so the admin can share it with them."""
        supabase = get_supabase()
        if not supabase:
            raise HTTPException(status_code=503, detail="Database not configured.")
        if not user:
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
        """Update a school member's name, username, contact email, or phone."""
        supabase = get_supabase()
        if not supabase:
            raise HTTPException(status_code=503, detail="Database not configured.")
        if not user:
            raise HTTPException(status_code=401, detail="Not authenticated.")

        _require_account_manager(
            supabase,
            payload.school_id,
            user.id,
            target_user_id=target_user_id,
        )

        member_rows = (
            supabase.table("sch_members")
            .select("id, full_name, username, email, phone")
            .eq("school_id", payload.school_id)
            .eq("user_id", target_user_id)
            .limit(1)
            .execute()
        ).data
        if not member_rows:
            raise HTTPException(status_code=404, detail="Member not found.")
        current = member_rows[0]

        member_updates = {}
        auth_meta_updates = {}

        if payload.full_name is not None:
            cleaned_name = payload.full_name.strip()
            if not cleaned_name:
                raise HTTPException(status_code=400, detail="Full name cannot be empty.")
            member_updates["full_name"] = cleaned_name
            first_name, last_name = _split_name(cleaned_name)
            auth_meta_updates.update(full_name=cleaned_name, first_name=first_name, last_name=last_name)

        new_username = None
        if payload.username is not None:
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

        # Sync auth user record if needed
        try:
            user_resp = supabase.auth.admin.get_user_by_id(target_user_id)
            auth_user = getattr(user_resp, "user", None)
            existing_meta = dict(getattr(auth_user, "user_metadata", None) or {})
            is_managed = bool(existing_meta.get("managed_account"))
            auth_patch = {}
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
            # Keep username consistent across any other schools this user belongs to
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
        """Remove a person from the school; if it's a managed account with no other schools, delete the login too."""
        supabase = get_supabase()
        if not supabase:
            raise HTTPException(status_code=503, detail="Database not configured.")
        if not user:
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
        if not supabase:
            raise HTTPException(status_code=503, detail="Database not configured.")
        if not user:
            raise HTTPException(status_code=401, detail="Not authenticated.")
        if not send_email:
            raise HTTPException(status_code=503, detail="Email delivery is not configured.")

        _require_account_manager(supabase, payload.school_id, user.id)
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
        school_name = (school_rows[0]["name"] if school_rows else "Your school")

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
            f"Your password for <strong>{safe_school}</strong> on TutorMina Schools has been updated by your school administrator."
            if payload.is_reset
            else f"<strong>{safe_school}</strong> has created a TutorMina Schools account for you ({safe_role}). You can sign in right away — no registration needed."
        )
        body_html = f"""
        <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #1f2933; line-height: 1.55;">
          <h2 style="color: #2f6f4f; margin-bottom: 8px;">{safe_school} · TutorMina Schools</h2>
          <p>Hi {safe_name},</p>
          <p>{intro}</p>
          <div style="background: #f4f7f5; border: 1px solid #d7e3dc; border-radius: 10px; padding: 16px; margin: 18px 0;">
            <p style="margin: 0 0 8px 0;"><strong>Sign-in link:</strong> <a href="{safe_url}">{safe_url}</a></p>
            <p style="margin: 0 0 8px 0;"><strong>Username:</strong> <code>{safe_username}</code></p>
            <p style="margin: 0;"><strong>Password:</strong> <code>{safe_password}</code></p>
          </div>
          <p style="font-size: 13px; color: #52606d;">Keep these details safe. If you ever forget your password, ask your school administrator to reset it for you.</p>
        </div>
        """
        try:
            send_email(to_email, subject, body_html)
        except Exception as exc:
            logger.exception("Failed sending credentials email to %s", to_email)
            raise HTTPException(status_code=502, detail=f"Could not send email: {exc}") from exc

        return {"ok": True}

    @router.post("/live-classes/join")
    async def join_live_class(payload: LiveClassJoinRequest, user=Depends(get_current_user)):
        """Give a teacher, coach or parent a short-lived token for a school live class.

        The room is created the first time anyone opens the class and stored on the row, so later
        joiners reuse it. Access is checked in SQL (sch_user_can_join_live_class) so the rule lives
        next to the table's RLS policies rather than being duplicated here.
        """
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
