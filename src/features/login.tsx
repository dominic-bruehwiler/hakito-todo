import { useState } from "react";
import { signIn } from "@/auth";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/controls";
import { customClientId, hasBuiltInClientId, saveClientId } from "@/lib/config";
import { t } from "@/lib/i18n";
import { isTauri } from "@/lib/platform";
import { openAccount, openLocal } from "@/store/session";
import { RestoreBackupButton } from "./backup";

const CLIENT_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function Login({ initialError }: { initialError: string | null }) {
  const [clientId, setClientId] = useState(customClientId);
  const [askId, setAskId] = useState(clientId !== "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialError);

  // Empty means the built-in ID, if this copy has one.
  const validId = clientId.trim()
    ? CLIENT_ID.test(clientId.trim())
    : hasBuiltInClientId;

  const start = async () => {
    if (!validId) return setAskId(true);
    saveClientId(clientId);
    setBusy(true);
    setError(null);
    try {
      await signIn();
      // In the browser the page is already on its way to Microsoft.
      if (isTauri) await openAccount();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setBusy(false);
    }
  };

  return (
    <main className="scroller flex h-full flex-col items-center justify-center p-6">
      <div className="flex w-full max-w-sm flex-col">
        <Logo className="mb-6 size-14" />
        <h1 className="font-semibold text-4xl tracking-tight">Hakito</h1>
        <p className="mt-1 mb-8 text-lg text-muted-foreground">
          {t("tagline")}
        </p>
        {askId && (
          <label className="mb-4 flex animate-fade flex-col gap-1.5 text-sm">
            {t("clientId")}
            <Input
              autoFocus
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              spellCheck={false}
              placeholder="00000000-0000-0000-0000-000000000000"
            />
            <span className="text-muted-foreground text-xs">
              {t(hasBuiltInClientId ? "clientIdOptional" : "clientIdHint")}
            </span>
          </label>
        )}
        {error && (
          <p role="alert" className="mb-4 text-destructive text-sm">
            {t("signInFailed", { message: error })}
          </p>
        )}
        <Button
          className="h-11"
          onClick={start}
          disabled={busy || (askId && !validId)}
        >
          {busy ? t("signingIn") : t("signIn")}
        </Button>
        <Button variant="ghost" className="mt-2 h-11" onClick={openLocal}>
          {t("tryLocal")}
        </Button>
        <p className="mt-3 text-center text-muted-foreground text-xs">
          {t("localHint")}
        </p>
        <RestoreBackupButton
          variant="ghost"
          size="sm"
          className="mt-3 self-center text-muted-foreground"
        />
        {!askId && (
          <Button
            variant="ghost"
            size="sm"
            className="self-center text-muted-foreground"
            onClick={() => setAskId(true)}
          >
            {t("ownClientId")}
          </Button>
        )}
      </div>
    </main>
  );
}
