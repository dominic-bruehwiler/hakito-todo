/**
 * Dropdown and context menus. Both Radix primitives have the same parts, so
 * one set of items works in either: `<MenuItem>` reads the kind from context.
 */
import { Check, ChevronRight } from "lucide-react";
import { ContextMenu as Context, DropdownMenu as Dropdown } from "radix-ui";
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  useContext,
} from "react";
import { cn } from "@/lib/utils";

const Kind = createContext<"dropdown" | "context">("dropdown");
const useParts = () =>
  useContext(Kind) === "context"
    ? (Context as unknown as typeof Dropdown)
    : Dropdown;

const panel =
  "z-50 max-h-(--radix-popper-available-height) min-w-52 scroller animate-pop rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg";
const item =
  "relative flex select-none items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm outline-none pointer-coarse:py-2.5 data-[highlighted]:bg-accent data-[state=open]:bg-accent data-[disabled]:pointer-events-none data-[disabled]:opacity-40 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground";

export function DropdownMenu({
  trigger,
  children,
  align = "end",
}: {
  trigger: ReactNode;
  children: ReactNode;
  align?: "start" | "end";
}) {
  return (
    <Kind value="dropdown">
      <Dropdown.Root>
        <Dropdown.Trigger asChild>{trigger}</Dropdown.Trigger>
        <Dropdown.Portal>
          <Dropdown.Content
            align={align}
            sideOffset={4}
            collisionPadding={8}
            className={panel}
          >
            {children}
          </Dropdown.Content>
        </Dropdown.Portal>
      </Dropdown.Root>
    </Kind>
  );
}

export function ContextMenu({
  trigger,
  children,
  onOpenChange,
}: {
  trigger: ReactNode;
  children: ReactNode;
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <Kind value="context">
      <Context.Root onOpenChange={onOpenChange}>
        <Context.Trigger asChild>{trigger}</Context.Trigger>
        <Context.Portal>
          <Context.Content collisionPadding={8} className={panel}>
            {children}
          </Context.Content>
        </Context.Portal>
      </Context.Root>
    </Kind>
  );
}

interface ItemProps extends Omit<
  ComponentProps<typeof Dropdown.Item>,
  "onSelect"
> {
  icon?: ReactNode;
  hint?: ReactNode;
  checked?: boolean;
  destructive?: boolean;
  onSelect: () => void;
}

export function MenuItem({
  icon,
  hint,
  checked,
  destructive,
  className,
  children,
  onSelect,
  ...props
}: ItemProps) {
  const Parts = useParts();
  return (
    <Parts.Item
      className={cn(
        item,
        destructive && "text-destructive [&_svg]:text-destructive",
        className,
      )}
      onSelect={() => onSelect()}
      {...props}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {hint && <span className="text-muted-foreground text-xs">{hint}</span>}
      {checked && <Check />}
    </Parts.Item>
  );
}

export function MenuSub({
  icon,
  label,
  children,
}: {
  icon?: ReactNode;
  label: string;
  children: ReactNode;
}) {
  const Parts = useParts();
  return (
    <Parts.Sub>
      <Parts.SubTrigger className={item}>
        {icon}
        <span className="flex-1">{label}</span>
        <ChevronRight />
      </Parts.SubTrigger>
      <Parts.Portal>
        <Parts.SubContent collisionPadding={8} className={panel}>
          {children}
        </Parts.SubContent>
      </Parts.Portal>
    </Parts.Sub>
  );
}

export function MenuSeparator() {
  const Parts = useParts();
  return <Parts.Separator className="-mx-1 my-1 h-px bg-border" />;
}

export function MenuLabel({ children }: { children: ReactNode }) {
  const Parts = useParts();
  return (
    <Parts.Label className="px-2.5 py-1.5 text-muted-foreground text-xs">
      {children}
    </Parts.Label>
  );
}
