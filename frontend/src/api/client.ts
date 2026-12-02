import axios, { type AxiosError, type InternalAxiosRequestConfig } from "axios";

import type { TokenResponse } from "./types";

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL ?? "/api/v1",
  withCredentials: true, // sends the httpOnly refresh cookie to /auth/*
});

/**
 * The store registers these at startup, so this module never imports the store
 * (which would be circular: slices import the API).
 */
interface AuthBridge {
  getAccessToken: () => string | null;
  onTokenRefreshed: (accessToken: string) => void;
  onSessionExpired: () => void;
}

let bridge: AuthBridge | null = null;

export function connectAuth(next: AuthBridge): void {
  bridge = next;
}

api.interceptors.request.use((config) => {
  const token = bridge?.getAccessToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

let inflightRefresh: Promise<string> | null = null;

/**
 * Exchange the refresh cookie for a new access token.
 *
 * Calls are de-duplicated: the backend rotates the refresh token on every use and
 * treats a replayed one as theft (revoking the session), so concurrent 401s must
 * share a single refresh request.
 */
export function refreshAccessToken(): Promise<string> {
  inflightRefresh ??= api
    .post<TokenResponse>("/auth/refresh")
    .then(({ data }) => {
      bridge?.onTokenRefreshed(data.access_token);
      return data.access_token;
    })
    .finally(() => {
      inflightRefresh = null;
    });
  return inflightRefresh;
}

type RetriableConfig = InternalAxiosRequestConfig & { _retried?: boolean };

api.interceptors.response.use(undefined, async (error: AxiosError) => {
  const original = error.config as RetriableConfig | undefined;
  const isAuthCall = original?.url?.startsWith("/auth/");
  if (error.response?.status !== 401 || !original || original._retried || isAuthCall) {
    throw error;
  }

  original._retried = true;
  let token: string;
  try {
    token = await refreshAccessToken();
  } catch {
    bridge?.onSessionExpired();
    throw error;
  }
  original.headers.Authorization = `Bearer ${token}`;
  return api(original);
});
