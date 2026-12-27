"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Maximize2, Pause, Play, RotateCcw } from "lucide-react";

import { FormError } from "@/components/ui/form-kit";
import { phxButtonAccentClassName, phxButtonGhostClassName } from "@/components/ui/form-tokens";
import { LoadingSpinner } from "@/components/ui/loading-state";
import { isConnectionFailure, saveFailureMessage } from "@/lib/http/connection-words";
import type { BeatResult, MyPart } from "@/lib/training-courses/service";
import { WatchLog } from "@/lib/training-courses/watch-log";
import { clockLabel, gapsOf, mergeSpans, NORMAL_SPEED, type Span } from "@/lib/training-courses/watching";

/**
 * One part of a training video (docs/training-courses.md). Its own controls, with no speed button: only seconds played at
 * normal speed count, and it stops when the person looks at another page. What was watched is saved every few seconds, so
 * they stop and come back where they were. A look by the QPPV or HR (`preview`) saves nothing.
 */

const SAVE_EVERY_MS = 10_000;
const BACK_SECONDS = 10;
const NOT_SAVED_YET = "What you watched is not saved yet. Phoenix tries again by itself, so keep this page open.";

/** Its own colours, not a class: both themes repaint an orange bar with a width, and the dark one paints white black. */
const WATCHED = "#ea580c";
const place = (from: number, to: number, seconds: number): CSSProperties => ({ backgroundColor: WATCHED, left: `${(from / seconds) * 100}%`, right: `${100 - (to / seconds) * 100}%` });

