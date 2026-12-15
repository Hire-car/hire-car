/**
 * @vitest-environment jsdom
 */
import fs from "node:fs";
import path from "node:path";
import type { ReactNode } from "react";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const mockRouterRefresh = vi.fn();
const mockRouterReplace = vi.fn();
const mockRouterPush = vi.fn();

const mockFormStatus = vi.hoisted(() => ({ pending: false }));
const mockCreateVehicle = vi.hoisted(() => vi.fn());
const mockUpdateVehicle = vi.hoisted(() => vi.fn());
const mockCreateBranch = vi.hoisted(() => vi.fn());
const mockUpdateBranch = vi.hoisted(() => vi.fn());
const mockCreateVendorAndBranchAction = vi.hoisted(() => vi.fn());

vi.mock("react-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-dom")>();
  return {
    ...actual,
    useFormStatus: () => mockFormStatus,
  };
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: mockRouterRefresh,
    replace: mockRouterReplace,
    push: mockRouterPush,
  }),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@marsidev/react-turnstile", () => ({
  Turnstile: () => <div data-testid="mock-turnstile" />,
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("@/app/vendor/vehicles/actions", () => ({
  createVehicle: mockCreateVehicle,
  updateVehicle: mockUpdateVehicle,
}));

vi.mock("@/app/vendor/vehicles/ai-actions", () => ({
  generateVehicleDetailsAi: vi.fn(),
}));

vi.mock("@/app/vendor/vehicles/image-actions", () => ({
  uploadTempVehicleImage: vi.fn(),
  deleteTempVehicleImage: vi.fn(),
  deleteVehicleImage: vi.fn(),
}));

vi.mock("@/app/vendor/branches/actions", () => ({
  createBranch: mockCreateBranch,
  updateBranch: mockUpdateBranch,
}));

vi.mock("@/app/vendor/branches/branch-map", () => ({
  BranchLocationMap: () => <div data-testid="mock-branch-map" />,
}));

vi.mock("@/app/admin/lifecycle-actions", () => ({
  createVendorAndBranchAction: mockCreateVendorAndBranchAction,
}));

import { FormSubmitButton } from "@/components/ui/form-submit-button";
import VehicleForm from "@/app/vendor/vehicles/vehicle-form";
import { EnquiryWidget } from "@/components/enquiry-widget";
import { BranchForm } from "@/app/vendor/branches/branch-form";
import { CreateVendorBranchModal } from "@/app/admin/subscriptions/create-vendor-branch-modal";

afterEach(() => {
  cleanup();
});

afterAll(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 10));
});

