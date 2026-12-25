"use client";

import { useEffect, useRef, useState } from "react";

import styles from "@/components/auth/auth-poster.module.css";
import { duskAt, FLAME, FLAME_CANVAS, lightFire } from "@/lib/ui/hall-fire";

/**
 * The two torches on the hall's wall, the owner's own (25 Dec 2026), with their fire burning and the light on the wall rising
 * and sinking with it. The server sends them lit and still, and still they stay for less movement or an old browser.
 */
export function HallTorches() {
  const box = useRef<HTMLDivElement>(null);
  const dusk = useRef<HTMLDivElement>(null);
  const [burning, setBurning] = useState(false);

  useEffect(() => {
    const hung = box.current;
    if (!hung || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const flames = [...hung.querySelectorAll<HTMLImageElement>("img[data-flame]")];
    const canvases = [...hung.querySelectorAll("canvas")];
    let frame = 0;
    let fires: ((seconds: number) => void)[] = [];
    const draw = (now: number) => {
      for (const fire of fires) fire(now / 1000);
      if (dusk.current) dusk.current.style.opacity = duskAt(now / 1000).toFixed(3);
      frame = window.requestAnimationFrame(draw);
    };
    // Scrolled away on a phone they are out of sight, and a fire nobody sees does not burn.
    const seen = new IntersectionObserver((news) => {
      window.cancelAnimationFrame(frame);
      if (news[news.length - 1].isIntersecting && fires.length) frame = window.requestAnimationFrame(draw);
    });
    const out = (event?: Event) => {
      event?.preventDefault();
      window.cancelAnimationFrame(frame);
      fires = [];
      if (dusk.current) dusk.current.style.opacity = "0";
      setBurning(false);
    };
    const light = () => {
      if (fires.length || flames.some((flame) => !flame.naturalWidth)) return;
      const lit = canvases.map((canvas, torch) => lightFire(canvas, flames[torch], torch));
      if (!lit.every((fire) => fire !== null)) return;
      fires = lit;
      for (const fire of fires) fire(performance.now() / 1000);
      for (const canvas of canvases) canvas.addEventListener("webglcontextlost", out);
      seen.observe(hung);
      setBurning(true);
    };
    for (const flame of flames) flame.addEventListener("load", light);
    light();
    return () => {
      window.cancelAnimationFrame(frame);
      seen.disconnect();
      for (const flame of flames) flame.removeEventListener("load", light);
      for (const canvas of canvases) canvas.removeEventListener("webglcontextlost", out);
    };
  }, []);

  return (
    <div aria-hidden="true" className={styles.torches} ref={box}>
      <div className={styles.dusk} ref={dusk} />
      {["near", "far"].map((torch) => (
        <div className={styles.torch} data-torch={torch} key={torch}>
          <div className={styles.flame}>
            <img alt="" className={burning ? "invisible" : ""} data-flame="" height={FLAME.height} src="/brand/phoenix-bird/flame.webp" width={FLAME.width} />
            <canvas className={burning ? "" : "invisible"} style={FLAME_CANVAS} />
          </div>
          <img alt="" height={600} src="/brand/phoenix-bird/torch.webp" width={180} />
        </div>
      ))}
    </div>
  );
}
