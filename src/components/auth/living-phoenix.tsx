"use client";

import { useEffect, useRef, useState } from "react";

import { HallPicture } from "@/components/auth/hall-picture";
import { useSeason } from "@/components/layout/season-provider";
import { canvasBox, wakePhoenix } from "@/lib/ui/living-phoenix-canvas";
import { AWAY, HALL_PHOENIX, PHONE, PHONE_PHOENIX, type PhoenixFigure, wearing } from "@/lib/ui/living-phoenix-figures";
import type { PhoenixGaze, PhoenixMood } from "@/lib/ui/living-phoenix-pose";

/** How long he keeps looking at a pointer that has stopped, in milliseconds. */
const LOOKS_FOR = 3200;
/** How long he shakes his head, in milliseconds: longer than the form does, or nobody sees it. */
const SHAKES_FOR = 1300;

/** Which box the person is in: the password's, any other, or none. */
function boxInUse(): "name" | "password" | null {
  const at = document.activeElement;
  // Pressing Show moves the focus from the box to its button, and makes the password plain text: he goes by the names too.
  if (at?.id === "login-password" || at?.id === "login-show-password") return "password";
  if (!(at instanceof HTMLInputElement) || at.type === "checkbox") return null;
  return at.type === "password" ? "password" : "name";
}

/**
 * The sign-in page's phoenix, alive (owner, 25 Dec 2026: "bylf demagho w yelook eye to eye"). He sits on his stone and looks
 * at the person; turns to a pointer that moves away and to a name being typed; looks away and shuts his eye for a password,
 * and turns back when it is made visible; shakes his head at a wrong one; and opens his wings when it is sent. The still
 * picture is what the server sends and what stays where the movement is not wanted or cannot be drawn.
 */
export function LivingPhoenix({ leaving = false, peeking = false, refused = false }: { leaving?: boolean; peeking?: boolean; refused?: boolean }) {
  const season = useSeason();
  const canvas = useRef<HTMLCanvasElement>(null);
  const still = useRef<HTMLImageElement>(null);
  const mood = useRef<PhoenixMood>("rest");
  const refusedUntil = useRef(0);
  const [awake, setAwake] = useState<PhoenixFigure | null>(null);
  const [box, setBox] = useState<"name" | "password" | null>(null);

  useEffect(() => {
    const look = () => setBox(boxInUse());
    const first = window.requestAnimationFrame(look); // a page may open with the focus in its box
    document.addEventListener("focusin", look);
    document.addEventListener("focusout", look);
    return () => {
      window.cancelAnimationFrame(first);
      document.removeEventListener("focusin", look);
      document.removeEventListener("focusout", look);
    };
  }, []);

  useEffect(() => {
    const typing: PhoenixMood = box === "password" ? (peeking ? "peek" : "private") : box === "name" ? "watching" : "rest";
    mood.current = leaving ? "leaving" : typing;
  }, [box, leaving, peeking]);

  useEffect(() => {
    if (refused) refusedUntil.current = performance.now() + SHAKES_FOR;
  }, [refused]);

  useEffect(() => {
    const onto = canvas.current;
    const picture = still.current;
    if (!onto || !picture || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const live = (figure: PhoenixFigure) => {
      const { eye, files, picture: size, worn } = figure;
      let frame = 0;
      let bird: ReturnType<typeof wakePhoenix> = null;
      let gone = false;
      let last = 0;
      let pointer: { at: number; gaze: PhoenixGaze } | null = null;
      const draw = (now: number) => {
        const seenLately = pointer && now - pointer.at < LOOKS_FOR ? pointer.gaze : null;
        const feels = now < refusedUntil.current && mood.current !== "leaving" ? "refused" : mood.current;
        bird?.draw(last ? (now - last) / 1000 : 0, feels, seenLately);
        last = now;
        frame = window.requestAnimationFrame(draw);
      };
      const follow = (event: PointerEvent) => {
        const { height, left, top, width } = picture.getBoundingClientRect();
        const across = (event.clientX - left) / width - eye.x / size.width;
        const down = ((event.clientY - top) / height - eye.y / size.height) * (height / width);
        const bow = Math.min(0.32, Math.max(-0.2, Math.atan2(down, Math.max(0.3, across)) * 0.55));
        // Over him or beside him he looks at the person; the further it goes to the form, the more he turns to see it.
        const turn = Math.min(AWAY, Math.max(0, Math.round((across - 0.12) * 6)));
        pointer = { at: event.timeStamp, gaze: { bow: bow * (turn > 1 ? 1 : 0.3), turn } };
      };
      // Scrolled away on a phone he is out of sight, and a bird nobody sees does not move.
      // A window that is resized can report "gone" and "back" together: only the last word counts, or he sleeps for good.
      const seen = new IntersectionObserver((news) => {
        window.cancelAnimationFrame(frame);
        last = 0;
        if (news[news.length - 1].isIntersecting && bird) frame = window.requestAnimationFrame(draw);
      });
      const lost = (event: Event) => {
        event.preventDefault();
        window.cancelAnimationFrame(frame);
        setAwake(null);
      };
      const wake = () => {
        // A window that crosses from one width to the other still holds the first bird until the second has come.
        if (gone || bird || !picture.naturalWidth || !picture.currentSrc.endsWith(files.still)) return;
        bird = wakePhoenix(figure, onto, picture);
        if (!bird) return;
        bird.draw(0, "rest");
        // His turned heads, and what he wears in a season: they are put on together, or the hat would come off for a moment.
        const wardrobe = [files.heads, ...(worn ? [worn.file] : [])].map((file) => {
          const picture = new window.Image();
          picture.addEventListener("load", () => {
            if (!gone && wardrobe.every((one) => one.naturalWidth)) bird?.wear(wardrobe[0], wardrobe[1]);
          });
          picture.src = file;
          return picture;
        });
        onto.addEventListener("webglcontextlost", lost);
        window.addEventListener("pointermove", follow, { passive: true });
        seen.observe(onto);
        setAwake(figure);
      };
      // Never `decode()`: a browser holds its answer back while the window is covered, and he would not wake.
      if (picture.complete) wake();
      picture.addEventListener("load", wake);
      return () => {
        gone = true;
        window.cancelAnimationFrame(frame);
        window.removeEventListener("pointermove", follow);
        picture.removeEventListener("load", wake);
        seen.disconnect();
        onto.removeEventListener("webglcontextlost", lost);
      };
    };

    const phone = window.matchMedia(PHONE);
    const figureNow = () => wearing(phone.matches ? PHONE_PHOENIX : HALL_PHOENIX, season);
    let rest = live(figureNow());
    const change = () => {
      rest();
      setAwake(null);
      rest = live(figureNow());
    };
    phone.addEventListener("change", change);
    return () => {
      phone.removeEventListener("change", change);
      rest();
    };
  }, [season]);

  return (
    <div aria-hidden="true" className="pointer-events-none relative h-full w-full select-none">
      <HallPicture className={`h-full w-full ${awake ? "invisible" : ""}`} fetchPriority="high" height={HALL_PHOENIX.picture.height} onto={still} phone={wearing(PHONE_PHOENIX, season).files.still} wide={wearing(HALL_PHOENIX, season).files.still} width={HALL_PHOENIX.picture.width} />
      <canvas className={`absolute max-w-none ${awake ? "" : "invisible"}`} ref={canvas} style={canvasBox(awake ?? HALL_PHOENIX)} />
    </div>
  );
}
