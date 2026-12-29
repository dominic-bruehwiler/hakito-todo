import { X } from "lucide-react";
import { Dialog as Primitive } from "radix-ui";
import type { ReactNode } from "react";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  className?: string;
  children?: ReactNode;
}

/** Centred dialog; on phones it sits at the bottom edge. */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  className,
  children,
}: DialogProps) {
  return (
    <Primitive.Root open={open} onOpenChange={onOpenChange}>
      <Primitive.Portal>
        <Primitive.Overlay className="fixed inset-0 z-50 animate-fade bg-black/40" />
        <Primitive.Content
          {...(description ? {} : { "aria-describedby": undefined })}
          className={cn(
            "fixed inset-x-0 bottom-0 z-50 flex max-h-[88dvh] animate-pop flex-col gap-4 rounded-t-2xl border bg-popover p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-xl focus:outline-none",
            "sm:inset-auto sm:top-1/2 sm:left-1/2 sm:w-full sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl",
            className,
          )}
        >
          <div className="pr-8">
            <Primitive.Title className="font-semibold text-lg leading-snug">
              {title}
            </Primitive.Title>
            {description && (
              <Primitive.Description className="mt-1 text-muted-foreground text-sm">
                {description}
              </Primitive.Description>
            )}
          </div>
          {children}
          <Primitive.Close
            aria-label={t("close")}
            className="absolute top-4 right-4 rounded-md p-2 text-muted-foreground hover:bg-accent"
          >
            <X className="size-4" />
          </Primitive.Close>
        </Primitive.Content>
      </Primitive.Portal>
    </Primitive.Root>
  );
}
