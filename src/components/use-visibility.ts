"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { updateMeditation } from "@/lib/meditation/actions";

/** What the owner is told once the switch has saved. */
export function visibilityToast(isPublic: boolean) {
  return isPublic
    ? "Anyone can find this on Discover now"
    : "Only you can see this now";
}

/** The owner's Public/Private, optimistic; null for anyone else. */
export function useVisibility(meditationId: string, initial: boolean | null) {
  const [isPublic, setIsPublic] = useState(initial);
  const [isPending, startTransition] = useTransition();
  if (isPublic === null) return null;

  function toggle() {
    const previous = isPublic;
    setIsPublic(!previous);
    startTransition(async () => {
      try {
        await updateMeditation(meditationId, { is_public: !previous });
        toast.success(visibilityToast(!previous));
      } catch {
        setIsPublic(previous);
        toast.error("Couldn't update visibility");
      }
    });
  }

  return { isPublic, isPending, toggle };
}
