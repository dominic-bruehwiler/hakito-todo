/** Saving and restoring a backup file; only offered without an account. */
import { type ComponentProps, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatDate, t } from "@/lib/i18n";
import { saveFile } from "@/lib/platform";
import { reportError } from "@/lib/report-error";
import { navigate } from "@/lib/router";
import { clearSelection, confirm, useUi } from "@/lib/ui-state";
import {
  type Backup,
  backupName,
  createBackup,
  readBackup,
  restoreBackup,
} from "@/store/backup";
import { useStore } from "@/store/store";

type Props = Omit<ComponentProps<typeof Button>, "onClick" | "disabled">;

export function SaveBackupButton(props: Props) {
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await saveFile(await createBackup(), backupName());
    } catch (error) {
      reportError(error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button {...props} disabled={busy} onClick={save}>
      {t("backupSave")}
    </Button>
  );
}

export function RestoreBackupButton(props: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      reportError(error);
    } finally {
      setBusy(false);
    }
  };
  const restore = (backup: Backup) =>
    run(async () => {
      // If saving failed, a message about that is already on screen.
      if (await restoreBackup(backup)) toast.success(t("backupRestored"));
      clearSelection();
      useUi.setState({ dialog: null });
      navigate({ view: "myday" });
    });
  const choose = (file: File) =>
    run(async () => {
      const backup = await readBackup(file);
      if (!useStore.getState().account) return restore(backup);
      confirm({
        title: t("backupConfirm"),
        description: t("backupConfirmHint", {
          date: formatDate(new Date(backup.createdAt), {
            dateStyle: "medium",
            timeStyle: "short",
          }),
          n: backup.tasks.length,
        }),
        action: t("backupRestore"),
        onConfirm: () => void restore(backup),
      });
    });

  return (
    <>
      <Button {...props} disabled={busy} onClick={() => input.current?.click()}>
        {t("backupRestore")}
      </Button>
      {/* No `accept`: iOS would grey out the unknown file type. */}
      <input
        ref={input}
        type="file"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void choose(file);
        }}
      />
    </>
  );
}