export function CoursePlayer({ onSaved, part, preview }: { onSaved: (partNo: number, result: BeatResult, position: number) => void; part: MyPart; preview: boolean }) {
  const { no, seconds } = part;
  const startAt = part.completedAt || part.position >= seconds - 1 ? 0 : part.position;
  const [log] = useState(() => new WatchLog({ at: startAt, opens: !preview, seconds }));
  const videoRef = useRef<HTMLVideoElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const placed = useRef(false);
  const seekFrom = useRef<number | null>(null);
  const sending = useRef(false);
  const sendAgain = useRef(false);

  const [at, setAt] = useState(startAt);
  const [drag, setDrag] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [saved, setSaved] = useState<readonly Span[]>(part.watched);
  const [unsaved, setUnsaved] = useState<readonly Span[]>([]);
  const [fast, setFast] = useState(false);
  const [broken, setBroken] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const send = useCallback(async () => {
    if (preview) return;
    if (sending.current) {
      sendAgain.current = true;
      return;
    }
    sending.current = true;
    try {
      do {
        sendAgain.current = false;
        const beat = log.take();
        if (!beat) break;
        try {
          const response = await fetch("/api/training/watch", { body: JSON.stringify({ part: no, ...beat }), headers: { "Content-Type": "application/json" }, keepalive: true, method: "POST" });
          const body = (await response.json().catch(() => null)) as (BeatResult & { message?: string }) | null;
          if (!response.ok || !body?.watched) throw new Error(body?.message ?? "");
          setSaveError(null);
          setSaved(body.watched);
          setUnsaved(log.unsaved);
          onSaved(no, body, beat.position);
        } catch (error) {
          log.putBack(beat);
          // A dropped connection loses nothing here: what was watched is kept and sent again, so it has a sentence of its own.
          setSaveError(isConnectionFailure(error) ? NOT_SAVED_YET : saveFailureMessage(error, NOT_SAVED_YET));
          break;
        }
      } while (sendAgain.current);
    } finally {
      sending.current = false;
    }
  }, [log, no, onSaved, preview]);

  // Opens the part on the server, and saves what is left when the person goes to another part or page.
  useEffect(() => {
    void send();
    const leaving = () => void send();
    const hidden = () => {
      if (document.visibilityState === "hidden") videoRef.current?.pause();
    };
    window.addEventListener("pagehide", leaving);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pagehide", leaving);
      document.removeEventListener("visibilitychange", hidden);
      void send();
    };
  }, [send]);

  // While it plays, and while something is still waiting to be saved.
  useEffect(() => {
    if (!playing && !saveError) return;
    const timer = window.setInterval(() => void send(), SAVE_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [playing, saveError, send]);

  const start = () => {
    void videoRef.current?.play().catch(() => setPlaying(false));
  };
  const toggle = () => {
    if (videoRef.current?.paused) start();
    else videoRef.current?.pause();
  };
  const goTo = (to: number) => {
    if (videoRef.current) videoRef.current.currentTime = Math.min(Math.max(0, to), seconds - 0.2);
  };
  const letGo = () => {
    if (drag === null) return;
    goTo(drag);
    setAt(drag);
    setDrag(null);
  };
  const fullScreen = () => {
    const video = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    // An iPhone opens only the video itself on the whole screen.
    const videoAlone = () => video?.webkitEnterFullscreen?.();
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (frameRef.current?.requestFullscreen) frameRef.current.requestFullscreen().catch(videoAlone);
    else videoAlone();
  };

  const watched = useMemo(() => mergeSpans([...saved, ...unsaved], seconds), [saved, seconds, unsaved]);
  const missed = useMemo(() => (preview || part.completedAt ? [] : gapsOf(watched, seconds).filter(([from]) => from < at - 1)), [at, part.completedAt, preview, seconds, watched]);
  const head = drag ?? at;

  return (
    <div className="grid gap-3">
      <div className="flex flex-col border border-slate-900 bg-slate-950" ref={frameRef}>
        <div className="relative flex min-h-0 flex-1 items-center justify-center">
          <video
            className="aspect-video h-full max-h-full w-full cursor-pointer bg-black"
            disablePictureInPicture
            onClick={toggle}
            onContextMenu={(event) => event.preventDefault()}
            onEnded={(event) => {
              log.tick(event.currentTarget.currentTime, event.currentTarget.playbackRate);
              log.end(event.currentTarget.currentTime);
              setUnsaved(log.unsaved);
              void send();
            }}
            onError={() => setBroken(true)}
            onLoadedMetadata={(event) => {
              if (startAt > 0) event.currentTarget.currentTime = startAt;
              else placed.current = true;
            }}
            onPause={(event) => {
              setPlaying(false);
              setWaiting(false);
              if (!event.currentTarget.seeking) log.tick(event.currentTarget.currentTime, event.currentTarget.playbackRate);
              log.pause(event.currentTarget.currentTime);
              setUnsaved(log.unsaved);
              void send();
            }}
            onPlay={(event) => {
              setPlaying(true);
              log.play(event.currentTarget.currentTime, event.currentTarget.playbackRate);
            }}
            onPlaying={() => setWaiting(false)}
            onRateChange={(event) => {
              log.changeSpeed(event.currentTarget.currentTime, event.currentTarget.playbackRate);
              if (event.currentTarget.playbackRate > NORMAL_SPEED) setFast(true);
            }}
            onSeeked={(event) => {
              const to = event.currentTarget.currentTime;
              if (placed.current) log.seek(seekFrom.current ?? log.position, to);
              else log.moveTo(to);
              placed.current = true;
              seekFrom.current = null;
              setAt(to);
            }}
            onSeeking={() => {
              seekFrom.current ??= log.position;
            }}
            onTimeUpdate={(event) => {
              if (event.currentTarget.seeking || !placed.current) return;
              log.tick(event.currentTarget.currentTime, event.currentTarget.playbackRate);
              setAt(event.currentTarget.currentTime);
              setUnsaved(log.unsaved);
            }}
            onWaiting={() => setWaiting(true)}
            playsInline
            preload="metadata"
            ref={videoRef}
            src={part.url ?? undefined}
          />
          {waiting ? (
            <span className="pointer-events-none absolute left-3 top-3 inline-flex items-center gap-2 bg-slate-950 px-3 py-1.5 text-xs font-bold text-white">
              <LoadingSpinner className="text-white" /> Loading…
            </span>
          ) : null}
        </div>

        <div className="grid gap-2 border-t border-slate-800 px-3 pb-3 pt-2 text-white" dir="ltr">
          <div className="relative h-7">
            <input
              aria-label="Place in the video"
              aria-valuetext={`${clockLabel(head)} of ${clockLabel(seconds)}`}
              className="peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
              max={seconds}
              min={0}
              onBlur={letGo}
              onChange={(event) => setDrag(Number(event.target.value))}
              onKeyUp={letGo}
              onPointerUp={letGo}
              step={1}
              type="range"
              value={head}
            />
            <div aria-hidden className="absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 bg-slate-700 outline-offset-4 peer-focus-visible:outline-2 peer-focus-visible:outline-white">
              {watched.map(([from, to]) => (
                <span className="absolute inset-y-0" key={from} style={place(from, to, seconds)} />
              ))}
              <span className="absolute -inset-y-1.5 w-1 -translate-x-1/2" style={{ backgroundColor: "#ffffff", left: `${(head / seconds) * 100}%` }} />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button aria-label={playing ? "Pause" : "Play"} className="inline-flex h-10 w-12 items-center justify-center bg-orange-600 text-white transition hover:bg-orange-700" onClick={toggle} type="button">
              {playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
            </button>
            <button className="inline-flex h-10 items-center gap-1.5 border border-slate-600 px-3 text-sm font-bold text-white transition hover:bg-slate-800" onClick={() => goTo(at - BACK_SECONDS)} type="button">
              <RotateCcw className="h-4 w-4" /> {BACK_SECONDS} seconds
            </button>
            <span className="px-1 text-sm font-bold tabular-nums text-slate-200">{`${clockLabel(head)} / ${clockLabel(seconds)}`}</span>
            <button aria-label="Full screen" className="ml-auto inline-flex h-10 items-center gap-1.5 border border-slate-600 px-3 text-sm font-bold text-white transition hover:bg-slate-800" onClick={fullScreen} type="button">
              <Maximize2 className="h-4 w-4" /> <span className="hidden sm:inline">Full screen</span>
            </button>
          </div>
        </div>
      </div>

      {broken ? (
        <div className="grid justify-items-start gap-2">
          <FormError>The video stopped loading. What you watched is saved.</FormError>
          <button className={phxButtonAccentClassName} onClick={() => window.location.reload()} type="button">
            Open it again
          </button>
        </div>
      ) : null}
      <FormError>{saveError}</FormError>
      {fast ? <p className="border-l-2 border-orange-600 bg-white px-3 py-2 text-sm font-semibold text-slate-800" role="status">The video was played faster than normal, and those seconds do not count.</p> : null}
      {missed.length > 0 ? (
        <div className="grid gap-2">
          <p className="text-sm font-semibold text-slate-800">Still to watch before this part is finished:</p>
          <div className="flex flex-wrap gap-2">
            {missed.map(([from, to]) => (
              <button
                className={phxButtonGhostClassName}
                key={from}
                onClick={() => {
                  goTo(from);
                  start();
                }}
                type="button"
              >
                {`Watch ${clockLabel(from)} to ${clockLabel(to)}`}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
