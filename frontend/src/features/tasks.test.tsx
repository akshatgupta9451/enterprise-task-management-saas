import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { addProject, addTask, db, requestsTo, signedInUser } from "@/test/mockApi";
import { renderApp } from "@/test/render";

const column = (status: string) => screen.getByRole("region", { name: status });
const cardIn = (status: string, key: string) =>
  within(column(status)).queryByRole("button", { name: new RegExp(`^${key}:`) });

async function openBoard() {
  const me = signedInUser({ full_name: "Olivia Owner" });
  const project = addProject({ key: "WEB", name: "Website Redesign" });
  return { me, project };
}

describe("task board", () => {
  it("shows each task in its status column with its key", async () => {
    const { project } = await openBoard();
    addTask(project, { title: "Write copy", status: "todo" });
    addTask(project, { title: "Build pages", status: "in_progress" });
    addTask(project, { title: "Launch", status: "done" });
    renderApp(`/tasks?project=${project.id}`);

    await screen.findByRole("button", { name: "WEB-1: Write copy" });
    expect(cardIn("To do", "WEB-1")).toBeInTheDocument();
    expect(cardIn("In progress", "WEB-2")).toBeInTheDocument();
    expect(cardIn("Done", "WEB-3")).toBeInTheDocument();
    expect(screen.getByText("3 tasks")).toBeInTheDocument();
  });

  it("creates a task from the New task dialog", async () => {
    const { me, project } = await openBoard();
    const { user } = renderApp(`/tasks?project=${project.id}`);

    await user.click(await screen.findByRole("button", { name: "New task" }));
    const dialog = screen.getByRole("dialog", { name: "New task" });
    await user.type(within(dialog).getByLabelText("Title"), "Design the hero section");
    await user.selectOptions(within(dialog).getByLabelText("Priority"), "high");
    await user.selectOptions(within(dialog).getByLabelText("Assignee"), "me");
    await user.click(within(dialog).getByRole("button", { name: "Create task" }));

    expect(await screen.findByRole("button", { name: "WEB-1: Design the hero section" })).toBeInTheDocument();
    expect(await screen.findByText("Created WEB-1")).toBeInTheDocument();
    expect(requestsTo("POST", `/projects/${project.id}/tasks`)[0].body).toMatchObject({
      title: "Design the hero section",
      priority: "high",
      status: "todo",
      assignee_id: me.id,
    });
  });

  it("changes status from the task panel and moves the card", async () => {
    const { project } = await openBoard();
    const task = addTask(project, { title: "Write copy" });
    const { user } = renderApp(`/tasks?project=${project.id}`);

    await user.click(await screen.findByRole("button", { name: "WEB-1: Write copy" }));
    const panel = await screen.findByRole("dialog", { name: "WEB-1" });
    await user.click(within(panel).getByRole("button", { name: "In review" }));

    await waitFor(() => expect(cardIn("In review", "WEB-1")).toBeInTheDocument());
    expect(within(panel).getByRole("button", { name: "In review" })).toHaveAttribute("aria-pressed", "true");
    expect(requestsTo("PUT", `/tasks/${task.id}/status`)[0].body).toEqual({ status: "in_review" });
    expect(db.tasks[0].status).toBe("in_review");
  });

  it("rolls the card back and explains when the server refuses (read-only access)", async () => {
    const { me, project } = await openBoard();
    me.readOnlyProjects.push(project.id);
    addTask(project, { title: "Write copy" });
    const { user } = renderApp(`/tasks?project=${project.id}`);

    await user.click(await screen.findByRole("button", { name: "WEB-1: Write copy" }));
    const panel = await screen.findByRole("dialog", { name: "WEB-1" });
    await user.click(within(panel).getByRole("button", { name: "Done" }));

    expect(await screen.findByText("You have read-only access to this project")).toBeInTheDocument();
    await waitFor(() => expect(cardIn("To do", "WEB-1")).toBeInTheDocument());
    expect(cardIn("Done", "WEB-1")).not.toBeInTheDocument();
    expect(db.tasks[0].status).toBe("todo");
  });

  it("assigns the task to yourself from the panel", async () => {
    const { me, project } = await openBoard();
    const task = addTask(project, { title: "Write copy" });
    const { user } = renderApp(`/tasks?project=${project.id}&task=${task.id}`); // deep link opens the panel

    const panel = await screen.findByRole("dialog", { name: "WEB-1" });
    await user.click(within(panel).getByRole("button", { name: "Assign to me" }));

    expect(await within(panel).findByText("Olivia Owner (you)")).toBeInTheDocument();
    expect(requestsTo("PUT", `/tasks/${task.id}/assignee`)[0].body).toEqual({ assignee_id: me.id });
  });

  it("edits details and only sends what changed", async () => {
    const { project } = await openBoard();
    const task = addTask(project, { title: "Write copy", description: "Old", priority: "low" });
    const { user } = renderApp(`/tasks?project=${project.id}&task=${task.id}`);

    const panel = await screen.findByRole("dialog", { name: "WEB-1" });
    await user.selectOptions(within(panel).getByLabelText("Priority"), "urgent");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(requestsTo("PATCH", `/tasks/${task.id}`)).toHaveLength(1));
    expect(requestsTo("PATCH", `/tasks/${task.id}`)[0].body).toEqual({ priority: "urgent" });
  });

  it("deletes a task after confirmation", async () => {
    const { project } = await openBoard();
    const task = addTask(project, { title: "Write copy" });
    const { user } = renderApp(`/tasks?project=${project.id}&task=${task.id}`);

    await user.click(await screen.findByRole("button", { name: "Delete task" }));
    await user.click(within(screen.getByRole("dialog", { name: "Delete task?" })).getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(screen.queryByRole("button", { name: /^WEB-1:/ })).not.toBeInTheDocument());
    expect(db.tasks).toHaveLength(0);
  });

  it("sends the search to the API and keeps it in the URL", async () => {
    const { project } = await openBoard();
    addTask(project, { title: "Write copy" });
    addTask(project, { title: "Build pages" });
    const { user, url } = renderApp(`/tasks?project=${project.id}`);
    await screen.findByRole("button", { name: "WEB-2: Build pages" });

    await user.type(screen.getByLabelText("Search tasks"), "build");

    await waitFor(() => expect(screen.queryByRole("button", { name: "WEB-1: Write copy" })).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "WEB-2: Build pages" })).toBeInTheDocument();
    expect(url()).toContain("q=build");
    expect(requestsTo("GET", `/projects/${project.id}/tasks`).at(-1)?.search).toContain("q=build");
  });

  it("posts a comment on a task", async () => {
    const { project } = await openBoard();
    const task = addTask(project, { title: "Write copy" });
    const { user } = renderApp(`/tasks?project=${project.id}&task=${task.id}`);

    const panel = await screen.findByRole("dialog", { name: "WEB-1" });
    await user.type(within(panel).getByLabelText("Add a comment"), "Looks good to me");
    await user.click(within(panel).getByRole("button", { name: "Comment" }));

    expect(await within(panel).findByText("Looks good to me")).toBeInTheDocument();
    expect(db.comments).toHaveLength(1);
  });
});

describe("task permissions in the UI", () => {
  it("archived projects are read-only", async () => {
    const { project } = await openBoard();
    project.archived_at = new Date().toISOString();
    const task = addTask(project, { title: "Old work" });
    renderApp(`/tasks?project=${project.id}&task=${task.id}`);

    expect(await screen.findByText(/This project is archived/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "New task" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add task" })).not.toBeInTheDocument();
    const panel = await screen.findByRole("dialog", { name: "WEB-1" });
    expect(within(panel).queryByRole("button", { name: "Delete task" })).not.toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Done" })).toBeDisabled();
    expect(within(panel).queryByLabelText("Add a comment")).not.toBeInTheDocument();
  });

  it("a deep link to a task you can't open closes with a message", async () => {
    const { project } = await openBoard();
    const { url } = renderApp(`/tasks?project=${project.id}&task=task-that-does-not-exist`);
    expect(await screen.findByText("That task no longer exists or you don't have access to it.")).toBeInTheDocument();
    await waitFor(() => expect(url()).not.toContain("task="));
  });
});
