import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import type { AdminSession } from "./auth";

const auth = vi.hoisted(() => ({
  session: { status: "signedIn", email: "owner@example.com" } as AdminSession,
  signIn: vi.fn(async () => null as string | null),
  signOut: vi.fn(async () => undefined),
}));

vi.mock("./auth", () => ({
  useAdminSession: () => auth.session,
  signIn: auth.signIn,
  signOut: auth.signOut,
  getAccessToken: async () => null,
}));

describe("App shell", () => {
  beforeEach(() => {
    window.history.pushState(null, "", "/");
    auth.session = { status: "signedIn", email: "owner@example.com" };
  });

  it("renders the core navigation from the approved PRD", () => {
    render(<App />);

    expect(screen.getByRole("button", { name: "Inventory" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sales Log" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Import Review" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Settings" })).toBeInTheDocument();
  });

  it("keeps customer pages out of the admin navigation", () => {
    render(<App />);

    expect(screen.queryByRole("button", { name: "Customer Catalog" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Customer Cart" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Customer side" })).toBeInTheDocument();
  });

  it("renders the customer portal separately from /customer", () => {
    window.history.pushState(null, "", "/customer");

    render(<App />);

    expect(screen.getByRole("heading", { name: "Mana Hub" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Catalog" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cart" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Inventory" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Admin side" })).toBeInTheDocument();
  });

  it("confirms customer add to cart and returns to catalog browsing", async () => {
    const user = userEvent.setup();
    window.history.pushState(null, "", "/customer/cards/bolt-2xm-nm-nonfoil");

    render(<App />);

    await user.click(screen.getByRole("button", { name: "Add to cart" }));

    expect(screen.getByRole("dialog", { name: "Successfully added to cart" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Continue browsing" }));

    expect(screen.queryByRole("dialog", { name: "Successfully added to cart" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Mana Hub" })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/customer");
  });

  it("toggles dark mode from the settings view", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("switch", { name: "Dark mode" }));

    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("shows the inventory summary metrics and primary table actions", () => {
    render(<App />);

    expect(screen.getByText("Active Lots")).toBeInTheDocument();
    expect(screen.getByText("Total Copies")).toBeInTheDocument();
    expect(screen.getByText("Bought Cost")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add Card" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh Prices" })).toBeInTheDocument();
  });
});

describe("admin sign-in", () => {
  beforeEach(() => {
    window.history.pushState(null, "", "/");
    auth.session = { status: "signedOut" };
    auth.signIn.mockClear();
    auth.signOut.mockClear();
  });

  it("shows the login screen instead of admin pages when signed out", () => {
    render(<App />);

    expect(screen.getByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Inventory" })).not.toBeInTheDocument();
    expect(screen.queryByText("Active Lots")).not.toBeInTheDocument();
  });

  it("submits email and password to Supabase and shows errors", async () => {
    const user = userEvent.setup();
    auth.signIn.mockResolvedValueOnce("Invalid login credentials");
    render(<App />);

    await user.type(screen.getByLabelText("Email"), " owner@example.com ");
    await user.type(screen.getByLabelText("Password"), "hunter2");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(auth.signIn).toHaveBeenCalledWith("owner@example.com", "hunter2");
    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid login credentials");
  });

  it("keeps the customer storefront public", () => {
    window.history.pushState(null, "", "/customer");
    render(<App />);

    expect(screen.getByRole("heading", { name: "Mana Hub" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Sign in" })).not.toBeInTheDocument();
  });

  it("lets a signed-in admin sign out", async () => {
    const user = userEvent.setup();
    auth.session = { status: "signedIn", email: "owner@example.com" };
    render(<App />);

    expect(screen.getByText("owner@example.com")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    expect(auth.signOut).toHaveBeenCalled();
  });
});
