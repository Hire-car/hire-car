/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, afterEach, afterAll } from "vitest";
import { render, cleanup, fireEvent } from "@testing-library/react";
import fs from "fs";
import path from "path";
import { VehicleCard } from "@/components/vehicle-card";
import { VehicleImage, sanitizeVehicleImageClassName } from "@/components/vehicle-image";
import { ImageGallery } from "@/components/image-gallery";
import { ImageWithFallback } from "@/components/image-with-fallback";
import customImageLoader from "@/lib/image-loader";
import {
  buildStorageUrl,
  getVehicleImages,
  normalizeVehicleImageUrl,
  resolveGalleryImages,
  resolveVehicleImage,
  sortVehicleImages,
} from "@/lib/image-utils";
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
      expect(transformed).toContain("fit=max");
      expect(transformed).not.toContain("fit=crop");
    });

    it("normalizes pre-transformed Supabase render URLs safely when transformations are disabled or enabled", () => {
      const staleRenderUrl =
        "https://xyzcompany.supabase.co/storage/v1/render/image/public/vehicle-images/org-123/sedan.jpg?width=400&height=250&resize=cover";
      const prev = process.env.NEXT_PUBLIC_SUPABASE_IMAGE_TRANSFORMATIONS;
      try {
        delete process.env.NEXT_PUBLIC_SUPABASE_IMAGE_TRANSFORMATIONS;
        const freeTierNormalized = customImageLoader({ src: staleRenderUrl, width: 800 });
        expect(freeTierNormalized).toBe(
          "https://xyzcompany.supabase.co/storage/v1/object/public/vehicle-images/org-123/sedan.jpg",
        );

        process.env.NEXT_PUBLIC_SUPABASE_IMAGE_TRANSFORMATIONS = "true";
        const proNormalized = customImageLoader({ src: staleRenderUrl, width: 800, quality: 80 });
        expect(proNormalized).toContain("/storage/v1/render/image/public/vehicle-images/org-123/sedan.jpg");
        expect(proNormalized).toContain("width=800");
        expect(proNormalized).toContain("resize=contain");
        expect(proNormalized).toContain("quality=80");
        expect(proNormalized).not.toContain("resize=cover");
      } finally {
        if (prev === undefined) {
          delete process.env.NEXT_PUBLIC_SUPABASE_IMAGE_TRANSFORMATIONS;
        } else {
          process.env.NEXT_PUBLIC_SUPABASE_IMAGE_TRANSFORMATIONS = prev;
        }
      }
    });

    it("replaces non-contain resize/fit query parameters on generic external image URLs", () => {
      const cdnUrl = "https://cdn.example.com/cars/camry.jpg?resize=cover&fit=cover";
      const transformed = customImageLoader({ src: cdnUrl, width: 640 });
      expect(transformed).toContain("resize=contain");
      expect(transformed).toContain("fit=contain");
      expect(transformed).toContain("w=640");
      expect(transformed).not.toContain("resize=cover");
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

    it("enforces unified VehicleImage containment across admin and vendor fleet surfaces while preserving LocationCard cover crop", () => {
      const sanitized = sanitizeVehicleImageClassName("object-cover group-hover:scale-105 p-2");
      expect(sanitized).toContain("object-contain");
      expect(sanitized).toContain("object-center");
      expect(sanitized).toContain("p-2");
      expect(sanitized).not.toContain("object-cover");
      expect(sanitized).not.toContain("group-hover:scale-105");

      const { container, unmount } = render(
        <VehicleImage
          src="https://xyzcompany.supabase.co/storage/v1/object/public/vehicle-images/org-123/sedan.jpg"
          alt="2024 Toyota Camry"
          fill
          className="object-cover p-1"
        />,
      );
      try {
        const renderedImg = container.querySelector("img[alt='2024 Toyota Camry']");
        expect(renderedImg?.getAttribute("class")).toContain("object-contain");
        expect(renderedImg?.getAttribute("class")).toContain("object-center");
        expect(renderedImg?.getAttribute("class")).not.toContain("object-cover");
      } finally {
        unmount();
      }

      // Compact variant aligns with unified full-bleed white aspect-[7/5] card framing
      const compactRender = render(<VehicleCard vehicle={mockVehicle} variant="compact" />);
      try {
        expect(compactRender.container.querySelector(".aspect-\\[7\\/5\\]")).not.toBeNull();
      } finally {
        compactRender.unmount();
      }

      // normalizeVehicleImageUrl & buildStorageUrl sanitize stale render URLs, cover params, and empty paths
      expect(
        normalizeVehicleImageUrl(
          "https://xyzcompany.supabase.co/storage/v1/render/image/public/vehicle-images/org-1/a.jpg?resize=cover",
        ),
      ).toBe("https://xyzcompany.supabase.co/storage/v1/object/public/vehicle-images/org-1/a.jpg");
      expect(
        normalizeVehicleImageUrl(
          "https://xyzcompany.supabase.co/storage/v1/object/public/vehicle-images/org-1/a.jpg?width=400&resize=cover",
        ),
      ).toBe("https://xyzcompany.supabase.co/storage/v1/object/public/vehicle-images/org-1/a.jpg");
      expect(
        normalizeVehicleImageUrl(
          "https://cdn.example.com/cars/c200.jpg?resize=cover&fit=crop&crop=entropy",
        ),
      ).toBe("https://cdn.example.com/cars/c200.jpg?resize=contain&fit=contain");
      expect(
        customImageLoader({
          src: "https://xyzcompany.supabase.co/storage/v1/object/public/vehicle-images/org-1/a.jpg?width=400&resize=cover",
          width: 640,
        }),
      ).toBe("https://xyzcompany.supabase.co/storage/v1/object/public/vehicle-images/org-1/a.jpg");
      expect(
        buildStorageUrl("https://xyzcompany.supabase.co", {
          storage_path: "",
          approved: true,
          sort_order: 0,
        }),
      ).toBe("/vehicle-placeholder.jpg");

      // Admin listings table, admin vendor fleet manager, and vendor vehicles page use VehicleImage + bg-white
      const adminFiles = [
        "src/app/admin/listings/listings-table.tsx",
        "src/components/admin/vendor-fleet-manager.tsx",
        "src/app/vendor/vehicles/page.tsx",
      ];
      adminFiles.forEach((relPath) => {
        const src = fs.readFileSync(path.join(rootDir, relPath), "utf-8");
        expect(src).toContain("<VehicleImage");
        expect(src).toContain("bg-white");
        expect(src).not.toContain("object-cover");
      });

      // Intentionally cropped non-vehicle LocationCard preserves object-cover
      const locationCardSrc = fs.readFileSync(
        path.join(rootDir, "src/components/location-card.tsx"),
        "utf-8",
      );
      expect(locationCardSrc).toContain("object-cover");

      // Typesense search adapter normalizes indexed primary_image_url, uses buildStorageUrl, and sets imageCount fallback >= 1
      const typesenseSrc = fs.readFileSync(
        path.join(rootDir, "src/lib/search/typesense.ts"),
        "utf-8",
      );
      expect(typesenseSrc).toContain("primary_image_url: normalizeVehicleImageUrl(document.primary_image_url)");
      expect(typesenseSrc).toContain("buildStorageUrl(supabaseUrl, bestImage)");
      expect(typesenseSrc).toContain("imageCount: (doc.image_count as number) || 1");
    });

    it("prevents Service Worker from serving stale pre-fix object-cover HTML across deploys", () => {
      const swSource = fs.readFileSync(path.join(rootDir, "public/sw.js"), "utf-8");
      expect(swSource).not.toContain("const VERSION = 'v4'");
      expect(swSource).toContain("if (url.pathname === '/sw.js') return;");
      const navMatch = swSource.match(/if \(request\.mode === 'navigate'\) \{[\s\S]*?\n  \}/);
      expect(navMatch?.[0]).toContain("networkFirst(request, PAGE_CACHE)");
      expect(navMatch?.[0]).not.toContain("staleWhileRevalidate");

      const nextConfigSource = fs.readFileSync(path.join(rootDir, "next.config.ts"), "utf-8");
      expect(nextConfigSource).toContain('source: "/sw.js"');
      expect(nextConfigSource).toContain("no-cache, no-store, must-revalidate");

      const layoutSource = fs.readFileSync(path.join(rootDir, "src/app/layout.tsx"), "utf-8");
      expect(layoutSource).toContain("updateViaCache: 'none'");
    });

    it("enforces full-bleed white aspect-[7/5] frame with zero inner padding, clean white placeholder, and pill/title truncation across all VehicleCard variants", () => {
      const cardSource = fs.readFileSync(path.join(rootDir, "src/components/vehicle-card.tsx"), "utf-8");
      expect(cardSource).toContain("shrink-0");
      expect(cardSource).toContain("aspect-[7/5]");
      expect(cardSource).toContain("normalizeVehicleImageUrl(vehicle.imageUrl");
      expect(cardSource).not.toContain("aspect-[16/10]");
      expect(cardSource).not.toContain("p-2.5 sm:p-3");

      const variants: Array<"default" | "grid" | "featured" | "list" | "compact"> = [
        "default",
        "grid",
        "featured",
        "list",
        "compact",
      ];
      variants.forEach((variant) => {
        const { container, unmount } = render(<VehicleCard vehicle={mockVehicle} variant={variant} />);
        try {
          const frame = container.querySelector(".aspect-\\[7\\/5\\]");
          expect(frame).not.toBeNull();
          expect(frame?.className).toContain("bg-white");
          expect(frame?.className).not.toMatch(/\bp-[0-9]/);
          expect(frame?.className).not.toContain("bg-slate-100");
        } finally {
          unmount();
        }
      });

      const staleVehicle: Vehicle = {
        ...mockVehicle,
        imageUrl: "https://xyz.supabase.co/storage/v1/render/image/public/vehicle-images/suv.jpg?width=800&resize=cover",
      };
      const staleRender = render(<VehicleCard vehicle={staleVehicle} />);
      const img = staleRender.container.querySelector("img");
      expect(img).not.toBeNull();
      expect(img?.getAttribute("src")).toBe("https://xyz.supabase.co/storage/v1/object/public/vehicle-images/suv.jpg");
      expect(img?.className).not.toMatch(/\bp-[0-9]/);

      const weeklyMissingSpan = staleRender.container.querySelector('[data-testid="weekly-rate-missing"] span');
      expect(weeklyMissingSpan?.className).toContain("truncate");

      // Missing/placeholder images render clean white SVG silhouette instead of grey slab JPEG
      const emptyRender = render(<VehicleCard vehicle={{ ...mockVehicle, imageUrl: "   " }} />);
      expect(emptyRender.container.querySelector("img")).toBeNull();
      const whitePlaceholder = emptyRender.container.querySelector(
        `[role="img"][aria-label="${mockVehicle.title}"]`,
      );
      expect(whitePlaceholder).not.toBeNull();
      expect(whitePlaceholder?.className).toContain("bg-white");
      expect(whitePlaceholder?.className).not.toContain("bg-slate-100");
      expect(whitePlaceholder?.querySelector("svg")).not.toBeNull();

      const explicitPlaceholderRender = render(
        <VehicleCard vehicle={{ ...mockVehicle, imageUrl: "/vehicle-placeholder.jpg" }} />,
      );
      expect(explicitPlaceholderRender.container.querySelector("img")).toBeNull();
      const explicitFallback = explicitPlaceholderRender.container.querySelector(
        `[role="img"][aria-label="${mockVehicle.title}"]`,
      );
      expect(explicitFallback?.className).toContain("bg-white");
    });

    it("renders ImageWithFallback placeholder on empty src and resets errored state when src changes", () => {
      const emptyResult = render(<ImageWithFallback src="   " alt="2023 Hyundai i30" fill />);
      expect(emptyResult.container.querySelector("img")).toBeNull();
      const emptyFallback = emptyResult.container.querySelector('[role="img"][aria-label="2023 Hyundai i30"]');
      expect(emptyFallback).not.toBeNull();
      expect(emptyFallback?.className).toContain("bg-white");
      expect(emptyFallback?.className).not.toContain("bg-slate-100");

      const errorResult = render(
        <ImageWithFallback
          src="https://example.com/broken-car.jpg"
          alt="Broken Car Photo"
          fill
          className="object-contain object-center"
        />,
      );
      const img = errorResult.container.querySelector("img");
      expect(img).not.toBeNull();
      fireEvent.error(img!);
      expect(errorResult.container.querySelector('[role="img"][aria-label="Broken Car Photo"]')).not.toBeNull();

      errorResult.rerender(
        <ImageWithFallback
          src="https://example.com/recovered-car.jpg"
          alt="Recovered Car Photo"
          fill
          className="object-contain object-center"
        />,
      );
      expect(errorResult.container.querySelector("img")?.getAttribute("src")).toContain("recovered-car.jpg");
    });

    it("falls back safely in ImageGallery thumbnails on image error", () => {
      const { container } = render(
        <ImageGallery
          images={[
            { id: "1", url: "https://example.com/front.jpg", alt_text: "Front angle" },
            { id: "2", url: "https://example.com/broken-thumb.jpg", alt_text: "Interior angle" },
          ]}
        />,
      );
      const imgs = container.querySelectorAll("img");
      expect(imgs.length).toBeGreaterThanOrEqual(2);
      const thumbImg = Array.from(imgs).find((el) => el.getAttribute("alt")?.includes("Interior angle"));
      expect(thumbImg).toBeDefined();
      fireEvent.error(thumbImg!);
      expect(container.querySelector('[role="img"][aria-label="Interior angle"]')).not.toBeNull();
    });

    it("deterministically sorts vehicle images by sort_order then storage_path and normalizes custom URLs", () => {
      const unsorted = [
        { id: "b", storage_path: "z-front.jpg", approved: true, sort_order: 0, alt_text: "Z Front" },
        { id: "a", storage_path: "a-hero.jpg", approved: true, sort_order: 0, alt_text: "A Hero" },
        { id: "c", storage_path: "b-rear.jpg", approved: true, sort_order: 1, alt_text: "B Rear" },
      ];
      expect(sortVehicleImages(unsorted).map((i) => i.id)).toEqual(["a", "b", "c"]);
      expect(resolveVehicleImage("https://demo.supabase.co", unsorted)).toBe(
        "https://demo.supabase.co/storage/v1/object/public/vehicle-images/a-hero.jpg",
      );
      expect(resolveGalleryImages("https://demo.supabase.co", unsorted, "Test Car").map((i) => i.id)).toEqual([
        "a",
        "b",
        "c",
      ]);

      const custom = getVehicleImages({
        title: "Demo SUV",
        featuredImage: "https://images.unsplash.com/photo-123?auto=format&fit=crop&crop=entropy&w=1200",
      });
      expect(custom[0]?.url).toContain("fit=max");
      expect(custom[0]?.url).not.toContain("fit=crop");
      expect(custom[0]?.url).not.toContain("crop=");
    });
  });
});
