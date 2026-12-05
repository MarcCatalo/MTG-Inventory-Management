import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { App } from "./App";

describe("App shell", () => {
  beforeEach(() => {
    window.history.pushState(null, "", "/");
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
