"use client";

import { useEffect, useRef, useState, type ButtonHTMLAttributes, type KeyboardEvent } from "react";

export function suggestionItemClass(active: boolean) {
  return active
    ? "!bg-blue-700 !font-black !text-white [&_*]:!text-white"
    : "hover:bg-gray-100";
}

export function SuggestionButton({
  active,
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { active: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: "nearest" });
  }, [active]);

  return (
    <button
      ref={ref}
      type="button"
      aria-selected={active}
      className={`${className} ${suggestionItemClass(active)}`.trim()}
      {...props}
    />
  );
}

export function useSuggestionCursor(count: number) {
  const [index, setIndex] = useState(-1);
  const active = index >= 0 && index < count ? index : -1;

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (count === 0) return false;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setIndex((current) => {
        const safe = current >= 0 && current < count ? current : -1;
        return (safe + 1) % count;
      });
      return true;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setIndex((current) => {
        const safe = current >= 0 && current < count ? current : 0;
        return safe <= 0 ? count - 1 : safe - 1;
      });
      return true;
    }
    if (event.key === "Enter" && active >= 0) {
      event.preventDefault();
      return "enter" as const;
    }
    return false;
  }

  return { index: active, setIndex, onKeyDown };
}
