import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { addProject, db, requestsTo, signedInUser } from "@/test/mockApi";
import { renderApp } from "@/test/render";

const card = (name: string) => screen.getByRole("link", { name }).closest("div.rounded-xl") as HTMLElement;

describe("projects page", () => {
  it("lists active projects and reveals archived ones on request", async () => {
    signedInUser();
    addProject({ key: "WEB", name: "Website Redesign" });
    addProject({ key: "OLD", name: "Legacy Cleanup", archived_at: new Date().toISOString() });
    const { user } = renderApp("/projects");

    expect(await screen.findByRole("link", { name: "Website Redesign" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Legacy Cleanup" })).not.toBeInTheDocument();
    expect(screen.getByText("1 active project in Acme")).toBeInTheDocument();

    await user.click(screen.getByLabelText("Show archived"));
    expect(screen.getByRole("link", { name: "Legacy Cleanup" })).toBeInTheDocument();
    expect(within(card("Legacy Cleanup")).getByText("Archived")).toBeInTheDocument();
  });

  it("filters by search", async () => {
    signedInUser();
    addProject({ key: "WEB", name: "Website Redesign" });
    addProject({ key: "MOB", name: "Mobile App" });
    const { user } = renderApp("/projects");
    await screen.findByRole("link", { name: "Mobile App" });

    await user.type(screen.getByLabelText("Search projects"), "mob");
    expect(screen.getByRole("link", { name: "Mobile App" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Website Redesign" })).not.toBeInTheDocument();
  });

  it("creates a project with a suggested key and opens its tasks", async () => {
    signedInUser();
    const { user, url } = renderApp("/projects");

    await user.click(await screen.findByRole("button", { name: "New project" }));
    const dialog = screen.getByRole("dialog", { name: "New project" });
    await user.type(within(dialog).getByLabelText("Name"), "Website Redesign");
    expect(within(dialog).getByLabelText("Key")).toHaveValue("WR"); // initials of a multi-word name

    await user.click(within(dialog).getByText("Private"));
    await user.click(within(dialog).getByRole("button", { name: "Create project" }));

    await waitFor(() => expect(url()).toMatch(/^\/tasks\?project=project-/));
    expect(requestsTo("POST", "/projects")[0].body).toMatchObject({
      name: "Website Redesign",
      key: "WR",
      visibility: "private",
      workspace_id: "ws-1",
    });
  });

  it("validates the key before sending and shows server conflicts", async () => {
    signedInUser();
    addProject({ key: "WEB", name: "Existing" });
    const { user } = renderApp("/projects");

    await user.click(await screen.findByRole("button", { name: "New project" }));
    const dialog = screen.getByRole("dialog", { name: "New project" });
    await user.type(within(dialog).getByLabelText("Name"), "Web");
    const key = within(dialog).getByLabelText("Key");
    await user.clear(key);
    await user.type(key, "W");
    expect(within(dialog).getByText(/2–10 characters/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Create project" }));
    expect(requestsTo("POST", "/projects")).toHaveLength(0);

    await user.type(key, "EB"); // "WEB" is taken
    await user.click(within(dialog).getByRole("button", { name: "Create project" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("already exists");
  });

  it("archives a project from its menu", async () => {
    signedInUser();
    const project = addProject({ name: "Website Redesign" });
    const { user } = renderApp("/projects");

    await user.click(await within(await waitFor(() => card("Website Redesign"))).findByRole("button", { name: "Project actions" }));
    await user.click(screen.getByRole("menuitem", { name: "Archive" }));

    await waitFor(() => expect(screen.queryByRole("link", { name: "Website Redesign" })).not.toBeInTheDocument());
    expect(db.projects.find((p) => p.id === project.id)?.archived_at).not.toBeNull();
    expect(await screen.findByText("Archived Website Redesign")).toBeInTheDocument();
  });
});

describe("project permissions in the UI", () => {
  it("owners can delete; the delete asks for confirmation", async () => {
    signedInUser({ role: "owner" });
    addProject({ name: "Website Redesign" });
    const { user } = renderApp("/projects");

    await user.click(await within(await waitFor(() => card("Website Redesign"))).findByRole("button", { name: "Project actions" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    const confirm = screen.getByRole("dialog", { name: "Delete project?" });
    await user.click(within(confirm).getByRole("button", { name: "Delete project" }));

    await waitFor(() => expect(db.projects).toHaveLength(0));
  });

  it("members can edit but not delete", async () => {
    signedInUser({ role: "member" });
    addProject({ name: "Website Redesign" });
    const { user } = renderApp("/projects");

    expect(await screen.findByRole("button", { name: "New project" })).toBeInTheDocument();
    await user.click(within(await waitFor(() => card("Website Redesign"))).getByRole("button", { name: "Project actions" }));
    expect(screen.getByRole("menuitem", { name: "Settings" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Delete" })).not.toBeInTheDocument();
  });

  it("guests get a read-only view", async () => {
    signedInUser({ role: "guest" });
    addProject({ name: "Website Redesign" });
    renderApp("/projects");

    expect(await screen.findByRole("link", { name: "Website Redesign" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "New project" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Project actions" })).not.toBeInTheDocument();
  });
});
