"use client";

import { useLayoutEffect, useRef, type TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/utils";
import { phxTextareaClassName } from "./form-tokens";

type WrappingInputProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "rows">;

/** A height the caller names is this box's least height: a fixed one would cut its second line. */
const leastHeight = (className?: string) => className?.replace(/(^|\s)h-(?=[\d[])/g, "$1min-h-");

/**
 * A text box whose saved words can be wider than the box, in place of an `<input>`.
 *
 * The browser draws an `<input>` on one line and cuts the rest, so "Dokki, Mohandessin, Haram, Faisal, October,
 * Zayed" read "Dokki, Mohandessin, Haram, Faisal, Oct" on a phone. This one looks the same with a short value and
 * takes a second line for a long one. It still holds ONE line of text: Enter sends the form, as it does in an
 * `<input>`, and a pasted line break becomes a space.
 */
export function WrappingInput({ className, onChange, onKeyDown, value, ...props }: WrappingInputProps) {
  const box = useRef<HTMLTextAreaElement>(null);

  // `field-sizing: content` grows it by itself; a browser without it is told the height its words take.
  useLayoutEffect(() => {
    const element = box.current;
    if (!element || CSS.supports("field-sizing", "content")) return;
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight + element.offsetHeight - element.clientHeight}px`;
  }, [value]);

  return (
    <textarea
      {...props}
      className={cn(phxTextareaClassName, "min-h-10 resize-none overflow-hidden [field-sizing:content]", leastHeight(className))}
      onChange={(event) => {
        if (event.target.value.includes("\n")) event.target.value = event.target.value.replace(/\s*\n\s*/g, " ");
        onChange?.(event);
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (event.key !== "Enter" || event.defaultPrevented || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.currentTarget.form?.requestSubmit();
      }}
      ref={box}
      rows={1}
      value={value}
    />
  );
}
