"use client";

import { useEffect, useRef, type ReactNode } from "react";

import styles from "@/components/auth/auth-poster.module.css";

/** Why the page said no. On a short phone its place is under the edge of the screen, so it brings itself into view. */
export function Refusal({ children, id }: { children: ReactNode; id?: string }) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.current?.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "nearest" });
  }, [children]);

  return (
    <div className={styles.error} id={id} ref={box} role="alert">
      {children}
    </div>
  );
}
