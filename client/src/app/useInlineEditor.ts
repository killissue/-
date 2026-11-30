import { useEffect, useRef, useState } from "react";

export function useInlineEditor() {
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  function reveal() {
    heading.current?.scrollIntoView({ block: "start", inline: "nearest", behavior: "instant" });
    heading.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (editing === null) {
      trigger.current?.focus();
      trigger.current = null;
    } else {
      reveal();
    }
  }, [editing]);

  return {
    editing,
    heading,
    open(next: number | "new", button: HTMLButtonElement | null = null) {
      trigger.current = button;
      if (editing === next) {
        reveal();
        return false;
      }
      setEditing(next);
      return true;
    },
    close: () => setEditing(null),
  };
}
