"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { phxFieldClassName } from "@/components/ui/form-tokens";
import { valueAfterTyping } from "@/lib/sales/typed-option";
import { placeOptionList, type OptionListPlacement } from "@/lib/ui/option-list-placement";

/**
 * The type-to-search brick or product box of Sales Upload, SoS Mapping and Master Database. It is a file
 * of its own because its list is drawn on document.body, outside the shells that square every corner.
 */
export function MappingCombobox({
  value,
  onChange,
  options,
  placeholder,
  disabled = false,
}: {
  value: string;
  onChange: (code: string) => void;
  options: { code: string; name: string }[];
  placeholder: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<OptionListPlacement | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  // The choice the box held when it was opened, kept while a search names nothing.
  const heldRef = useRef(value);

  // The list follows its box while the page scrolls, and is not drawn while the box is out of sight or
  // under the top bar. The hit-test at the box's centre answers both.
  const place = useCallback(() => {
    const input = inputRef.current;
    if (!input) return;
    const box = input.getBoundingClientRect();
    const seen = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) === input;
    setPos(seen ? placeOptionList(box, { height: window.innerHeight, width: document.documentElement.clientWidth }, 360) : null);
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    const follow = (event: Event) => {
      if (event.target instanceof Node && listRef.current?.contains(event.target)) return;
      place();
    };
    window.addEventListener("scroll", follow, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", follow, true);
      window.removeEventListener("resize", place);
    };
  }, [open, place]);

  // When closed: show the selected ID up front (with its name), so the operator always sees the
  // brick/product CODE they mapped — not just the name. When open: show the live search query.
  const selectedOption = options.find((o) => o.code === value);
  const displayValue = open
    ? searchQuery
    : selectedOption
      ? `${selectedOption.code} — ${selectedOption.name}`
      : value;

  function openDropdown() {
    if (disabled) return;
    place();
    setOpen(true);
  }

  function typed(text: string) {
    setSearchQuery(text);
    if (!text.trim()) heldRef.current = "";
    const next = valueAfterTyping(text, heldRef.current, options);
    if (next !== value) onChange(next);
    openDropdown();
  }

  const q = searchQuery.toLowerCase();
  const filtered = q
    ? options.filter((o) => o.code.toLowerCase().includes(q) || o.name.toLowerCase().includes(q)).slice(0, 50)
    : options.slice(0, 50);

  return (
    <div className="relative">
      <input
        ref={inputRef}
        disabled={disabled}
        className={phxFieldClassName}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => typed(e.target.value)}
        onFocus={() => { heldRef.current = value; setSearchQuery(""); openDropdown(); }}
        placeholder={placeholder}
        value={displayValue}
      />
      {/* In a portal, never beside the input: option-list-placement.ts says why. */}
      {open && pos ? createPortal(
        <div
          className="fixed z-9999 overflow-y-auto border border-phx-line bg-white shadow-lg"
          data-floating-layer=""
          // A press on the list's own scrollbar keeps the box focused, so the list stays open.
          onMouseDown={(e) => { if (e.target === e.currentTarget) e.preventDefault(); }}
          ref={listRef}
          style={pos}
        >
          {filtered.length === 0 ? <p className="p-2 text-xs text-phx-ink-soft">{options.length ? "No results" : "The list did not load. Refresh the page."}</p> : null}
          {filtered.map((o) => (
            <button
              className="flex w-full min-w-0 items-start gap-3 px-3 py-1.5 text-left hover:bg-phx-accent-soft"
              key={o.code}
              onMouseDown={() => {
                if (disabled) return;
                onChange(o.code);
                setOpen(false);
              }}
              type="button"
            >
              <span className="shrink-0 font-mono text-xs font-bold text-phx-ink">{o.code}</span>
              <span className="min-w-0 break-words text-xs text-phx-ink-2">{o.name}</span>
            </button>
          ))}
        </div>,
        document.body,
      ) : null}
    </div>
  );
}
