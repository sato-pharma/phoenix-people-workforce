"use client";

import { useLayoutEffect, useRef, type TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/utils";
import { phxTextareaClassName } from "./form-tokens";

type WrappingInputProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "onChange" | "rows" | "value"> & {
  onValueChange: (value: string) => void;
  value: string;
};

/**
 * A text box whose saved words can be wider than a phone.
 *
 * The browser draws an `<input>` on one line and cuts the rest, so "Dokki, Mohandessin, Haram, Faisal, October,
 * Zayed" read "Dokki, Mohandessin, Haram, Faisal, Oct". This one looks the same with a short value and takes a second
 * line for a long one. It still holds ONE line of text: Enter adds nothing, and a pasted line break becomes a space.
 */
export function WrappingInput({ className, onKeyDown, onValueChange, value, ...props }: WrappingInputProps) {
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
      className={cn(phxTextareaClassName, "min-h-10 resize-none overflow-hidden [field-sizing:content]", className)}
      onChange={(event) => onValueChange(event.target.value.replace(/\s*\n\s*/g, " "))}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.preventDefault();
        onKeyDown?.(event);
      }}
      ref={box}
      rows={1}
      value={value}
    />
  );
}
