"use client";

import { useState, type ComponentPropsWithoutRef } from "react";
import { getVoteImageSources, type VoteImageWidth } from "@/lib/image/responsive-image";

type VoteImageProps = Omit<ComponentPropsWithoutRef<"img">, "src" | "srcSet"> & {
  src: string;
  alt: string;
  maxWidth?: VoteImageWidth;
};

export function VoteImage({ src, alt, maxWidth, sizes = "100vw", onError, ...props }: VoteImageProps) {
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const sources = failedSource === src ? { src } : getVoteImageSources(src, maxWidth);

  return (
    // eslint-disable-next-line @next/next/no-img-element -- This wrapper supplies prepared image variants and falls back to the original if a derivative is unavailable.
    <img
      alt={alt}
      decoding="async"
      {...props}
      {...sources}
      sizes={sources.srcSet ? sizes : undefined}
      onError={(event) => {
        // Keep the original usable if a derivative is missing.
        if (sources.srcSet) setFailedSource(src);
        onError?.(event);
      }}
    />
  );
}
