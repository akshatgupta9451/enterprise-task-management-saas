import { api, refreshAccessToken } from "./client";
import type { RealtimeEvent } from "./types";

export type ConnectionStatus = "connecting" | "live" | "offline";

/** Server closes with this when the access token is invalid or has expired. */
const CLOSE_UNAUTHORIZED = 4401;
const MAX_BACKOFF_MS = 30_000;

function socketUrl(): string {
  // Same host as the REST API: absolute VITE_API_URL in production, the Vite proxy in dev.
  const base = new URL(api.defaults.baseURL ?? "/api/v1", window.location.href);
  base.protocol = base.protocol === "https:" ? "wss:" : "ws:";
  return `${base.toString().replace(/\/$/, "")}/ws/notifications`;
}

interface Options {
  getToken: () => string | null;
  onEvent: (event: RealtimeEvent) => void;
  onStatus: (status: ConnectionStatus) => void;
  /** The refresh token is gone too: the user must sign in again. */
  onAuthLost: () => void;
}

/**
 * One notifications WebSocket with automatic recovery: exponential backoff with jitter,
 * an immediate retry when the browser comes back online, and a token refresh when the
 * server rejects or expires the access token.
 */
export class NotificationSocket {
  private ws: WebSocket | null = null;
  private attempts = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = true;

  constructor(private readonly opts: Options) {}

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    window.addEventListener("online", this.onOnline);
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    window.removeEventListener("online", this.onOnline);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const ws = this.ws;
    this.ws = null;
    ws?.close(1000, "Client closed");
  }

  /** Extend the server-side session after the access token was refreshed. */
  reauthenticate(token: string): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ type: "auth", token }));
  }

  private onOnline = () => {
    if (this.stopped || this.ws) return;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.attempts = 0;
    this.connect();
  };

  private connect(): void {
    const token = this.opts.getToken();
    if (!token) return this.scheduleRetry();
    this.opts.onStatus("connecting");

    const ws = new WebSocket(socketUrl());
    this.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ type: "auth", token }));
    ws.onmessage = (msg) => {
      let event: RealtimeEvent;
      try {
        event = JSON.parse(msg.data as string) as RealtimeEvent;
      } catch {
        return;
      }
      if (event.type === "ping") {
        ws.send(JSON.stringify({ type: "pong" }));
        return;
      }
      if (event.type === "ready") {
        this.attempts = 0;
        this.opts.onStatus("live");
      }
      this.opts.onEvent(event);
    };
    ws.onclose = (e) => {
      if (this.ws !== ws) return; // replaced or stopped
      this.ws = null;
      if (this.stopped) return;
      this.opts.onStatus("offline");
      if (e.code === CLOSE_UNAUTHORIZED) {
        refreshAccessToken().then(
          () => this.scheduleRetry(0),
          () => {
            this.stop();
            this.opts.onAuthLost();
          },
        );
      } else {
        this.scheduleRetry();
      }
    };
  }

  private scheduleRetry(delay?: number): void {
    if (this.stopped) return;
    const backoff = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** this.attempts);
    const wait = delay ?? backoff / 2 + Math.random() * (backoff / 2); // jitter avoids reconnect stampedes
    this.attempts += 1;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.connect();
    }, wait);
  }
}
