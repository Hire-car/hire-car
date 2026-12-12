/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { branchSchema } from "@/lib/validation/schemas";
import { BranchForm } from "@/app/vendor/branches/branch-form";
import { BranchLocationMap } from "@/app/vendor/branches/branch-map";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: vi.fn(),
    push: vi.fn(),
  }),
}));

// Mock branch server actions so we can test form UI & interactions cleanly
vi.mock("@/app/vendor/branches/actions", () => ({
  createBranch: vi.fn(async () => ({ error: null, success: true })),
  updateBranch: vi.fn(async () => ({ error: null, success: true })),
}));

const ORG_ID = "11111111-1111-4111-8111-111111111111";

describe("Feature 2 — Vendor Branch Schema Validation & Multi-Suburb Service Area UI", () => {
  beforeEach(() => {
    cleanup();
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

    it("BranchLocationMap distinguishes exact street pin vs approximate suburb centre, supports pan/zoom/recentre, and shows loading/error/fallback states", () => {
      const { getByTestId, getByLabelText, rerender } = render(
        <BranchLocationMap
          suburb="Saint Marys"
          city="Sydney"
          state="NSW"
          postcode="2760"
          address="38 Australia Street, Saint Marys NSW 2760"
          latitude={-33.7669}
          longitude={150.7742}
          coordinatePrecision="exact"
          serviceSuburbs={["Saint Marys", "St Clair"]}
        />,
      );

      const mapRoot = getByTestId("branch-location-map");
      expect(mapRoot.getAttribute("data-precision")).toBe("exact");
      expect(mapRoot.getAttribute("data-lat")).toBe("-33.76690");
      expect(mapRoot.getAttribute("data-lng")).toBe("150.77420");
      expect(mapRoot.getAttribute("data-zoom")).toBe("15");
      expect(getByTestId("map-precision-badge").textContent).toContain("Exact street pin");
      expect(getByTestId("map-confirmed-address").textContent).toContain(
        "38 Australia Street, Saint Marys NSW 2760",
      );

      // Zoom in to street level 16 and pan via pointer drag -> Recentre button appears
      fireEvent.click(getByLabelText("Zoom in map"));
      expect(mapRoot.getAttribute("data-zoom")).toBe("16");

      const mapRegion = getByLabelText("Map preview for Saint Marys");
      fireEvent.pointerDown(mapRegion, { clientX: 100, clientY: 100, pointerId: 1 });
      fireEvent.pointerMove(mapRegion, { clientX: 150, clientY: 130, pointerId: 1 });
      fireEvent.pointerUp(mapRegion, { pointerId: 1 });
      const recentreBtn = getByLabelText("Recentre map on branch");
      expect(recentreBtn).toBeTruthy();
      fireEvent.click(recentreBtn);

      // Approximate suburb fallback is clearly labeled as approximate (never exact)
      rerender(
        <BranchLocationMap
          suburb="Perth"
          city="Perth"
          state="WA"
          postcode="6000"
          latitude={null}
          longitude={null}
          coordinatePrecision="approximate"
          isGeocoding={true}
          geocodeError="Geocoding temporarily unavailable"
          serviceSuburbs={["Perth"]}
        />,
      );
      expect(getByTestId("branch-location-map").getAttribute("data-precision")).toBe("approximate");
      expect(getByTestId("map-precision-badge").textContent).toContain("Approximate suburb");
      expect(getByTestId("map-loading-indicator").textContent).toContain("Locating address");
      expect(getByTestId("map-geocode-error").textContent).toContain("Geocoding temporarily unavailable");
    });

    it("BranchForm automatically re-geocodes saved physical address on edit and converts Photon [lng, lat] accurately", async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            features: [
              {
                geometry: { type: "Point", coordinates: [115.8605, -31.9535] },
                properties: {
                  countrycode: "AU",
                  housenumber: "100",
                  street: "Hay Street",
                  city: "Perth",
                  state: "Western Australia",
                  postcode: "6000",
                  precision: "exact",
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
      global.fetch = fetchMock;

      const { getByTestId } = render(
        <BranchForm
          organizationId={ORG_ID}
          branch={{
            id: "b0000000-0000-4000-8000-000000000005",
            name: "Perth Downtown Branch",
            state: "WA",
            city: "Perth",
            suburb: "Perth",
            postcode: "6000",
            address: "100 Hay St, Perth WA 6000",
            latitude: null,
            longitude: null,
            serviceSuburbs: ["Perth"],
          }}
        />,
      );

      await waitFor(() => {
        const mapRoot = getByTestId("branch-location-map");
        expect(mapRoot.getAttribute("data-precision")).toBe("exact");
        expect(mapRoot.getAttribute("data-lat")).toBe("-31.95350");
        expect(mapRoot.getAttribute("data-lng")).toBe("115.86050");
      });
    });
  });
});
