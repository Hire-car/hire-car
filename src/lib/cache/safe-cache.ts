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
 * Safely invalidates a Next.js cache tag without throwing in non-Next test contexts.
 */
export function safeRevalidateTag(tag: string): void {
  try {
    const fn = (
      nextCache as unknown as {
        revalidateTag?: (tag: string, profile?: string) => void;
      }
    ).revalidateTag;
    if (typeof fn === "function") {
      fn(tag, "max");
    }
  } catch {
    // Ignore outside Next.js request/cache context (e.g. unit tests)
  }
}
