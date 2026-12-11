/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { FilterSidebar } from "@/components/filter-sidebar";
import { SearchClient } from "@/app/(public)/search/search-client";
import { computeFacetCounts } from "@/lib/search/filter-engine";
import type { Vehicle } from "@/lib/types";

const pushMock = vi.fn();
const replaceMock = vi.fn();
let currentSearchParams = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    replace: replaceMock,
  }),
  useSearchParams: () => currentSearchParams,
}));

vi.mock("@/components/search-widget", () => ({
  SearchWidget: () => <div data-testid="mock-search-widget" />,
}));

vi.mock("@/components/vehicle-card", () => ({
  VehicleCard: ({ vehicle }: { vehicle: Vehicle }) => (
    <div data-testid="mock-vehicle-card">{vehicle.title}</div>
  ),
}));

const sampleInventory: Vehicle[] = [
  {
    id: "v-1",
    slug: "2023-toyota-camry-sydney",
    title: "2023 Toyota Camry Hybrid",
    make: "Toyota",
    model: "Camry Hybrid",
    year: 2023,
    seats: 5,
    fuel: "Hybrid",
    transmission: "Automatic",
    category: "Sedan",
    pricePerDayAud: 65,
    weeklyRateAud: 380,
    city: "Sydney",
    state: "NSW",
    imageUrl: "/vehicle-placeholder.jpg",
    vendorName: "Sydney Rentals",
    vendorSlug: "sydney-rentals",
    branchName: "Sydney CBD",
    verified: true,
    imageCount: 1,
  },
  {
    id: "v-2",
    slug: "2024-hyundai-tucson-adelaide",
    title: "2024 Hyundai Tucson Elite",
    make: "Hyundai",
    model: "Tucson",
    year: 2024,
    seats: 5,
    fuel: "Petrol",
    transmission: "Automatic",
    category: "SUV",
    pricePerDayAud: 110,
    weeklyRateAud: 650,
    city: "Adelaide",
    state: "SA",
    imageUrl: "/vehicle-placeholder.jpg",
    vendorName: "Adelaide Fleet",
    vendorSlug: "adelaide-fleet",
    branchName: "Adelaide Airport",
    verified: true,
    imageCount: 1,
  },
];

beforeEach(() => {
  pushMock.mockReset();
  replaceMock.mockReset();
  currentSearchParams = new URLSearchParams();
  window.scrollTo = vi.fn();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  cleanup();
});

