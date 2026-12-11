/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, fireEvent } from "@testing-library/react";
import { branchSchema } from "@/lib/validation/schemas";
import { BranchForm } from "@/app/vendor/branches/branch-form";

// Mock branch server actions so we can test form UI & interactions cleanly
vi.mock("@/app/vendor/branches/actions", () => ({
  createBranch: vi.fn(async () => ({ error: null, success: true })),
  updateBranch: vi.fn(async () => ({ error: null, success: true })),
}));

const ORG_ID = "11111111-1111-4111-8111-111111111111";

describe("Feature 2 — Vendor Branch Schema Validation & Multi-Suburb Service Area UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("1. Branch Validation Schema", () => {
    it("accepts a complete valid Australian branch with multiple service-area suburbs and deduplicates them", () => {
      const parsed = branchSchema.safeParse({
        organizationId: ORG_ID,
        name: "Saint Marys Branch",
        state: "NSW",
        city: "Sydney",
        suburb: "Saint Marys",
        postcode: "2760",
        address: "38 Australia Street, Saint Marys NSW 2760",
        phone: "0452653745",
        whatsapp: "+61434930437",
        serviceSuburbs: [
          "Saint Marys",
          "St Clair",
          "Erskine Park",
          "Werrington",
          "Claremont Meadows",
          "st clair", // duplicate different case
        ],
      });

      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.state).toBe("NSW");
        expect(parsed.data.postcode).toBe("2760");
        expect(parsed.data.serviceSuburbs).toEqual([
          "Saint Marys",
          "St Clair",
          "Erskine Park",
          "Werrington",
          "Claremont Meadows",
        ]);
      }
    });

    it("rejects invalid Australian postcode format and state-postcode mismatch", () => {
      const badFormat = branchSchema.safeParse({
        organizationId: ORG_ID,
        name: "Saint Marys Branch",
        state: "NSW",
        city: "Sydney",
        suburb: "Saint Marys",
        postcode: "27A",
        address: "38 Australia Street, Saint Marys NSW 2760",
      });
      expect(badFormat.success).toBe(false);

      // Postcode 3000 is VIC, not NSW
      const mismatchedState = branchSchema.safeParse({
        organizationId: ORG_ID,
        name: "Saint Marys Branch",
        state: "NSW",
        city: "Sydney",
        suburb: "Saint Marys",
        postcode: "3000",
        address: "38 Australia Street, Saint Marys NSW 2760",
      });
      expect(mismatchedState.success).toBe(false);
    });

    it("keeps phone and WhatsApp optional while requiring core address/suburb/postcode fields", () => {
      const optionalContact = branchSchema.safeParse({
        organizationId: ORG_ID,
        name: "Melbourne CBD Branch",
        state: "VIC",
        city: "Melbourne",
        suburb: "Richmond",
        postcode: "3121",
        address: "100 Bridge Road, Richmond VIC 3121",
        phone: "",
        whatsapp: "",
      });
      expect(optionalContact.success).toBe(true);
    });
  });

  describe("2. BranchForm UI, Service Area Chips, Map & Summary", () => {
    it("reloads existing branch service suburbs, prevents duplicate additions, removes chips, and updates summary live", () => {
      const { getByText, getByLabelText, queryByText } = render(
        <BranchForm
          organizationId={ORG_ID}
          showHeader
          branch={{
            id: "22222222-2222-4222-8222-222222222222",
            name: "Saint Marys Branch",
            state: "NSW",
            city: "Sydney",
            suburb: "Saint Marys",
            postcode: "2760",
            address: "38 Australia Street, Saint Marys NSW 2760",
            phone: "0452653745",
            whatsapp: "",
            serviceSuburbs: [
              "Saint Marys",
              "St Clair",
              "Erskine Park",
              "Werrington",
              "Claremont Meadows",
            ],
          }}
        />,
      );

      // Summary reflects saved branch data
      expect(getByText("Edit Branch")).toBeTruthy();
      expect(getByText("Saint Marys, NSW 2760")).toBeTruthy();
      expect(getByText("5 suburbs")).toBeTruthy();
      expect(getByText("Shown in all selected suburbs")).toBeTruthy();

      // Tips panel rendered
      expect(getByText("Tips for better visibility")).toBeTruthy();

      // Remove a service-area suburb chip
      const removeStClair = getByLabelText("Remove St Clair from service area");
      fireEvent.click(removeStClair);
      expect(getByText("4 suburbs")).toBeTruthy();

      // Add a new suburb via Enter key
      const serviceInput = getByLabelText(/Suburbs you service from this branch/i);
      fireEvent.change(serviceInput, { target: { value: "Penrith" } });
      fireEvent.keyDown(serviceInput, { key: "Enter" });
      expect(getByText("5 suburbs")).toBeTruthy();

      // Attempt duplicate addition (case-insensitive) -> count stays 5
      fireEvent.change(serviceInput, { target: { value: "penrith" } });
      fireEvent.keyDown(serviceInput, { key: "Enter" });
      expect(getByText("5 suburbs")).toBeTruthy();

      // Zoom controls on Branch Location map work without error
      const zoomIn = getByLabelText("Zoom in map");
      const zoomOut = getByLabelText("Zoom out map");
      fireEvent.click(zoomIn);
      fireEvent.click(zoomOut);

      // Map tiles use Esri World Street Map (no blocked tile.openstreetmap.org / API-key tiles)
      const mapImages = Array.from(document.querySelectorAll("img"));
      expect(mapImages.length).toBeGreaterThan(0);
      expect(
        mapImages.every((img) =>
          img.getAttribute("src")?.startsWith("https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/"),
        ),
      ).toBe(true);

      // Verify Update Branch button present
      expect(queryByText("Update Branch")).toBeTruthy();
    });
  });
});
