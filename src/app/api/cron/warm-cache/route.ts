import { NextResponse } from "next/server";
import { getIndexableSitemapUrls } from "@/lib/seo/discovery";
import { SEO_BASE_URL } from "@/lib/seo/constants";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // 60 seconds

export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    const { cityUrls, categoryUrls, cityCategoryUrls } = await getIndexableSitemapUrls();
    
    // Select top priority pages to warm smoothly without concurrency bursts
    const urlsToWarm = [
      "/",
      ...cityUrls.slice(0, 5),
      ...categoryUrls.slice(0, 4),
      ...cityCategoryUrls.slice(0, 5),
    ];

    // Warm sequentially to eliminate concurrent serverless spikes and smooth out CPU usage
    let successCount = 0;
    for (const path of urlsToWarm) {
      try {
        const res = await fetch(`${SEO_BASE_URL}${path}`, {
          method: "GET",
          headers: { "User-Agent": "HireCar-CacheWarmer/1.0" },
        });
        if (res.ok) successCount++;
      } catch {
        // Continue gracefully on network hiccups
      }
    }

    return NextResponse.json({
      success: true,
      message: `Successfully warmed ${successCount} out of ${urlsToWarm.length} top priority pages.`,
    });
  } catch (error) {
    console.error("Cache warming failed:", error);
    return NextResponse.json({ success: false, error: "Internal Server Error" }, { status: 500 });
  }
}
