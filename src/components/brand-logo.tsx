import Image from "next/image";

import { cn } from "@/lib/utils";

type BrandLogoProps = {
  className?: string;
  imageClassName?: string;
  priority?: boolean;
  sizes?: string;
};

export function BrandLogo({
  className = "h-[32px] w-[110px] md:h-[36px] md:w-[124px]",
  imageClassName,
  priority = false,
  sizes = "(max-width: 640px) 140px, 220px",
}: BrandLogoProps) {
  return (
    <div className={cn("relative shrink-0", className)}>
      <Image
        src="/LOGO-mark.png"
        alt="HireCar Marketplace"
        fill
        unoptimized
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        sizes={sizes}
        className={cn("object-contain object-left", imageClassName)}
      />
    </div>
  );
}
