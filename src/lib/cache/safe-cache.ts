import * as nextCache from "next/cache";

/**
 * Wraps Next.js `unstable_cache` safely so server data helpers benefit from
 * cross-request Data Cache in Next.js runtimes while transparently executing
 * uncached in Vitest/unit-test environments where Next cache internals or partial
 * `next/cache` mocks do not provide `unstable_cache`.
 */
export function safeUnstableCache<TArgs extends unknown[], TResult>(
  fn: (...args: TArgs) => Promise<TResult>,
  keyParts: string[],
  options: { revalidate?: number | false; tags?: string[] },
): (...args: TArgs) => Promise<TResult> {
  return async (...args: TArgs): Promise<TResult> => {
    // Bypass cross-request Data Cache inside Vitest so tests evaluate live mocks
    // without tripping partial `vi.mock("next/cache")` module Proxy traps.
    if (process.env.VITEST) {
      return fn(...args);
    }

    try {
      const cacheFn = (
        nextCache as unknown as {
          unstable_cache?: (
            cb: (...a: TArgs) => Promise<TResult>,
            keys?: string[],
            opts?: { revalidate?: number | false; tags?: string[] },
          ) => (...a: TArgs) => Promise<TResult>;
        }
      ).unstable_cache;

      if (typeof cacheFn !== "function") {
        return fn(...args);
      }

      const cached = cacheFn(fn, keyParts, options);
      return await cached(...args);
    } catch {
      return fn(...args);
    }
  };
}

/**
 * Invalidates a Next.js 16 cache tag without triggering the deprecated
 * single-argument `revalidateTag(tag)` signature:
 * 1. Calls `updateTag(tag)` inside Server Actions for immediate read-your-own-writes expiration.
 * 2. Calls `revalidateTag(tag, "max")` with the required profile argument.
 */
export function safeInvalidateTag(tag: string): void {
  try {
    const updateFn = (
      nextCache as unknown as {
        updateTag?: (tag: string) => void;
      }
    ).updateTag;
    if (typeof updateFn === "function") {
      updateFn(tag);
    }
  } catch {
    // `updateTag` only runs inside Server Actions; ignore in Route Handlers/tests
  }

  try {
    const revalidateFn = (
      nextCache as unknown as {
        revalidateTag?: (tag: string, profile: string) => void;
      }
    ).revalidateTag;
    if (typeof revalidateFn === "function") {
      revalidateFn(tag, "max");
    }
  } catch {
    // Ignore outside Next.js request/cache context (e.g. unit tests)
  }
}

/**
 * Alias for `safeInvalidateTag` kept for existing admin/server action callers.
 */
export function safeRevalidateTag(tag: string): void {
  safeInvalidateTag(tag);
}
