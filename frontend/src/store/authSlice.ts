import { createAsyncThunk, createSlice, type PayloadAction } from "@reduxjs/toolkit";

import { refreshAccessToken } from "@/api/client";
import { authApi, orgsApi, usersApi } from "@/api/endpoints";
import { errorMessage } from "@/api/errors";
import type { LoginInput, Organization, RegisterInput, User } from "@/api/types";

import { apiThunk } from "./apiThunk";

export type SessionStatus = "idle" | "loading" | "authenticated" | "unauthenticated";

export interface AuthState {
  /** Kept in memory only; the long-lived refresh token is an httpOnly cookie. */
  accessToken: string | null;
  user: User | null;
  status: SessionStatus;
}

export const initialAuthState: AuthState = { accessToken: null, user: null, status: "idle" };

export interface Session {
  user: User;
  orgs: Organization[];
}

async function loadSession(): Promise<Session> {
  const [user, orgs] = await Promise.all([usersApi.me(), orgsApi.list()]);
  return { user, orgs };
}

/** On page load: try to resume a session from the refresh cookie. */
export const restoreSession = createAsyncThunk<Session, void, { rejectValue: string; state: { auth: AuthState } }>(
  "auth/restore",
  async (_, { rejectWithValue }) => {
    try {
      await refreshAccessToken(); // stores the token via the client's auth bridge
      return await loadSession();
    } catch (err) {
      return rejectWithValue(errorMessage(err));
    }
  },
  { condition: (_, { getState }) => getState().auth.status === "idle" },
);

export const login = createAsyncThunk<Session, LoginInput, { rejectValue: string }>(
  "auth/login",
  async (credentials, { dispatch, rejectWithValue }) => {
    try {
      const { access_token } = await authApi.login(credentials);
      dispatch(tokenReceived(access_token));
      return await loadSession();
    } catch (err) {
      return rejectWithValue(errorMessage(err));
    }
  },
);

export const register = createAsyncThunk<Session, RegisterInput, { rejectValue: string }>(
  "auth/register",
  async (input, { dispatch, rejectWithValue }) => {
    try {
      await authApi.register(input);
      const { access_token } = await authApi.login({ email: input.email, password: input.password });
      dispatch(tokenReceived(access_token));
      return await loadSession();
    } catch (err) {
      return rejectWithValue(errorMessage(err));
    }
  },
);

export const logout = createAsyncThunk("auth/logout", async () => {
  // Clear local state even if the server call fails (e.g. offline).
  await authApi.logout().catch(() => undefined);
});

export const updateProfile = apiThunk("auth/updateProfile", (input: { full_name: string }) =>
  usersApi.updateMe(input),
);

const authSlice = createSlice({
  name: "auth",
  initialState: initialAuthState,
  reducers: {
    tokenReceived(state, action: PayloadAction<string>) {
      state.accessToken = action.payload;
    },
    sessionExpired() {
      return { ...initialAuthState, status: "unauthenticated" as const };
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(restoreSession.pending, (state) => {
        state.status = "loading";
      })
      .addCase(restoreSession.rejected, (state) => {
        state.status = "unauthenticated";
        state.accessToken = null;
      })
      .addCase(updateProfile.fulfilled, (state, action) => {
        state.user = action.payload;
      });
    for (const thunk of [restoreSession, login, register]) {
      builder.addCase(thunk.fulfilled, (state, action) => {
        state.user = action.payload.user;
        state.status = "authenticated";
      });
    }
  },
});

export const { tokenReceived, sessionExpired } = authSlice.actions;
export default authSlice.reducer;
