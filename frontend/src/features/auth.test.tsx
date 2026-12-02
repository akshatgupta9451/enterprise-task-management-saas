import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { addUser, db, PASSWORD, requestsTo, signedInUser } from "@/test/mockApi";
import { renderApp, waitForShell } from "@/test/render";

describe("authentication", () => {
  it("sends signed-out visitors to the login page", async () => {
    const { url } = renderApp("/tasks");
    expect(await screen.findByRole("heading", { name: "Sign in to your account" })).toBeInTheDocument();
    expect(url()).toBe("/login");
  });

  it("signs in and returns to the page the user asked for", async () => {
    addUser({ email: "olivia@example.com", full_name: "Olivia Owner" });
    const { user, url } = renderApp("/projects");

    await user.type(await screen.findByLabelText("Email address"), "olivia@example.com");
    await user.type(screen.getByLabelText("Password"), PASSWORD);
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("heading", { name: "Projects" })).toBeInTheDocument();
    expect(url()).toBe("/projects");
    expect(requestsTo("POST", "/auth/login")[0].body).toEqual({ email: "olivia@example.com", password: PASSWORD });
  });

  it("shows the server's message when credentials are wrong", async () => {
    addUser({ email: "olivia@example.com" });
    const { user, url } = renderApp("/login");

    await user.type(await screen.findByLabelText("Email address"), "olivia@example.com");
    await user.type(screen.getByLabelText("Password"), "wrong-password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid email or password");
    expect(url()).toBe("/login");
    expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled(); // can retry
  });

  it("restores the session from the refresh cookie without asking to log in", async () => {
    signedInUser({ full_name: "Olivia Owner" });
    const { url } = renderApp("/projects");
    await waitForShell();
    expect(url()).toBe("/projects");
    expect(requestsTo("POST", "/auth/login")).toHaveLength(0);
  });

  it("signs out and blocks the app again", async () => {
    signedInUser();
    const { user, url } = renderApp("/");
    await waitForShell();

    await user.click(screen.getByRole("button", { name: "Account menu" }));
    await user.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Sign out" }));

    expect(await screen.findByRole("heading", { name: "Sign in to your account" })).toBeInTheDocument();
    expect(db.session).toBeNull(); // the server-side session was revoked too
    expect(url()).toMatch(/^\/login/);
  });
});

describe("registration", () => {
  it("validates the password length before submitting", async () => {
    const { user } = renderApp("/register");
    await user.type(await screen.findByLabelText("Full name"), "Ada Lovelace");
    await user.type(screen.getByLabelText("Work email"), "ada@example.com");
    await user.type(screen.getByLabelText("Password"), "short");
    await user.type(screen.getByLabelText("Organization name"), "Analytical");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByText("Use at least 8 characters")).toBeInTheDocument();
    expect(requestsTo("POST", "/auth/register")).toHaveLength(0);
  });

  it("creates the account, signs in and opens the app", async () => {
    const { user, url } = renderApp("/register");
    await user.type(await screen.findByLabelText("Full name"), "Ada Lovelace");
    await user.type(screen.getByLabelText("Work email"), "ada@example.com");
    await user.type(screen.getByLabelText("Password"), PASSWORD);
    await user.type(screen.getByLabelText("Organization name"), "Analytical");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    await waitForShell();
    expect(url()).toBe("/");
    expect(requestsTo("POST", "/auth/register")[0].body).toMatchObject({ full_name: "Ada Lovelace", organization_name: "Analytical" });
  });

  it("reports a taken email", async () => {
    addUser({ email: "ada@example.com" });
    const { user } = renderApp("/register");
    await user.type(await screen.findByLabelText("Full name"), "Ada");
    await user.type(screen.getByLabelText("Work email"), "ada@example.com");
    await user.type(screen.getByLabelText("Password"), PASSWORD);
    await user.type(screen.getByLabelText("Organization name"), "X");
    await user.click(screen.getByRole("button", { name: "Create account" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("already exists"));
  });
});
