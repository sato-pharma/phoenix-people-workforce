"use client";

/**
 * The lock itself: one button that opens Phoenix CRM with the phone's own fingerprint or face (owner, 26 Dec 2026; the
 * rules are in src/lib/phoenix-crm/lock-rules.ts). It stands in place of the page, or over it (crm-lock-watch.tsx).
 *
 * 🔴 IT SPEAKS ABOUT THE PHONE, NEVER ABOUT A CHECK: what to press, and who answers when this phone is not the one.
 */

import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { Fingerprint } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { crmPostWithin, errorCodeOf, isRetryableFailure, messageOf } from "@/components/phoenix-crm/api";
import { CrmButton } from "@/components/phoenix-crm/crm-button";
import { deviceInstallId } from "@/lib/phoenix-crm/device-install";
import { CRM_LOCK_NOT_ASKED_CODE, iphoneSavingSteps, lockScreenWords, type CrmLockAnswer } from "@/lib/phoenix-crm/lock-rules";

const LOCK_PATH = "/api/phoenix-crm/lock";
type Stage = "ready" | "waiting_for_hr" | "no_number" | "refused";

/** A request the network swallowed is no signal, not a button that turns for ever. */
const ANSWER_WITHIN_MS = 20_000;
const ask = (action: "start" | "finish" | "ask", more: Record<string, unknown> = {}) => crmPostWithin<CrmLockAnswer>(LOCK_PATH, { action, installId: deviceInstallId(), ...more }, "lock", ANSWER_WITHIN_MS);

/** The phone's own name for itself. The server draws the page before it is known, so the first drawing has none. */
const neverChanges = () => () => {};
const thisPhone = () => navigator.userAgent;
const notKnownYet = () => "";
/** Over the steps an iPhone may need first (`iphoneSavingSteps`). */
const NOT_SAVED_ON_IPHONE = "It was not saved. Press the button once more. If the iPhone opens Settings instead of asking for your finger or face, do this once:";
/** The iPhone says by itself, before any press, that it has nowhere to save the key. */
const IPHONE_NOT_READY = "This iPhone cannot save your fingerprint or face for Phoenix CRM yet. Do the steps below, then open Phoenix in Safari.";
/** The sensor was dismissed, timed out, or this phone does not hold the key. The browser tells the three apart for nobody. */
const sensorSaidNo = (error: unknown): boolean => ["NotAllowedError", "AbortError", "InvalidStateError", "SecurityError", "UnknownError", "NotSupportedError"].includes((error as { name?: string } | null)?.name ?? "");

const WORDS: Record<Exclude<Stage, "ready">, { title: string; text: string }> = {
  waiting_for_hr: {
    title: "HR has to approve this phone",
    text: "Phoenix CRM opens on one phone for each person, and it is not this one yet. HR has your request. When HR approves it, press the button again. If this is a private window, close it and open Phoenix in an ordinary one.",
  },
  no_number: {
    title: "Open Phoenix in an ordinary window",
    text: "This window keeps nothing, so Phoenix cannot know your phone. Close the private window, open Phoenix as usual and try again.",
  },
  refused: {
    title: "This phone is not approved",
    text: "Phoenix CRM does not open for you on this phone. Use your own phone, or ask HR.",
  },
};

/**
 * `onNoSignal`: there is a page under the lock, and it is given back until the next time, because opening needs a signal and a visit does not.
 * `onNotAsked`: the Super Admin took this person off the lock while this screen was open, so it has nothing to ask and goes away.
 */
export function CrmLock({ onNoSignal, onNotAsked, onOpened }: { onNoSignal?: () => void; onNotAsked: () => void; onOpened: (openedAt: number) => void }) {
  const phone = useSyncExternalStore(neverChanges, thisPhone, notKnownYet);
  const [stage, setStage] = useState<Stage>("ready");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ text: string; steps?: string[] } | null>(null);
  const [failedOnce, setFailedOnce] = useState(false);
  const [sensor, setSensor] = useState<boolean | null>(null);
  /** Making the key, or answering with it; and what the sensor said the last time, which goes to the server's log with the next press. */
  const making = useRef(false);
  const said = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const answered = window.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable?.() ?? Promise.resolve(false);
    void answered.catch(() => false).then((available) => {
      if (!cancelled) setSensor(Boolean(available));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  function settle(answer: CrmLockAnswer) {
    if (answer.step === "refused") setStage("refused");
    else if (answer.step === "approval") setStage(answer.asked ? "waiting_for_hr" : "no_number");
  }

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (error) {
      if (onNoSignal && isRetryableFailure(error)) return onNoSignal();
      if (errorCodeOf(error) === CRM_LOCK_NOT_ASKED_CODE) return onNotAsked();
      setFailedOnce(true);
      if (!sensorSaidNo(error)) return setProblem({ text: messageOf(error) });
      said.current = `${making.current ? "making" : "answering"}: ${(error as Error).name}: ${(error as Error).message}`.slice(0, 300);
      const steps = making.current ? iphoneSavingSteps(navigator.userAgent) : null;
      setProblem(steps ? { steps, text: NOT_SAVED_ON_IPHONE } : { text: lockScreenWords(navigator.userAgent).notRead });
    } finally {
      setBusy(false);
    }
  }

  const open = () =>
    run(async () => {
      const question = await ask("start", { said: said.current });
      if (question.step !== "setup" && question.step !== "open") return settle(question);
      making.current = question.step === "setup";
      const response = question.step === "setup" ? await startRegistration({ optionsJSON: question.options }) : await startAuthentication({ optionsJSON: question.options });
      const answer = await ask("finish", { response });
      if (answer.step === "done") onOpened(answer.openedAt);
    });
  const askHr = () => run(async () => settle(await ask("ask", { said: said.current })));

  const words = lockScreenWords(phone);
  const { text, title } = stage === "ready" ? { text: words.text, title: "Open Phoenix CRM" } : WORDS[stage];
  const noSensor = stage === "ready" && sensor === false;
  const iphoneSteps = noSensor ? iphoneSavingSteps(phone) : null;
  const shown = problem ?? (iphoneSteps ? { steps: iphoneSteps, text: "Do this once:" } : null);
  return (
    <div className="mx-auto grid max-w-md justify-items-center gap-4 px-4 py-10 text-center" data-crm-lock={stage}>
      <Fingerprint aria-hidden className="h-14 w-14 text-orange-600" strokeWidth={1.4} />
      <h2 className="text-balance text-xl font-black text-slate-950">{title}</h2>
      <p className="text-balance text-sm font-medium leading-6 text-slate-600">
        {iphoneSteps ? IPHONE_NOT_READY : noSensor ? "This browser cannot use the phone's fingerprint or face. Turn on the phone's screen lock, then open Phoenix in Chrome." : text}
      </p>
      {shown ? (
        <div className="border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm font-semibold leading-6 text-rose-800" role="alert">
          <p className={shown.steps ? "text-left" : undefined}>{shown.text}</p>
          {shown.steps ? (
            <ol className="mt-2 grid list-decimal gap-2 pl-5 text-left">
              {shown.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          ) : null}
        </div>
      ) : null}
      {stage === "refused" ? null : (
        <CrmButton busy={busy} className="w-full" onClick={() => void open()} variant="primary">
          {stage === "ready" ? words.button : "Try again"}
        </CrmButton>
      )}
      {stage === "ready" && (failedOnce || noSensor) ? (
        <CrmButton className="w-full" disabled={busy} onClick={() => void askHr()} variant="secondary">
          It does not open on this phone
        </CrmButton>
      ) : null}
    </div>
  );
}
