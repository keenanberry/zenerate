"use client";

import { AlertCircle, RotateCcw } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { RenderCapNotice } from "@/components/render-cap-notice";
import type { FailedRenderOffer } from "@/lib/audio/failed-render";

interface FailedRenderCardProps {
  /** What the server says is next; null while it is being asked again. */
  offer: FailedRenderOffer | null;
  starting: boolean;
  error: string | null;
  /** Free retry when `offer.action` is "free", a paid render when "paid". */
  onRetry: (offer: Extract<FailedRenderOffer, { action: "free" | "paid" }>) => void;
  buttonVariant?: "default" | "outline";
}

/**
 * A failed render, on the studio's audio card and the meditation page. It
 * shows only what the server last answered: after a failed free retry the
 * caller asks again, and until the answer lands no button is offered, so a
 * spent free retry is never shown as available.
 */
export function FailedRenderCard({
  offer,
  starting,
  error,
  onRetry,
  buttonVariant = "default",
}: FailedRenderCardProps) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-5 py-4">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10">
          <AlertCircle className="h-6 w-6 text-destructive" />
        </div>
        <div className="text-center">
          <p className="font-medium">Audio generation failed</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {offer?.message ?? "Something went wrong during processing."}
          </p>
        </div>
        {/* No renders left: the same neutral notice as the Make audio panel. */}
        {offer?.action === "none" && (
          <RenderCapNotice limit={offer.cap.limit} resetsAt={offer.cap.resetsAt} />
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
        {offer && offer.action !== "none" && (
          <Button
            variant={buttonVariant}
            className="gap-2"
            disabled={starting}
            onClick={() => onRetry(offer)}
          >
            <RotateCcw className="h-4 w-4" />
            {starting
              ? "Starting..."
              : offer.action === "free"
                ? "Retry — free"
                : "Try again"}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
