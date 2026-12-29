/** Settings, shortcut help and the shared confirmation dialog. */
import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Segmented, Switch } from "@/components/ui/controls";
import { Dialog } from "@/components/ui/dialog";
import { type Language, t } from "@/lib/i18n";
import { modKey, notificationsAllowed } from "@/lib/platform";
import { applyTheme, useUi } from "@/lib/ui-state";
import { SMART_VIEWS } from "@/model/types";
import { setApp } from "@/store/actions";
import { flush } from "@/store/persistence";
import { usePrefs, useStore } from "@/store/store";
import { RestoreBackupButton, SaveBackupButton } from "./backup";

const closeDialog = () => useUi.setState({ dialog: null });

export default function Dialogs() {
  const dialog = useUi((s) => s.dialog);
  const request = useUi((s) => s.confirm);
  const dismiss = () => useUi.setState({ confirm: null });
  return (
    <>
      <Dialog
        open={dialog === "settings"}
        onOpenChange={closeDialog}
        title={t("settings")}
      >
        <SettingsForm />
      </Dialog>
      <Dialog
        open={dialog === "shortcuts"}
        onOpenChange={closeDialog}
        title={t("shortcuts")}
      >
        <Shortcuts />
      </Dialog>
      <Dialog
        open={!!request}
        onOpenChange={dismiss}
        title={request?.title ?? ""}
        description={request?.description}
      >
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={dismiss}>
            {t("cancel")}
          </Button>
          <Button
            variant="destructive"
            autoFocus
            onClick={() => {
              dismiss();
              request?.onConfirm();
            }}
          >
            {request?.action}
          </Button>
        </div>
      </Dialog>
    </>
  );
}

function Setting({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-9 items-center justify-between gap-4 text-sm">
      <span>
        {label}
        {hint && (
          <span className="block text-muted-foreground text-xs">{hint}</span>
        )}
      </span>
      {children}
    </div>
  );
}

/** Switch backed by localStorage, for settings that belong to this device. */
function useDeviceFlag(key: string): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(localStorage.getItem(key) !== "off");
  return [
    on,
    (next) => {
      localStorage.setItem(key, next ? "on" : "off");
      setOn(next);
    },
  ];
}

function SettingsForm() {
  const { app } = usePrefs();
  const local = useStore((s) => s.mode === "local");
  const theme = useUi((s) => s.theme);
  const [sound, setSound] = useDeviceFlag("hakito.sound");
  const [reminders, setReminders] = useDeviceFlag("hakito.reminders");
  const language = (localStorage.getItem("hakito.language") ??
    "system") as Language;
  const flags = [
    "addOnTop",
    "starredToTop",
    "confirmDelete",
    "dueInMyDay",
    "smartDates",
  ] as const;
  return (
    <div className="scroller -mx-6 flex flex-col gap-2 px-6">
      <h3 className="font-medium text-muted-foreground text-xs">
        {t("general")}
      </h3>
      {flags.map((key) => (
        <Setting key={key} label={t(key)}>
          <Switch
            aria-label={t(key)}
            checked={app[key]}
            onCheckedChange={(on) => setApp({ [key]: on })}
          />
        </Setting>
      ))}
      <Setting label={t("sound")}>
        <Switch
          aria-label={t("sound")}
          checked={sound}
          onCheckedChange={setSound}
        />
      </Setting>
      <Setting label={t("notifications")} hint={t("notificationsHint")}>
        <Switch
          aria-label={t("notifications")}
          checked={reminders}
          onCheckedChange={async (on) => {
            setReminders(on);
            if (on && !(await notificationsAllowed(true)))
              toast(t("notificationsDenied"));
          }}
        />
      </Setting>
      <h3 className="mt-3 font-medium text-muted-foreground text-xs">
        {t("appearance")}
      </h3>
      <Setting label={t("theme")}>
        <Segmented
          label={t("theme")}
          value={theme}
          onChange={applyTheme}
          options={[
            { value: "system", label: t("system") },
            { value: "light", label: t("light") },
            { value: "dark", label: t("dark") },
          ]}
        />
      </Setting>
      <Setting label={t("language")}>
        <Segmented
          label={t("language")}
          value={language}
          onChange={async (next) => {
            localStorage.setItem("hakito.language", next);
            // Reloading would discard changes that could not be saved.
            if (await flush()) location.reload();
          }}
          options={[
            { value: "system", label: t("system") },
            { value: "de", label: "Deutsch" },
            { value: "en", label: "English" },
          ]}
        />
      </Setting>
      <h3 className="mt-3 font-medium text-muted-foreground text-xs">
        {t("smartLists")}
      </h3>
      {SMART_VIEWS.filter((view) => view !== "myday").map((view) => (
        <Setting key={view} label={t(view)}>
          <Switch
            aria-label={t(view)}
            checked={!app.hiddenViews.includes(view)}
            onCheckedChange={(on) =>
              setApp({
                hiddenViews: on
                  ? app.hiddenViews.filter((v) => v !== view)
                  : [...app.hiddenViews, view],
              })
            }
          />
        </Setting>
      ))}
      {local && (
        <>
          <h3 className="mt-3 font-medium text-muted-foreground text-xs">
            {t("backup")}
          </h3>
          <p className="text-muted-foreground text-xs">{t("backupHint")}</p>
          <div className="flex flex-wrap gap-2">
            <SaveBackupButton variant="outline" size="sm" />
            <RestoreBackupButton variant="outline" size="sm" />
          </div>
        </>
      )}
      <p className="mt-3 text-muted-foreground text-xs">
        Hakito {process.env.APP_VERSION}
      </p>
    </div>
  );
}

function Shortcuts() {
  const rows = [
    ["N", t("keyNew")],
    [`/  ${modKey}F`, t("keySearch")],
    ["↑  ↓", t("keyMove")],
    [`${modKey}D`, t("keyDone")],
    [`${modKey}K`, t("keyMyDay")],
    [`${modKey}I`, t("keyStar")],
    ["⌫", t("deleteTask")],
    [`${modKey}1–5`, t("keyViews")],
    [`${modKey}B`, t("keySidebar")],
    ["Esc", t("closeDetails")],
    ["?", t("keyHelp")],
  ];
  return (
    <dl className="scroller grid grid-cols-[1fr_auto] items-center gap-y-2 text-sm">
      {rows.map(([keys, label]) => (
        <div key={label} className="contents">
          <dt>{label}</dt>
          <dd>
            <kbd className="rounded-md border bg-muted px-2 py-0.5 font-sans text-xs">
              {keys}
            </kbd>
          </dd>
        </div>
      ))}
    </dl>
  );
}
