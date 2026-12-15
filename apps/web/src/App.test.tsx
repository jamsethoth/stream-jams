import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "./App.js";
import { createStoryAssetApi, createStoryManagementApi } from "./stories/mock-apis.js";

describe("App", () => {
  it("renders the management shell and keeps alerts and assets reachable", async () => {
    const user = userEvent.setup();
    render(<App
      assetApi={createStoryAssetApi({ listAssets: async () => [] })}
      managementApi={createStoryManagementApi({ listAssetLibraryItems: async () => [] })}
    />);

    expect(
      screen.getByRole("heading", {
        name: "Stream Jams"
      })
    ).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Setup readiness" })).toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: "Alerts" }));
    expect(await screen.findByRole("heading", { name: "No alert sets" })).toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: "Assets" }));
    expect(await screen.findByText("No assets imported yet.")).toBeInTheDocument();
  });
});