describe("Double-Submit Creation Guard & Pending UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFormStatus.pending = false;
  });

  it("1. FormSubmitButton disables and shows pendingLabel when useFormStatus().pending is true", () => {
    const view1 = render(<FormSubmitButton label="Add FAQ" pendingLabel="Creating..." />);
    try {
      const btn = screen.getByRole("button", { name: /add faq/i }) as HTMLButtonElement;
      expect(btn.disabled).toBe(false);
    } finally {
      view1.unmount();
    }

    mockFormStatus.pending = true;
    const view2 = render(<FormSubmitButton label="Add FAQ" pendingLabel="Creating..." />);
    try {
      const btn = screen.getByRole("button", { name: /creating/i }) as HTMLButtonElement;
      expect(btn.disabled).toBe(true);
    } finally {
      view2.unmount();
    }
  });

  it("2. VehicleForm blocks rapid triple submission, shows 'Creating...', and refreshes on success", async () => {
    let resolveCreate!: (value: { success: true; vehicleId: string }) => void;
    mockCreateVehicle.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCreate = resolve;
        }),
    );

    const { container, unmount } = render(
      <VehicleForm
        organizationId="org-1"
        branches={[{ id: "branch-1", name: "Sydney CBD", city: "Sydney" }]}
        isAtLimit={false}
        editVehicle={null}
        editImages={[]}
      />,
    );

    try {
      fireEvent.change(container.querySelector('input[name="title"]')!, {
        target: { value: "2024 Toyota Camry Hybrid" },
      });
      fireEvent.change(container.querySelector('input[name="make"]')!, {
        target: { value: "Toyota" },
      });
      fireEvent.change(container.querySelector('input[name="model"]')!, {
        target: { value: "Camry" },
      });
      fireEvent.change(container.querySelector('input[name="pricePerDayAud"]')!, {
        target: { value: "79" },
      });

      const form = container.querySelector("#vehicle-form")!;
      const submitBtn = screen.getByRole("button", { name: /create vehicle/i }) as HTMLButtonElement;

      // Rapid 3x clicks / submits in the same burst before promise settles
      fireEvent.submit(form);
      fireEvent.submit(form);
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(mockCreateVehicle).toHaveBeenCalledTimes(1);
      });

      const creatingBtn = screen.getByRole("button", { name: /saving\.\.\./i }) as HTMLButtonElement;
      expect(creatingBtn.disabled).toBe(true);

      await act(async () => {
        resolveCreate({ success: true, vehicleId: "veh-new-1" });
      });

      await waitFor(() => {
        expect(mockRouterRefresh).toHaveBeenCalled();
      });
    } finally {
      unmount();
    }
  });

  it("3. EnquiryWidget blocks rapid triple submission during /api/leads flight and shows 'Submitting...'", async () => {
    let resolveFetch!: (res: Response) => void;
    global.fetch = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );

    const { container, unmount } = render(
      <EnquiryWidget
        vehicleId="169c031b-fa29-4f6f-b510-632b9b07d9c4"
        vendorId="8ac011c0-641d-49cd-be14-d1f4fd45da52"
        isLoggedIn={false}
        pricePerDay={100}
        vehicleTitle="Toyota RAV4 2024"
        vendorName="Apex Rentals"
        defaultCity="Sydney"
      />,
    );

    try {
      const dateInputs = container.querySelectorAll('input[type="date"]');
      fireEvent.change(dateInputs[0], { target: { value: "2027-01-10" } });
      fireEvent.change(dateInputs[1], { target: { value: "2027-01-12" } });
      fireEvent.change(screen.getByPlaceholderText(/e\.g\. Sarah Jenkins/i), {
        target: { value: "Alex Taylor" },
      });
      fireEvent.change(screen.getByPlaceholderText(/name@example\.com/i), {
        target: { value: "alex@example.com" },
      });
      fireEvent.change(screen.getByPlaceholderText(/0412 345 678/i), {
        target: { value: "0412 345 678" },
      });
      fireEvent.change(screen.getByPlaceholderText(/e\.g\. Melbourne/i), {
        target: { value: "Sydney" },
      });
      fireEvent.click(screen.getByRole("checkbox"));

      const form = container.querySelector("form")!;
      fireEvent.submit(form);
      fireEvent.submit(form);
      fireEvent.submit(form);

      await waitFor(() => {
        expect(global.fetch).toHaveBeenCalledTimes(1);
      });

      const submittingBtn = screen.getByRole("button", { name: /submitting\.\.\./i }) as HTMLButtonElement;
      expect(submittingBtn.disabled).toBe(true);

      await act(async () => {
        resolveFetch(
          new Response(JSON.stringify({ success: true, leadId: "lead-123" }), {
            status: 201,
            headers: { "Content-Type": "application/json" },
          }),
        );
      });

      await waitFor(() => {
        expect(screen.getByText(/booking request submitted!/i)).toBeDefined();
      });
    } finally {
      unmount();
    }
  });

  it("4. CreateVendorBranchModal blocks rapid double submission and calls createVendorAndBranchAction once", async () => {
    let resolveModalCreate!: (value: { success: true; message: string }) => void;
    mockCreateVendorAndBranchAction.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveModalCreate = resolve;
        }),
    );

    const { unmount } = render(
      <CreateVendorBranchModal
        plans={[{ code: "starter", name: "Starter", vehicleLimit: 5 }]}
      />,
    );

    try {
      fireEvent.click(screen.getByTestId("open-create-vendor-branch-modal"));

      fireEvent.change(screen.getByLabelText(/Vendor \/ Business Name/i), {
        target: { value: "Swift Hire Pty Ltd" },
      });
      fireEvent.change(screen.getByLabelText(/Billing Email/i), {
        target: { value: "ops@swifthire.com.au" },
      });
      fireEvent.change(screen.getByLabelText(/ABN \(11 Digits\)/i), {
        target: { value: "51824753556" },
      });
      fireEvent.change(screen.getByLabelText(/Branch Name/i), {
        target: { value: "Parramatta Hub" },
      });
      fireEvent.change(screen.getByLabelText(/City \/ Location/i), {
        target: { value: "Sydney" },
      });
      fireEvent.change(screen.getByLabelText(/Physical Street Address/i), {
        target: { value: "100 Church St, Parramatta NSW 2150" },
      });

      const submitBtn = screen.getByTestId("submit-create-vendor-branch-btn") as HTMLButtonElement;
      const form = submitBtn.closest("form")!;

      fireEvent.submit(form);
      fireEvent.submit(form);
      fireEvent.submit(form);

      await waitFor(() => {
        expect(mockCreateVendorAndBranchAction).toHaveBeenCalledTimes(1);
      });

      expect((screen.getByTestId("submit-create-vendor-branch-btn") as HTMLButtonElement).disabled).toBe(true);

      await act(async () => {
        resolveModalCreate({ success: true, message: "Created!" });
      });

      await waitFor(() => {
        expect(mockRouterRefresh).toHaveBeenCalled();
      });
    } finally {
      unmount();
    }
  });

  it("5. BranchForm blocks rapid double-submit and refreshes on creation", async () => {
    let resolveBranch!: (value: { error: null; success: true }) => void;
    mockCreateBranch.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveBranch = resolve;
        }),
    );

    const { container, unmount } = render(<BranchForm organizationId="org-1" />);
    try {
      fireEvent.change(container.querySelector('input[name="name"]')!, {
        target: { value: "Liverpool Branch" },
      });
      fireEvent.change(screen.getByPlaceholderText(/Search suburb/i), {
        target: { value: "Liverpool" },
      });
      fireEvent.change(container.querySelector('input[name="postcode"]')!, {
        target: { value: "2170" },
      });
      fireEvent.change(container.querySelector('input[name="address"]')!, {
        target: { value: "20 Macquarie St, Liverpool NSW 2170" },
      });

      const form = container.querySelector("form")!;
      fireEvent.submit(form);
      fireEvent.submit(form);

      await waitFor(() => {
        expect(mockCreateBranch).toHaveBeenCalledTimes(1);
      });

      await act(async () => {
        resolveBranch({ error: null, success: true });
      });

      await waitFor(() => {
        expect(mockRouterRefresh).toHaveBeenCalled();
      });
    } finally {
      unmount();
    }
  });

  it("6. Admin FAQ and Featured Placement pages use FormSubmitButton (zero unguarded submit buttons)", () => {
    const faqsSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/admin/faqs/page.tsx"),
      "utf8",
    );
    const featuredSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/admin/featured/page.tsx"),
      "utf8",
    );

    expect(faqsSrc).toContain("FormSubmitButton");
    expect(faqsSrc).not.toMatch(/<button\s+type="submit"/);

    expect(featuredSrc).toContain("FormSubmitButton");
    expect(featuredSrc).not.toMatch(/<button\s+type="submit"/);
  });
});
