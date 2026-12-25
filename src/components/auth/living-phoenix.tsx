"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";

import { systemAssets } from "@/config/system-settings";
import { CANVAS_BOX, wakePhoenix } from "@/lib/ui/living-phoenix-canvas";
import { EYE, PICTURE, type PhoenixMood } from "@/lib/ui/living-phoenix-pose";

/** How long he keeps looking at a pointer that has stopped, in milliseconds. */
const LOOKS_FOR = 3200;

/**
 * The sign-in page's phoenix, alive (owner, 25 Dec 2026). He looks at the pointer, leans in to a name being typed, shuts
 * his eye for a password, peeks when it is made visible, shakes his head at a wrong one and takes off when it is right. The still
 * picture is what the server sends and what stays where the movement is not wanted or cannot be drawn.
 */
export function LivingPhoenix({ leaving, peeking, refused }: { leaving: boolean; peeking: boolean; refused: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const still = useRef<HTMLImageElement>(null);
  const mood = useRef<PhoenixMood>("rest");
  const pointer = useRef<{ at: number; towards: number } | null>(null);
  const [awake, setAwake] = useState(false);
  const [field, setField] = useState<string | null>(null);

  useEffect(() => {
    const look = () => setField(document.activeElement?.id ?? null);
    document.addEventListener("focusin", look);
    document.addEventListener("focusout", look);
    return () => {
      document.removeEventListener("focusin", look);
      document.removeEventListener("focusout", look);
    };
  }, []);

  useEffect(() => {
    const typing: PhoenixMood = field === "login-password" ? (peeking ? "peek" : "private") : field === "login-id" ? "watching" : "rest";
    mood.current = leaving ? "leaving" : refused ? "refused" : typing;
  }, [field, leaving, peeking, refused]);

  useEffect(() => {
    const onto = canvas.current;
    const picture = still.current;
    if (!onto || !picture || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    let bird: ReturnType<typeof wakePhoenix> = null;
    let gone = false;
    let last = 0;
    const draw = (now: number) => {
      const seenLately = pointer.current && now - pointer.current.at < LOOKS_FOR ? pointer.current.towards : null;
      bird?.draw(last ? (now - last) / 1000 : 0, mood.current, seenLately);
      last = now;
      frame = window.requestAnimationFrame(draw);
    };
    const follow = (event: PointerEvent) => {
      const box = picture.getBoundingClientRect();
      const across = Math.max(box.width * 0.3, event.clientX - (box.left + box.width * (EYE.x / PICTURE.width)));
      const down = event.clientY - (box.top + box.height * (EYE.y / PICTURE.height));
      pointer.current = { at: event.timeStamp, towards: Math.min(0.32, Math.max(-0.2, Math.atan2(down, across) * 0.55)) };
    };
    window.addEventListener("pointermove", follow, { passive: true });
    // Below the form on a phone he is out of sight, and a bird nobody sees does not fly.
    const seen = new IntersectionObserver(([entry]) => {
      window.cancelAnimationFrame(frame);
      last = 0;
      if (entry.isIntersecting && bird) frame = window.requestAnimationFrame(draw);
    });
    const lost = (event: Event) => {
      event.preventDefault();
      window.cancelAnimationFrame(frame);
      setAwake(false);
    };
    const wake = () => {
      if (gone || bird || !picture.naturalWidth) return;
      bird = wakePhoenix(onto, picture);
      if (!bird) return;
      bird.draw(0, "rest");
      onto.addEventListener("webglcontextlost", lost);
      seen.observe(onto);
      setAwake(true);
    };
    // Never `decode()`: a browser holds its answer back while the window is covered, and he would not wake.
    if (picture.complete) wake();
    else picture.addEventListener("load", wake);
    return () => {
      gone = true;
      window.removeEventListener("pointermove", follow);
      picture.removeEventListener("load", wake);
      window.cancelAnimationFrame(frame);
      seen.disconnect();
      onto.removeEventListener("webglcontextlost", lost);
    };
  }, []);

  return (
    <div aria-hidden="true" className="pointer-events-none relative w-full select-none" style={{ aspectRatio: `${PICTURE.width} / ${PICTURE.height}` }}>
      <Image alt="" className={`h-full w-full ${awake ? "invisible" : ""}`} height={PICTURE.height} priority ref={still} src={systemAssets.loginPhoenix} unoptimized width={PICTURE.width} />
      <canvas className={`absolute max-w-none ${awake ? "" : "invisible"}`} ref={canvas} style={CANVAS_BOX} />
    </div>
  );
}
