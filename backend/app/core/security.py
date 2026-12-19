from dataclasses import dataclass
from typing import Iterable
import firebase_admin
from firebase_admin import auth as firebase_auth, credentials
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.db import get_db
from app.models.models import OrgMember, User

bearer_scheme = HTTPBearer(auto_error=False)


def _ensure_firebase_app() -> None:
    if firebase_admin._apps:
        return
    if settings.FIREBASE_CREDENTIALS_PATH:
        cred = credentials.Certificate(settings.FIREBASE_CREDENTIALS_PATH)
        firebase_admin.initialize_app(cred, {"projectId": settings.FIREBASE_PROJECT_ID or None})
    elif settings.FIREBASE_PROJECT_ID:
        firebase_admin.initialize_app(options={"projectId": settings.FIREBASE_PROJECT_ID})
    else:
        firebase_admin.initialize_app()


@dataclass
class AuthenticatedPrincipal:
    uid: str
    email: str
    email_verified: bool
    name: str
    is_platform_admin: bool


async def get_current_principal(
    creds: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> AuthenticatedPrincipal:
    if creds is None or not creds.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Firebase Bearer ID token.",
        )

    _ensure_firebase_app()
    try:
        decoded = firebase_auth.verify_id_token(creds.credentials)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired Firebase ID token.",
        ) from exc

    uid = decoded.get("uid") or decoded.get("sub")
    if not uid:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token missing user UID.",
        )

    email = (decoded.get("email") or "").lower()
    email_verified = bool(decoded.get("email_verified", False))
    name = decoded.get("name") or (email.split("@")[0] if email else "GetMyDoctor User")
    is_admin = bool(
        email
        and email == settings.PLATFORM_ADMIN_EMAIL.lower()
        and email_verified
    )

    return AuthenticatedPrincipal(
        uid=uid,
        email=email,
        email_verified=email_verified,
        name=name,
        is_platform_admin=is_admin,
    )


async def get_or_sync_user(
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
) -> User:
    result = await db.execute(select(User).where(User.uid == principal.uid))
    user = result.scalar_one_or_none()
    if user is None:
        user = User(
            uid=principal.uid,
            email=principal.email,
            full_name=principal.name[:120],
            is_platform_admin=principal.is_platform_admin,
        )
        db.add(user)
        await db.commit()
        await db.refresh(user)
    elif principal.is_platform_admin and not user.is_platform_admin:
        user.is_platform_admin = True
        await db.commit()
        await db.refresh(user)
    return user


async def require_org_role(
    db: AsyncSession,
    org_id: str,
    user: User,
    allowed_roles: Iterable[str],
) -> OrgMember:
    result = await db.execute(
        select(OrgMember).where(
            OrgMember.org_id == org_id,
            OrgMember.user_id == user.uid,
            OrgMember.is_active.is_(True),
        )
    )
    membership = result.scalar_one_or_none()
    if membership is None or membership.role not in set(allowed_roles):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Insufficient organization permissions for this operation.",
        )
    return membership


async def require_platform_admin(
    user: User = Depends(get_or_sync_user),
) -> User:
    if not user.is_platform_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Platform administrator access required.",
        )
    return user
