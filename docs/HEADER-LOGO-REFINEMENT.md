# Header Logo Size Refinement

- **Branch:** `fix/header-logo-size-refinement`
- **Modified Component:** `src/components/site-header.tsx` (plus updated size assertion in `src/__tests__/final-polish-logo-cards-listing.test.tsx`)
- **Asset Preserved:** `/LOGO-mark.png` (`1353×398`, `3.40:1` lossless-trimmed mark, `unoptimized`, `object-contain object-left`); `public/LOGO.png` untouched.

## Design Rationale

Following PR #38's trim and class-precedence fix, the desktop header mark (`152×44`) slightly overpowered the 73px navbar's vertical rhythm relative to the navigation links and primary CTA. Dialing the rendered mark down by ~9% across breakpoints (`140×40` desktop, `128×37` tablet, `110×32` mobile) aligns its optical weight with the nav links and right-hand action pills—matching modern SaaS benchmarks like Stripe, Airbnb, Turo, and Linear—while keeping the navbar height unchanged (73px desktop, 65px mobile), preserving crisp raster detail on the `1353×398` source mark, and eliminating crowding across all viewports.

## Before / After Viewport Measurements (`getBoundingClientRect()`)

| Viewport | Breakpoint | Before Logo (px) | After Logo (px) | Navbar Height (px) | `scrollWidth <= innerWidth` | Single-Line Nav (≥768px) |
|---|---|---|---|---|---|---|
| `320×568` | Mobile (default) | `116×34` | **`110×32`** | `65` | PASS (`312 <= 320`) | N/A (mobile menu) |
| `375×812` | Mobile (default) | `116×34` | **`110×32`** | `65` | PASS (`367 <= 375`) | N/A (mobile menu) |
| `390×844` | Mobile (default) | `116×34` | **`110×32`** | `65` | PASS (`382 <= 390`) | N/A (mobile menu) |
| `430×932` | Mobile (default) | `116×34` | **`110×32`** | `65` | PASS (`422 <= 430`) | N/A (mobile menu) |
| `768×900` | Tablet (`sm`) | `136×40` | **`128×37`** | `85` | PASS (`760 <= 768`) | PASS (7 items aligned) |
| `1024×800` | Desktop (`lg`) | `152×44` | **`140×40`** | `85` | PASS (`1016 <= 1024`) | PASS |
| `1440×900` | Desktop (`lg`) | `152×44` | **`140×40`** | `73` | PASS (`1432 <= 1440`) | PASS |
| `1920×1080` | Desktop (`lg`) | `152×44` | **`140×40`** | `73` | PASS (`1912 <= 1920`) | PASS |

## QA Gate Results

- `npx tsc --noEmit`: 0 errors
- `npx eslint src/components/site-header.tsx src/__tests__/final-polish-logo-cards-listing.test.tsx`: 0 errors
- `npx vitest run --maxWorkers=2`: 89 test files / 683 tests passed
- `npm run build`: exit 0
