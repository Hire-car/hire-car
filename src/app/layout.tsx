import type { Metadata, Viewport } from "next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { Analytics } from "@vercel/analytics/next";
import { Inter } from "next/font/google";
import Script from "next/script";
import "./globals.css";
import { Toaster } from "sonner";
import { WhatsAppFloat } from "@/components/whatsapp-float";
import { MobileStateProvider } from "@/components/mobile-state-provider";
import { MobileAnimationProvider } from "@/components/mobile-animation-provider";
import { ScrollToTop } from "@/components/scroll-to-top";
import { PwaInstallBanner } from "@/components/pwa/pwa-install-banner";
import { appleStartupImages } from "@/lib/pwa-splash";
import NextTopLoader from 'nextjs-toploader';

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#ea580c",
};

export const metadata: Metadata = {
  title: {
    default: "HireCar Marketplace — Premium car rental. Without the premium price.",
    template: "%s | HireCar Marketplace",
  },
  description:
    "Premium car rental. Without the premium price. Australia's trusted marketplace for verified car rental operators. Compare vehicles from independent fleet owners for your next journey.",
  keywords: ["car rental", "car hire", "Australia", "Sydney", "Melbourne", "Brisbane", "Perth", "rental marketplace"],
  metadataBase: new URL("https://www.hirecarmarketplace.com.au"),
  alternates: {
    canonical: "/",
    languages: {
      "en-AU": "/",
    },
  },

  manifest: "/manifest.json",
  applicationName: "HireCar",
  icons: {
    icon: [
      { url: "/icons/favicon-16.png", type: "image/png", sizes: "16x16" },
      { url: "/icons/favicon-32.png", type: "image/png", sizes: "32x32" },
      { url: "/icons/icon-192.png", type: "image/png", sizes: "192x192" },
      { url: "/icons/icon-512.png", type: "image/png", sizes: "512x512" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "HireCar",
    startupImage: appleStartupImages,
  },
  // Legacy iOS (< 16.4) reads the apple-prefixed flag for standalone launch;
  // Next emits the modern `mobile-web-app-capable`, so add the legacy one too.
  other: {
    "apple-mobile-web-app-capable": "yes",
  },
  formatDetection: {
    telephone: false,
  },
  openGraph: {
    type: "website",
    locale: "en_AU",
    url: "https://www.hirecarmarketplace.com.au",
    siteName: "HireCar Marketplace",
    title: "HireCar Marketplace — Premium car rental.",
    description:
      "Premium car rental. Without the premium price. Compare vehicles from verified Australian rental operators.",
    images: [
      {
        url: "/og-image.jpg",
        width: 1200,
        height: 630,
        alt: "HireCar Marketplace — Premium Car Rental in Australia",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "HireCar Marketplace — Premium car rental.",
    description:
      "Premium car rental. Without the premium price. Compare vehicles from verified Australian rental operators.",
    images: ["/og-image.jpg"],
    creator: "@hirecarau",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  verification: {
    google: "OOKY-jhSeAIbz1pfCCklLA_5MhcyZVTqitYm0ewLdJ0",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en-AU"
      className={`${inter.variable} h-full antialiased overflow-x-hidden`}
      suppressHydrationWarning
    >
      <head>
        <link rel="preconnect" href="https://images.unsplash.com" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://nympjldhwuozfjawwwfy.supabase.co" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://nympjldhwuozfjawwwfy.supabase.co" />
        <link rel="dns-prefetch" href="https://challenges.cloudflare.com" />
      </head>
      <body className="min-h-full bg-slate-50 text-slate-950 font-sans tracking-tight overflow-x-hidden">
        <NextTopLoader color="#ea580c" showSpinner={false} />
        {process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID && (
          <>
            <Script
              src={`https://www.googletagmanager.com/gtag/js?id=${process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID}`}
              strategy="lazyOnload"
            />
            <Script id="google-analytics" strategy="lazyOnload">
              {`
                window.dataLayer = window.dataLayer || [];
                function gtag(){dataLayer.push(arguments);}
                gtag('js', new Date());
                gtag('config', '${process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID}', {
                  page_path: window.location.pathname,
                });
              `}
            </Script>
          </>
        )}
        <MobileStateProvider>
          <MobileAnimationProvider>
            {children}
            <WhatsAppFloat phone="61434930437" />
            <ScrollToTop />
            <PwaInstallBanner />
          </MobileAnimationProvider>
        </MobileStateProvider>
        <Toaster richColors position="top-right" />
        <Script id="sw-register" strategy="lazyOnload">
          {`
            if ('serviceWorker' in navigator) {
              var hadController = Boolean(navigator.serviceWorker.controller);
              navigator.serviceWorker.addEventListener('controllerchange', function() {
                if (!hadController) return;
                try {
                  if (sessionStorage.getItem('hc_sw_reloaded') === '1') return;
                  sessionStorage.setItem('hc_sw_reloaded', '1');
                } catch (e) {}
                window.location.reload();
              });
              navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(function(reg) {
                if (reg && typeof reg.update === 'function') {
                  reg.update().catch(function() {});
                }
              }).catch(function(err) {
                console.log('SW registration failed:', err);
              });
            }
          `}
        </Script>
        <SpeedInsights />
        <Analytics />
      </body>
    </html>
  );
}
