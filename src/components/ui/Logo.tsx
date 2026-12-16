"use client";

// Imported, not linked as "/logo.svg": the bundler gives each its real URL, so the logo
// still loads when Primo is hosted under a subpath. (Vitest gives a string, Next an object.)
import animatedLogo from "../../../public/logo-animated.svg";
import stillLogo from "../../../public/logo.svg";
import { useReducedMotion } from "./motion";

const urlOf = (asset: string | { src: string }) => (typeof asset === "string" ? asset : asset.src);

/**
 * The Primo mark. `animate` plays its drop-and-settle once on load; anyone who
 * asked for reduced motion gets the still mark, whether or not their browser
 * applies the SVG's own reduced-motion rule to an image.
 */
export function Logo({ size, animate = false }: { size: number; animate?: boolean }) {
  const reduce = useReducedMotion();
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={urlOf(animate && !reduce ? animatedLogo : stillLogo)}
      alt=""
      width={size}
      height={size}
      data-animated={animate && !reduce}
      style={{ width: size, height: size }}
    />
  );
}
