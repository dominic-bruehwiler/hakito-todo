import { lazy, Suspense, useEffect } from "react";
import { Toaster } from "sonner";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { DragDrop } from "@/features/drag-drop";
import { Login } from "@/features/login";
import { Sidebar } from "@/features/sidebar";
import { TaskDetail } from "@/features/task-detail";
import { TaskView } from "@/features/task-view";
import { t } from "@/lib/i18n";
import { startReminders } from "@/lib/reminders";
import { navigate, useRoute } from "@/lib/router";
import { startShortcuts } from "@/lib/shortcuts";
import { clearSelection, useUi } from "@/lib/ui-state";
import { cn } from "@/lib/utils";
import { isSmartView } from "@/model/types";
import { useStore } from "@/store/store";

const Dialogs = lazy(() => import("@/features/dialogs"));

export function App({ signInError }: { signInError: string | null }) {
  const signedIn = useStore((s) => s.account !== null);
  const theme = useUi((s) => s.theme);
  const needsDialogs = useUi((s) => s.dialog !== null || s.confirm !== null);
  return (
    <>
      {signedIn ? <Workspace /> : <Login initialError={signInError} />}
      {needsDialogs && (
        <Suspense>
          <Dialogs />
        </Suspense>
      )}
      {/* The offset keeps toasts above the add bar. */}
      <Toaster
        theme={theme}
        position="bottom-center"
        offset={{ bottom: 80 }}
        mobileOffset={{ bottom: 80 }}
      />
    </>
  );
}

function Workspace() {
  const route = useRoute();
  const sidebarOpen = useUi((s) => s.sidebarOpen);
  const known = useStore((s) => {
    const { view } = route;
    return (
      !view ||
      view === "search" ||
      isSmartView(view) ||
      s.lists.some((l) => l.id === view)
    );
  });
  const loaded = useStore((s) => s.lists.length > 0);
  const viewId = route.view ?? "myday";

  useEffect(startShortcuts, []);
  useEffect(startReminders, []);
  useEffect(clearSelection, [viewId]);
  useEffect(() => {
    // The open list was deleted, here or on another device.
    if (!known && loaded) navigate({}, true);
  }, [known, loaded]);

  return (
    <DragDrop>
      <div className="flex h-full">
        {/* Phones show either the lists or one view; from `md` on both are visible. */}
        <Sidebar
          viewId={route.view}
          className={cn(
            "w-full md:w-68 md:shrink-0 md:border-r",
            route.view && "max-md:hidden",
            !sidebarOpen && "md:hidden",
          )}
        />
        <div
          className={cn("flex min-w-0 flex-1", !route.view && "max-md:hidden")}
        >
          <TaskView route={route} viewId={viewId} />
          {route.taskId && (
            <TaskDetail key={route.taskId} taskId={route.taskId} />
          )}
        </div>
      </div>
    </DragDrop>
  );
}

/** Shown when another tab holds the lock. */
export function OtherTab({ onUseHere }: { onUseHere: () => void }) {
  return (
    <main className="flex h-full flex-col items-center justify-center gap-5 p-6 text-center">
      <Logo className="size-12" />
      <p>{t("otherTab")}</p>
      <Button onClick={onUseHere}>{t("useHere")}</Button>
    </main>
  );
}
