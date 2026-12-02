import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { Provider } from "react-redux";
import { MemoryRouter, useLocation, type Location } from "react-router";

import { AppRoutes } from "@/App";
import { setupStore, type AppStore } from "@/store";

/**
 * Render the whole app at `route` with a fresh store. The app restores its session from
 * the mock API exactly as in production, so arrange `db.session` (e.g. `signedInUser()`)
 * first for a signed-in start.
 */
export function renderApp(route = "/") {
  const store = setupStore();
  const location: { current: Location | null } = { current: null };
  function LocationProbe() {
    location.current = useLocation();
    return null;
  }
  const user = userEvent.setup();
  const utils = render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[route]}>
        <AppRoutes />
        <LocationProbe />
      </MemoryRouter>
    </Provider>,
  );
  return {
    ...utils,
    store,
    user,
    /** Current path + query, e.g. "/tasks?project=p1". */
    url: () => (location.current ? location.current.pathname + location.current.search : ""),
  };
}

/** Render a single component inside a store and router (no app shell). */
export function renderWithStore(ui: ReactElement, { store = setupStore(), route = "/" }: { store?: AppStore; route?: string } = {}) {
  const user = userEvent.setup();
  return {
    store,
    user,
    ...render(
      <Provider store={store}>
        <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
      </Provider>,
    ),
  };
}

/** Wait until the signed-in shell has loaded (user menu rendered). */
export async function waitForShell() {
  await screen.findByRole("button", { name: "Account menu" });
}
