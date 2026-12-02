"""WebSocket endpoint for realtime notifications.

Protocol (JSON text frames):

    client -> {"type": "auth", "token": "<access token>"}      first message, within 10s
    server -> {"type": "ready"}
    server -> {"type": "notification", "notification": {...NotificationRead}}
    server -> {"type": "read_state", "org_id", "ids" | null, "read", "unread_count"}
    server -> {"type": "resync"}                               refetch; events may have been missed
    server -> {"type": "ping"}                                  keep-alive; reply {"type": "pong"}
    client -> {"type": "auth", "token": "<newer token>"}       optional: extend the session

The token goes in a message rather than the URL so it never lands in access logs. The
socket is closed with code 4401 when the token is invalid or expires; the client should
refresh its access token and reconnect.
"""

import asyncio
import contextlib
import logging
import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.core.exceptions import AuthenticationError
from app.core.security import decode_access_token_claims
from app.database import SessionLocal
from app.models import User
from app.realtime import hub

logger = logging.getLogger(__name__)

router = APIRouter(tags=["realtime"])

AUTH_TIMEOUT = 10.0
PING_INTERVAL = 25.0  # under typical 30–60s proxy idle timeouts
CLOSE_UNAUTHORIZED = 4401


async def _authenticate(token: object, expected_user: uuid.UUID | None = None) -> tuple[uuid.UUID, datetime]:
    if not isinstance(token, str):
        raise AuthenticationError("Missing token")
    user_id, expires_at = decode_access_token_claims(token)
    if expected_user is not None and user_id != expected_user:
        raise AuthenticationError("Token belongs to a different user")
    # Short-lived session: don't hold a DB connection for the life of the socket.
    async with SessionLocal() as db:
        user = await db.get(User, user_id)
    if user is None or not user.is_active:
        raise AuthenticationError("User not found or inactive")
    return user_id, expires_at


@router.websocket("/ws/notifications")
async def notifications_socket(ws: WebSocket) -> None:
    await ws.accept()
    try:
        first = await asyncio.wait_for(ws.receive_json(), AUTH_TIMEOUT)
        if not isinstance(first, dict) or first.get("type") != "auth":
            raise AuthenticationError("Expected an auth message")
        user_id, expires_at = await _authenticate(first.get("token"))
    except (AuthenticationError, TimeoutError, ValueError) as exc:
        with contextlib.suppress(Exception):
            await ws.close(code=CLOSE_UNAUTHORIZED, reason=str(exc)[:120] or "Unauthorized")
        return
    except WebSocketDisconnect:
        return

    hub.register(user_id, ws)
    try:
        await ws.send_json({"type": "ready"})
        while True:
            remaining = (expires_at - datetime.now(UTC)).total_seconds()
            if remaining <= 0:
                await ws.close(code=CLOSE_UNAUTHORIZED, reason="Access token expired")
                return
            try:
                message = await asyncio.wait_for(ws.receive_json(), min(remaining, PING_INTERVAL))
            except TimeoutError:
                if (expires_at - datetime.now(UTC)).total_seconds() > 0:
                    await ws.send_json({"type": "ping"})
                continue
            except ValueError:  # not JSON
                continue
            if not isinstance(message, dict):
                continue
            if message.get("type") == "auth":
                try:
                    _, expires_at = await _authenticate(message.get("token"), expected_user=user_id)
                except AuthenticationError as exc:
                    await ws.close(code=CLOSE_UNAUTHORIZED, reason=str(exc)[:120])
                    return
            elif message.get("type") == "ping":
                await ws.send_json({"type": "pong"})
    except WebSocketDisconnect:
        pass
    except Exception:
        logger.exception("Notification socket failed for user %s", user_id)
    finally:
        hub.unregister(user_id, ws)
