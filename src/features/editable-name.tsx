import { cn } from "@/lib/utils";

/** Text field for renaming in place. Enter or blur saves, Escape keeps the old value. */
export function EditableName({
  value,
  onSave,
  className,
}: {
  value: string;
  onSave: (value: string) => void;
  className?: string;
}) {
  return (
    <input
      autoFocus
      defaultValue={value}
      maxLength={120}
      onFocus={(e) => e.target.select()}
      onBlur={(e) => onSave(e.target.value.trim())}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") e.currentTarget.value = value;
        if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
      }}
      className={cn("w-full min-w-0 rounded-md bg-accent px-2", className)}
    />
  );
}
