/** Month calendar (react-day-picker). Loaded lazily because it is rarely needed. */
import { DayPicker } from "react-day-picker";
import { de, enUS } from "react-day-picker/locale";
import { language, weekStartsOn } from "@/lib/i18n";

export default function Calendar({
  selected,
  onSelect,
}: {
  selected?: Date;
  onSelect: (date: Date) => void;
}) {
  return (
    <DayPicker
      mode="single"
      required
      selected={selected}
      defaultMonth={selected}
      onSelect={onSelect}
      locale={language === "de" ? de : enUS}
      weekStartsOn={weekStartsOn}
      showOutsideDays
      className="p-2"
      classNames={{
        months: "relative",
        month_caption: "flex h-8 items-center px-2 font-medium text-sm",
        nav: "absolute top-0 right-0 flex gap-1",
        button_previous:
          "flex size-8 items-center justify-center rounded-lg hover:bg-accent",
        button_next:
          "flex size-8 items-center justify-center rounded-lg hover:bg-accent",
        chevron: "size-4 fill-muted-foreground",
        weekday: "size-9 font-normal text-muted-foreground text-xs",
        day: "p-0 text-center text-sm",
        day_button: "size-9 rounded-lg hover:bg-accent",
        today: "font-bold underline underline-offset-4",
        outside: "text-muted-foreground/50",
        selected: "[&>button]:bg-primary [&>button]:text-primary-foreground",
      }}
    />
  );
}