describe("Price Range Slider — Decoupled Drag, Debounce, AbortController & Single URL Update", () => {
  it("decouples live slider position from filter commits during a 20-step drag and commits once on pointerUp", () => {
    vi.useFakeTimers();
    const onFilterChange = vi.fn();
    const facets = computeFacetCounts(sampleInventory, {});

    render(
      <FilterSidebar
        currentFilters={{ priceMode: "daily" }}
        onFilterChange={onFilterChange}
        totalResults={2}
        facetCounts={facets}
      />,
    );

    const maxSlider = screen.getByLabelText("Maximum daily price") as HTMLInputElement;
    const maxInput = screen.getByLabelText("Max ($/day)") as HTMLInputElement;

    // Drag across 20 intermediate increments from 1950 down to 400
    const steps = Array.from({ length: 20 }, (_, i) => 1950 - i * 80);
    steps[steps.length - 1] = 400;
    for (const val of steps) {
      fireEvent.change(maxSlider, { target: { value: String(val) } });
    }

    // Live UI tracks 60fps drag position immediately while emitting 0 network/filter commits
    expect(maxSlider.value).toBe("400");
    expect(maxInput.value).toBe("400");
    expect(onFilterChange).toHaveBeenCalledTimes(0);

    // Releasing the thumb commits once immediately and cancels the debounce timer
    fireEvent.pointerUp(maxSlider);
    expect(onFilterChange).toHaveBeenCalledTimes(1);
    expect(onFilterChange).toHaveBeenCalledWith(
      expect.objectContaining({ priceMode: "daily", maxPrice: 400 }),
    );

    // Advancing past the debounce window must NOT emit a duplicate commit
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onFilterChange).toHaveBeenCalledTimes(1);
  });

  it("debounces keyboard/unreleased slider changes and ignores no-op release at unchanged bounds", () => {
    vi.useFakeTimers();
    const onFilterChange = vi.fn();
    const facets = computeFacetCounts(sampleInventory, {});

    render(
      <FilterSidebar
        currentFilters={{ priceMode: "daily", minPrice: 100, maxPrice: 800 }}
        onFilterChange={onFilterChange}
        totalResults={2}
        facetCounts={facets}
      />,
    );

    const minSlider = screen.getByLabelText("Minimum daily price") as HTMLInputElement;

    // Rapid keyboard/synthetic steps without pointerUp
    fireEvent.change(minSlider, { target: { value: "120" } });
    fireEvent.change(minSlider, { target: { value: "140" } });
    fireEvent.change(minSlider, { target: { value: "160" } });

    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(onFilterChange).toHaveBeenCalledTimes(0);

    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(onFilterChange).toHaveBeenCalledTimes(1);
    expect(onFilterChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ minPrice: 160, maxPrice: 800 }),
    );

    // Dragging back to already committed value (100) and releasing triggers 0 calls
    fireEvent.change(minSlider, { target: { value: "150" } });
    fireEvent.change(minSlider, { target: { value: "100" } });
    fireEvent.pointerUp(minSlider);
    expect(onFilterChange).toHaveBeenCalledTimes(1);
  });

  it("debounces number input typing and flushes once on Enter without duplicate calls", () => {
    vi.useFakeTimers();
    const onFilterChange = vi.fn();
    const facets = computeFacetCounts(sampleInventory, {});

    render(
      <FilterSidebar
        currentFilters={{ priceMode: "daily" }}
        onFilterChange={onFilterChange}
        totalResults={2}
        facetCounts={facets}
      />,
    );

    const minInput = screen.getByLabelText("Min ($/day)") as HTMLInputElement;
    fireEvent.change(minInput, { target: { value: "1" } });
    fireEvent.change(minInput, { target: { value: "12" } });
    fireEvent.change(minInput, { target: { value: "125" } });

    expect(onFilterChange).toHaveBeenCalledTimes(0);
    fireEvent.keyDown(minInput, { key: "Enter" });
    expect(onFilterChange).toHaveBeenCalledTimes(1);
    expect(onFilterChange).toHaveBeenCalledWith(
      expect.objectContaining({ minPrice: 125 }),
    );

    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(onFilterChange).toHaveBeenCalledTimes(1);
  });

  it("SearchClient issues 1 fetch + 1 router.replace after slider drag and aborts superseded in-flight requests", async () => {
    const signals: AbortSignal[] = [];
    const resolvers: Array<(value: Response) => void> = [];

    const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
      if (init?.signal) signals.push(init.signal);
      return new Promise<Response>((resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("The operation was aborted.", "AbortError"));
        });
        resolvers.push(resolve);
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const facets = computeFacetCounts(sampleInventory, {});
    render(
      <SearchClient
        initialVehicles={sampleInventory}
        initialTotal={2}
        initialFacetCounts={facets}
      />,
    );

    const maxSlider = screen.getByLabelText("Maximum daily price");

    // 15 drag events produce 0 fetches and 0 URL updates
    for (let price = 1900; price >= 500; price -= 100) {
      fireEvent.change(maxSlider, { target: { value: String(price) } });
    }
    expect(fetchMock).toHaveBeenCalledTimes(0);
    expect(replaceMock).toHaveBeenCalledTimes(0);
    expect(pushMock).toHaveBeenCalledTimes(0);

    // Release slider -> exactly 1 fetch + 1 router.replace (0 router.push)
    fireEvent.pointerUp(maxSlider);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    expect(replaceMock).toHaveBeenCalledTimes(1);
    expect(pushMock).toHaveBeenCalledTimes(0);

    // Trigger another filter before the first fetch settles -> first AbortSignal aborts!
    const suvButtons = screen.getAllByText("SUV");
    fireEvent.click(suvButtons[0]);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);
    expect(replaceMock).toHaveBeenCalledTimes(2);
    expect(pushMock).toHaveBeenCalledTimes(0);

    // Resolve the second (latest) request and confirm stale aborted error didn't overwrite results
    await act(async () => {
      resolvers[1]?.({
        ok: true,
        json: async () => ({
          vehicles: [sampleInventory[1]],
          total: 1,
          facetCounts: facets,
        }),
      } as Response);
    });

    await waitFor(() => {
      expect(screen.getAllByText("2024 Hyundai Tucson Elite").length).toBeGreaterThan(0);
    });
  });
});
