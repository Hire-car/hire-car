import Link from "next/link";
import { ArrowRight, Car, Truck, Sparkles, Compass } from "lucide-react";
import { categoryToSlug } from "@/lib/seo/categories";

export interface SuburbCategoryInventoryItem {
  category: string;
  count: number;
}

interface SuburbCategoryBannersProps {
  citySlug: string;
  suburbSlug: string;
  suburbName: string;
  categories: SuburbCategoryInventoryItem[];
}

const CATEGORY_BANNER_META: Record<
  string,
  {
    headline: (suburb: string) => string;
    subtitle: string;
    gradient: string;
    icon: "car" | "van" | "luxury" | "suv";
  }
> = {
  Sedan: {
    headline: (suburb) => `Car Hire in ${suburb}`,
    subtitle: "Comfortable everyday sedans and city-friendly cars from local operators.",
    gradient: "from-slate-900 via-slate-800 to-slate-900",
    icon: "car",
  },
  SUV: {
    headline: (suburb) => `SUV Hire in ${suburb}`,
    subtitle: "Spacious family SUVs and road-trip ready vehicles with direct booking.",
    gradient: "from-slate-900 via-blue-950 to-slate-900",
    icon: "suv",
  },
  Van: {
    headline: (suburb) => `Van Hire in ${suburb}`,
    subtitle: "Commercial cargo vans and moving vehicles with transparent daily rates.",
    gradient: "from-zinc-900 via-stone-800 to-zinc-900",
    icon: "van",
  },
  Luxury: {
    headline: (suburb) => `Luxury Car Hire in ${suburb}`,
    subtitle: "Prestige sedans, performance coupes, and executive rentals from verified fleets.",
    gradient: "from-slate-950 via-amber-950/90 to-slate-950",
    icon: "luxury",
  },
};

function CategoryIcon({ kind }: { kind: "car" | "van" | "luxury" | "suv" }) {
  switch (kind) {
    case "van":
      return <Truck className="h-5 w-5 text-orange-400" aria-hidden="true" />;
    case "luxury":
      return <Sparkles className="h-5 w-5 text-amber-300" aria-hidden="true" />;
    case "suv":
      return <Compass className="h-5 w-5 text-sky-300" aria-hidden="true" />;
    default:
      return <Car className="h-5 w-5 text-orange-400" aria-hidden="true" />;
  }
}

/**
 * Data-driven category discovery banners for suburb pages (e.g. Bankstown, Blacktown).
 * Only renders categories with real active inventory (`count > 0`) — never fabricates stock.
 */
export function SuburbCategoryBanners({
  citySlug,
  suburbSlug,
  suburbName,
  categories,
}: SuburbCategoryBannersProps) {
  const active = categories.filter((c) => c.count > 0);
  if (active.length === 0) return null;

  return (
    <section
      aria-label={`Browse vehicle categories in ${suburbName}`}
      className="mx-auto max-w-7xl px-4 pt-8 sm:px-6 lg:px-8"
    >
      <div className="mb-4 flex items-end justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-950">
            Browse by Vehicle Category in {suburbName}
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Active categories backed by live fleet availability
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {active.map((item) => {
          const catSlug = categoryToSlug(item.category);
          const meta = CATEGORY_BANNER_META[item.category] ?? {
            headline: (s: string) => `${item.category} Hire in ${s}`,
            subtitle: `Compare verified ${item.category.toLowerCase()} listings near ${suburbName}.`,
            gradient: "from-slate-900 via-slate-800 to-slate-900",
            icon: "car" as const,
          };

          return (
            <Link
              key={item.category}
              href={`/locations/${citySlug}/suburbs/${suburbSlug}/${catSlug}`}
              className={`group relative overflow-hidden rounded-2xl bg-gradient-to-br ${meta.gradient} p-5 text-white shadow-sm ring-1 ring-white/10 transition-all hover:-translate-y-0.5 hover:shadow-md`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 border border-white/15">
                  <CategoryIcon kind={meta.icon} />
                </span>
                <span className="rounded-full bg-white/10 border border-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-white/90">
                  {item.count} available
                </span>
              </div>
              <h3 className="mt-4 text-base font-extrabold tracking-tight text-white">
                {meta.headline(suburbName)}
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-300 line-clamp-2">
                {meta.subtitle}
              </p>
              <span className="mt-4 inline-flex items-center gap-1 text-xs font-bold text-orange-300 group-hover:text-orange-200">
                Explore {item.category}s
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
