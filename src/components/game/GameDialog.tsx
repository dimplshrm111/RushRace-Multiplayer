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
          if (event.defaultPrevented) return;
          // Nested dialogs can unmount while document-capture listeners are
          // dispatching. Consume this event on the same node as well, so neither
          // an ancestor dialog nor the game's window listener handles it twice.
          event.preventDefault();
          event.stopImmediatePropagation();
          event.stopPropagation();
          onClose();
        }}
        onInteractOutside={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          // A finished race may unmount its HUD opener while a menu is open.
          if (opener?.isConnected) opener.focus({ preventScroll: true });
        }}
      >
        <div className={className}>
          <DialogPrimitive.Title className="sr-only">{label}</DialogPrimitive.Title>
          {children}
        </div>
      </DialogPrimitive.Content>
    </DialogPrimitive.Root>
  );
}
