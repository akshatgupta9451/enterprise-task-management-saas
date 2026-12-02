import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { api } from "@/api/client";
import { usersApi } from "@/api/endpoints";
import { setupStore } from "@/store";
import { tokenReceived } from "@/store/authSlice";
import { addUser, db, requestsTo, server } from "@/test/mockApi";

/** A store that believes it's signed in with an access token the server has since forgotten. */
function storeWithStaleToken() {
  const store = setupStore();
  store.dispatch(tokenReceived("stale-token"));
  return store;
}

describe("api client auth handling", () => {
  it("attaches the access token from the store", async () => {
    const user = addUser({ full_name: "Olivia Owner" });
    const store = setupStore();
    db.tokens.set("good-token", user.id);
    store.dispatch(tokenReceived("good-token"));
    expect((await usersApi.me()).full_name).toBe("Olivia Owner");
  });

  it("on 401, refreshes once and retries the request with the new token", async () => {
    const user = addUser({ full_name: "Olivia Owner" });
    db.session = user.id; // the refresh cookie is still valid
    const store = storeWithStaleToken();

    const me = await usersApi.me();

    expect(me.id).toBe(user.id);
    expect(requestsTo("POST", "/auth/refresh")).toHaveLength(1);
    expect(store.getState().auth.accessToken).toMatch(/^token-/); // new token stored
  });

  it("shares one refresh between concurrent 401s (the server revokes replayed refresh tokens)", async () => {
    const user = addUser();
    db.session = user.id;
    storeWithStaleToken();

    const results = await Promise.all([usersApi.me(), usersApi.me(), usersApi.me()]);

    expect(results.every((r) => r.id === user.id)).toBe(true);
    expect(requestsTo("POST", "/auth/refresh")).toHaveLength(1);
  });

  it("ends the session when the refresh also fails", async () => {
    const store = storeWithStaleToken();
    store.dispatch({ type: "auth/restore/fulfilled", payload: { user: addUser(), orgs: [] } }); // mark authenticated
    expect(store.getState().auth.status).toBe("authenticated");

    await expect(usersApi.me()).rejects.toMatchObject({ response: { status: 401 } });

    expect(store.getState().auth.status).toBe("unauthenticated");
    expect(store.getState().auth.accessToken).toBeNull();
  });

  it("does not try to refresh after a failed login", async () => {
    setupStore();
    await expect(api.post("/auth/login", { email: "x@example.com", password: "nope" })).rejects.toMatchObject({ response: { status: 401 } });
    expect(requestsTo("POST", "/auth/refresh")).toHaveLength(0);
  });

  it("does not retry the same request twice", async () => {
    const user = addUser();
    db.session = user.id;
    storeWithStaleToken();
    // This endpoint rejects every token, even fresh ones.
    server.use(http.get("/api/v1/users/me", () => HttpResponse.json({ detail: "nope" }, { status: 401 })));

    await expect(usersApi.me()).rejects.toMatchObject({ response: { status: 401 } });
    expect(requestsTo("POST", "/auth/refresh")).toHaveLength(1);
  });
});
