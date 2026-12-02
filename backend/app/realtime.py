"""Realtime delivery: Postgres LISTEN -> this process's open WebSockets.

Every API process runs one hub. Writers publish with NOTIFY inside their transaction
(see NotificationService), so all processes hear every committed event and each one
forwards it to the sockets it holds for that user. No broker to run, and nothing is
pushed for a change that rolled back.
"""

import asyncio
import contextlib
import json
import logging
import uuid
from collections import defaultdict
from typing import Any

import asyncpg
from sqlalchemy.engine import make_url
from starlette.websockets import WebSocket, WebSocketState

from app.core.config import settings
from app.services.notification_service import CHANNEL

logger = logging.getLogger(__name__)

SEND_TIMEOUT = 5.0  # a client this slow is dropped; it resyncs when it reconnects
HEALTHCHECK_INTERVAL = 30.0
MAX_BACKOFF = 30.0
LISTENER_APP_NAME = "taskflow-realtime"


def _asyncpg_dsn() -> str:
    return make_url(settings.database_url).set(drivername="postgresql").render_as_string(hide_password=False)


class NotificationHub:
    def __init__(self) -> None:
        self._sockets: dict[uuid.UUID, set[WebSocket]] = defaultdict(set)
        self._listener: asyncio.Task[None] | None = None
        self._sends: set[asyncio.Task[None]] = set()
        self._connected_once = False

    # ── lifecycle ──────────────────────────────────────────────────────────────

    def start(self) -> None:
        if self._listener is None:
            self._listener = asyncio.create_task(self._listen_forever(), name="notification-listener")

    async def stop(self) -> None:
        if self._listener is not None:
            self._listener.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._listener
            self._listener = None
        for sockets in list(self._sockets.values()):
            for ws in list(sockets):
                with contextlib.suppress(Exception):
                    await ws.close(code=1012, reason="Server restarting")  # 1012 = service restart
        self._sockets.clear()

    # ── sockets ────────────────────────────────────────────────────────────────

    def register(self, user_id: uuid.UUID, ws: WebSocket) -> None:
        self._sockets[user_id].add(ws)

    def unregister(self, user_id: uuid.UUID, ws: WebSocket) -> None:
        sockets = self._sockets.get(user_id)
        if sockets is not None:
            sockets.discard(ws)
            if not sockets:
                del self._sockets[user_id]

    @property
    def connection_count(self) -> int:
        return sum(len(s) for s in self._sockets.values())

    # ── Postgres listener ──────────────────────────────────────────────────────

    async def _listen_forever(self) -> None:
        backoff = 1.0
        while True:
            conn: asyncpg.Connection | None = None
            try:
                # Named so operators can spot it in pg_stat_activity.
                conn = await asyncpg.connect(_asyncpg_dsn(), server_settings={"application_name": LISTENER_APP_NAME})
                lost = asyncio.Event()
                conn.add_termination_listener(lambda _: lost.set())
                await conn.add_listener(CHANNEL, self._on_notify)
                logger.info("Listening for realtime events on %r", CHANNEL)
                if self._connected_once:
                    # Events published while we were disconnected were missed: have clients refetch.
                    self._broadcast({"type": "resync"})
                self._connected_once = True
                backoff = 1.0
                while not lost.is_set():
                    try:
                        await asyncio.wait_for(lost.wait(), HEALTHCHECK_INTERVAL)
                    except TimeoutError:
                        await asyncio.wait_for(conn.fetchval("SELECT 1"), 10)  # half-open connections hang here
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("Realtime listener failed; reconnecting in %.0fs", backoff)
            finally:
                if conn is not None and not conn.is_closed():
                    with contextlib.suppress(Exception):
                        await conn.close(timeout=5)
            await asyncio.sleep(backoff)
            backoff = min(backoff * 2, MAX_BACKOFF)

    def _on_notify(self, _conn: Any, _pid: int, _channel: str, payload: str) -> None:
        try:
            message = json.loads(payload)
            user_id = uuid.UUID(message["user_id"])
            event = message["event"]
        except (ValueError, KeyError, TypeError):
            logger.warning("Ignoring malformed realtime payload")
            return
        for ws in list(self._sockets.get(user_id, ())):
            self._spawn_send(user_id, ws, event)

    def _broadcast(self, event: dict[str, Any]) -> None:
        for user_id, sockets in list(self._sockets.items()):
            for ws in list(sockets):
                self._spawn_send(user_id, ws, event)

    def _spawn_send(self, user_id: uuid.UUID, ws: WebSocket, event: dict[str, Any]) -> None:
        task = asyncio.create_task(self._send(user_id, ws, event))
        self._sends.add(task)  # keep a reference until done
        task.add_done_callback(self._sends.discard)

    async def _send(self, user_id: uuid.UUID, ws: WebSocket, event: dict[str, Any]) -> None:
        if ws.application_state != WebSocketState.CONNECTED:
            return
        try:
            await asyncio.wait_for(ws.send_json(event), SEND_TIMEOUT)
        except Exception:
            self.unregister(user_id, ws)
            with contextlib.suppress(Exception):
                await ws.close(code=1011, reason="Send failed")


hub = NotificationHub()
