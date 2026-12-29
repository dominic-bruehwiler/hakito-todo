import { toast } from "sonner";
import { t } from "./i18n";

export const reportError = (error: unknown) =>
  toast.error(
    t("failed", {
      message: error instanceof Error ? error.message : String(error),
    }),
  );
