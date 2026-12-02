"use client";

import { useState, type ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";

/** Focus management for the existing game overlays, without replacing their layout. */
export function GameDialog({
  label,
  onClose,
  className,
  children,
}: {
  label: string;
  onClose: () => void;
  className: string;
  children: ReactNode;
}) {
  const [opener] = useState<HTMLElement | null>(() =>
    typeof document === "undefined" ? null : document.activeElement as HTMLElement | null
  );

  return (
    <DialogPrimitive.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogPrimitive.Content
        asChild
        aria-describedby={undefined}
        onEscapeKeyDown={(event) => {
          // Handle Escape in the focused dialog's bubble path below. A parent
          // must not dismiss through Radix's document capture listener first.
          event.preventDefault();
        }}
        onInteractOutside={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          // A finished race may unmount its HUD opener while a menu is open.
          if (opener?.isConnected) opener.focus({ preventScroll: true });
        }}
      >
        <div
          className={className}
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            event.stopPropagation();
            onClose();
          }}
        >
          <DialogPrimitive.Title className="sr-only">{label}</DialogPrimitive.Title>
          {children}
        </div>
      </DialogPrimitive.Content>
    </DialogPrimitive.Root>
  );
}
