import { createAsyncThunk } from "@reduxjs/toolkit";

import { errorMessage } from "@/api/errors";

/**
 * createAsyncThunk whose rejection value is always a user-facing message,
 * so `dispatch(thunk(arg)).unwrap()` rejects with a string.
 */
export function apiThunk<Returned, Arg>(type: string, run: (arg: Arg) => Promise<Returned>) {
  return createAsyncThunk<Returned, Arg, { rejectValue: string }>(type, async (arg, { rejectWithValue }) => {
    try {
      return await run(arg);
    } catch (err) {
      return rejectWithValue(errorMessage(err));
    }
  });
}

export type LoadStatus = "idle" | "loading" | "succeeded" | "failed";
