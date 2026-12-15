/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, afterEach, afterAll } from "vitest";
import { render, cleanup } from "@testing-library/react";
import fs from "fs";
import path from "path";
import { VehicleCard } from "@/components/vehicle-card";
import { ImageGallery } from "@/components/image-gallery";
import customImageLoader from "@/lib/image-loader";
import type { Vehicle } from "@/lib/types";

// Base vehicle fixture
const mockVehicle: Vehicle = {
  id: "veh-test-uuid-001",
  slug: "toyota-hiace-2022-tas-rental",
  title: "2022 Toyota Hiace Commuter 12-Seater",
  make: "Toyota",
  model: "Hiace",
  year: 2022,
  seats: 12,
  fuel: "Diesel",
  transmission: "Automatic",
  category: "Van",
  pricePerDayAud: 145,
  city: "Hobart",
  state: "TAS",
  imageUrl: "https://xyzcompany.supabase.co/storage/v1/object/public/vehicle-images/org-123/hiace-portrait.jpg",
  vendorName: "TAS Car Rental",
  vendorSlug: "tas-car-rental",
  branchName: "Hobart Airport Branch",
  verified: true,
  imageCount: 7,
};

describe("Global Vehicle Image System — Full-Image Display & Regression Protection", () => {
  afterEach(() => {
    cleanup();
  });

  afterAll(async () => {
    cleanup();
    await new Promise((resolve) => setTimeout(resolve, 10));
  });

  describe("1. VehicleCard Shared Display Policy", () => {
    it("renders vehicle hero image with object-contain and never object-cover", () => {
      const { container, unmount } = render(<VehicleCard vehicle={mockVehicle} />);
      try {
        const img = container.querySelector("img[alt='2022 Toyota Hiace Commuter 12-Seater']");
        expect(img).not.toBeNull();
        const className = img?.getAttribute("class") || "";

        // MUST use object-contain to display full photograph
        expect(className).toContain("object-contain");
        // MUST NOT use object-cover which crops portrait/square vehicle images
        expect(className).not.toContain("object-cover");
        // MUST NOT use hover zoom on the image that causes clipping
        expect(className).not.toContain("group-hover:scale");
      } finally {
        unmount();
      }
    });

    it("renders compact vehicle card variant with object-contain and never object-cover", () => {
      const { container, unmount } = render(<VehicleCard vehicle={mockVehicle} variant="compact" />);
      try {
        const img = container.querySelector("img[alt='2022 Toyota Hiace Commuter 12-Seater']");
        expect(img).not.toBeNull();
        const className = img?.getAttribute("class") || "";

        expect(className).toContain("object-contain");
        expect(className).not.toContain("object-cover");
        expect(className).not.toContain("group-hover:scale");
      } finally {
        unmount();
      }
    });

    it("renders clean white product card containment container behind contained vehicle image", () => {
      const { container, unmount } = render(<VehicleCard vehicle={mockVehicle} />);
      try {
        const innerBox = container.querySelector(".bg-white.overflow-hidden");
        expect(innerBox).not.toBeNull();
        const img = container.querySelector("img[alt='2022 Toyota Hiace Commuter 12-Seater']");
        expect(img?.getAttribute("class")).toContain("object-contain");
      } finally {
        unmount();
      }
    });

    it("renders favourite heart button without interfering with vehicle photo containment", () => {
      const { container, unmount } = render(<VehicleCard vehicle={mockVehicle} />);
      try {
        const heartBtn = container.querySelector("button[aria-label='Save vehicle']");
        expect(heartBtn).not.toBeNull();
        const img = container.querySelector("img[alt='2022 Toyota Hiace Commuter 12-Seater']");
        expect(img?.getAttribute("class")).toContain("object-contain");
      } finally {
        unmount();
      }
    });
  });

  describe("2. ImageGallery Detail Page Shared Display Policy", () => {
    const galleryImages = [
      {
        id: "img-1",
        url: "https://xyzcompany.supabase.co/storage/v1/object/public/vehicle-images/org-123/hiace-front-portrait.jpg",
        alt_text: "Toyota Hiace Front View (Portrait 3:4)",
      },
      {
        id: "img-2",
        url: "https://xyzcompany.supabase.co/storage/v1/object/public/vehicle-images/org-123/hiace-side-landscape.jpg",
        alt_text: "Toyota Hiace Side View (Landscape 16:9)",
      },
      {
        id: "img-3",
        url: "https://xyzcompany.supabase.co/storage/v1/object/public/vehicle-images/org-123/hiace-interior-square.jpg",
        alt_text: "Toyota Hiace Interior (Square 1:1)",
      },
    ];

    it("renders main gallery image with object-contain and never object-cover", () => {
      const { container, unmount } = render(<ImageGallery images={galleryImages} vehicleId={mockVehicle.id} />);
      try {
        const mainImg = container.querySelector("img[alt='Toyota Hiace Front View (Portrait 3:4)']");
        expect(mainImg).not.toBeNull();
        const className = mainImg?.getAttribute("class") || "";

        expect(className).toContain("object-contain");
        expect(className).not.toContain("object-cover");
      } finally {
        unmount();
      }
    });

    it("renders thumbnail images with object-contain to avoid cropping in thumbnail strip", () => {
      const { container, unmount } = render(<ImageGallery images={galleryImages} vehicleId={mockVehicle.id} />);
      try {
        const thumbnails = container.querySelectorAll(".hidden.md\\:flex button img");
        expect(thumbnails.length).toBe(galleryImages.length);

        thumbnails.forEach((thumb) => {
          const className = thumb.getAttribute("class") || "";
          expect(className).toContain("object-contain");
          expect(className).not.toContain("object-cover");
        });
      } finally {
        unmount();
      }
    });
  });

  describe("3. Supabase Storage Image Loader & Transformation Policy", () => {
    it("serves direct Supabase public object URLs by default so Free-tier anon visitors do not hit 403 transform endpoints", () => {
      const prev = process.env.NEXT_PUBLIC_SUPABASE_IMAGE_TRANSFORMATIONS;
      delete process.env.NEXT_PUBLIC_SUPABASE_IMAGE_TRANSFORMATIONS;
      try {
        const rawSupabaseUrl =
          "https://xyzcompany.supabase.co/storage/v1/object/public/vehicle-images/org-123/hiace-portrait.jpg";
        const resolvedUrl = customImageLoader({
          src: rawSupabaseUrl,
          width: 820,
          quality: 80,
        });

        expect(resolvedUrl).toBe(rawSupabaseUrl);
        expect(resolvedUrl).toContain("/storage/v1/object/public/vehicle-images/org-123/hiace-portrait.jpg");
      } finally {
        if (prev !== undefined) {
          process.env.NEXT_PUBLIC_SUPABASE_IMAGE_TRANSFORMATIONS = prev;
        }
      }
    });

    it("rewrites Supabase Storage URLs with resize=contain and never resize=cover when transformations are enabled", () => {
      const prev = process.env.NEXT_PUBLIC_SUPABASE_IMAGE_TRANSFORMATIONS;
      process.env.NEXT_PUBLIC_SUPABASE_IMAGE_TRANSFORMATIONS = "true";
      try {
        const rawSupabaseUrl =
          "https://xyzcompany.supabase.co/storage/v1/object/public/vehicle-images/org-123/hiace-portrait.jpg";
        const transformedUrl = customImageLoader({
          src: rawSupabaseUrl,
          width: 820,
          quality: 80,
        });

        expect(transformedUrl).toContain("/storage/v1/render/image/public/vehicle-images/org-123/hiace-portrait.jpg");
        expect(transformedUrl).toContain("width=820");
        expect(transformedUrl).toContain("resize=contain");
        // MUST NOT contain resize=cover
        expect(transformedUrl).not.toContain("resize=cover");
        expect(transformedUrl).toContain("quality=80");
      } finally {
        if (prev === undefined) {
          delete process.env.NEXT_PUBLIC_SUPABASE_IMAGE_TRANSFORMATIONS;
        } else {
          process.env.NEXT_PUBLIC_SUPABASE_IMAGE_TRANSFORMATIONS = prev;
        }
      }
    });

    it("bypasses rewriting for signed and authenticated Supabase storage URLs", () => {
      const signedUrl =
        "https://xyzcompany.supabase.co/storage/v1/object/sign/vehicle-images/temp-123.jpg?token=valid_hmac_token";
      expect(customImageLoader({ src: signedUrl, width: 640 })).toBe(signedUrl);

      const authUrl =
        "https://xyzcompany.supabase.co/storage/v1/object/authenticated/vehicle-images/temp-123.jpg";
      expect(customImageLoader({ src: authUrl, width: 640 })).toBe(authUrl);
    });

    it("bypasses rewriting for blob and data URLs during preview", () => {
      const blobUrl = "blob:http://localhost:3000/1234-5678-uuid";
      expect(customImageLoader({ src: blobUrl, width: 640 })).toBe(blobUrl);

      const dataUrl = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
      expect(customImageLoader({ src: dataUrl, width: 640 })).toBe(dataUrl);
    });

    it("optimizes Unsplash stock images with aspect-preserving parameters", () => {
      const unsplashUrl =
        "https://images.unsplash.com/photo-1549399542-7e3f8b79c341?auto=format&fit=crop";
      const transformed = customImageLoader({ src: unsplashUrl, width: 1080 });
      expect(transformed).toContain("w=1080");
      expect(transformed).toContain("auto=format%2Ccompress");
    });
  });

  describe("4. Multi-Orientation Synthetic Fixture Tests", () => {
    const orientations = [
      { name: "Portrait 3:4", url: "https://example.com/vehicles/van-portrait-3-4.jpg" },
      { name: "Landscape 16:9", url: "https://example.com/vehicles/sedan-landscape-16-9.jpg" },
      { name: "Landscape 4:3", url: "https://example.com/vehicles/suv-landscape-4-3.jpg" },
      { name: "Square 1:1", url: "https://example.com/vehicles/hatchback-square-1-1.jpg" },
      { name: "Tall Portrait 9:16", url: "https://example.com/vehicles/truck-tall-portrait.jpg" },
      { name: "Wide Panorama 21:9", url: "https://example.com/vehicles/wagon-panorama.jpg" },
    ];

    orientations.forEach(({ name, url }) => {
      it(`VehicleCard displays ${name} photograph with full image containment`, () => {
        const testVehicle = { ...mockVehicle, id: `test-${name}`, imageUrl: url };
        const { container, unmount } = render(<VehicleCard vehicle={testVehicle} />);
        try {
          const img = container.querySelector(`img[alt='${testVehicle.title}']`);
          expect(img).not.toBeNull();
          const className = img?.getAttribute("class") || "";

          expect(className).toContain("object-contain");
          expect(className).not.toContain("object-cover");
        } finally {
          unmount();
        }
      });
    });
  });

  describe("5. List Variant Full-Image Containment Check", () => {
    it("list variant renders vehicle image with object-contain and never object-cover", () => {
      const { container, unmount } = render(<VehicleCard vehicle={mockVehicle} variant="list" />);
      try {
        const img = container.querySelector("img[alt='2022 Toyota Hiace Commuter 12-Seater']");
        expect(img).not.toBeNull();
        const className = img?.getAttribute("class") || "";
        expect(className).toContain("object-contain");
        expect(className).not.toContain("object-cover");
      } finally {
        unmount();
      }
    });
  });

  describe("6. Static Guard — Full-Image Containment Policy Enforcement", () => {
    const rootDir = path.resolve(__dirname, "../..");

    it("ensures src/components/vehicle-card.tsx never uses object-cover or hover-scale on vehicle photos", () => {
      const cardSource = fs.readFileSync(path.join(rootDir, "src/components/vehicle-card.tsx"), "utf-8");
      
      // Hero image and compact image must use object-contain
      expect(cardSource).toContain("object-contain object-center");

      // The only allowed object-cover in vehicle-card is on the vendorLogoUrl avatar (rounded-full)
      const nonLogoLines = cardSource
        .split("\n")
        .filter((line) => !line.includes("vendorLogoUrl") && !line.includes("rounded-full"));

      nonLogoLines.forEach((line) => {
        expect(line).not.toContain("object-cover");
        expect(line).not.toContain("group-hover:scale");
      });
    });

    it("ensures src/lib/image-loader.ts enforces resize=contain and bans resize=cover", () => {
      const loaderSource = fs.readFileSync(path.join(rootDir, "src/lib/image-loader.ts"), "utf-8");
      
      expect(loaderSource).toContain('url.searchParams.set("resize", "contain")');
      expect(loaderSource).not.toContain('resize=cover');
      expect(loaderSource).not.toContain('"resize", "cover"');
      expect(loaderSource).not.toContain("'resize', 'cover'");
    });

    it("ensures src/components/image-gallery.tsx never uses object-cover for main, thumbnail, or modal images", () => {
      const gallerySource = fs.readFileSync(path.join(rootDir, "src/components/image-gallery.tsx"), "utf-8");
      
      // Foreground vehicle images must not use object-cover
      const allLines = gallerySource
        .split("\n");

      allLines.forEach((line) => {
        expect(line).not.toContain("object-cover");
      });
      expect(gallerySource).toContain("object-contain object-center");
      expect(gallerySource).toContain('className="object-contain object-center p-0.5"');
      expect(gallerySource).toContain('className="object-contain"');
    });

    it("ensures src/app/vendor/vehicles/vehicle-form.tsx uses object-contain on photo previews", () => {
      const formSource = fs.readFileSync(path.join(rootDir, "src/app/vendor/vehicles/vehicle-form.tsx"), "utf-8");
      
      expect(formSource).toContain('className="object-contain p-1"');
      expect(formSource).not.toContain('className="object-cover');
    });
  });
});
