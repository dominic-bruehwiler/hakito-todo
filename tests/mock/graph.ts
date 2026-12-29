/**
 * In-memory stand-in for the Microsoft identity platform and Graph To Do. It
 * implements what the app uses, including PKCE checks, delta links, expiring
 * tokens and the next occurrence of repeating tasks.
 */
import { Hono } from "hono";
import { cors } from "hono/cors";
import type { GraphStep, GraphTask } from "@/graph/mapper";

interface MockTask extends GraphTask {
  listId: string;
  version: number;
  removed?: boolean;
  files: {
    id: string;
    name: string;
    size: number;
    contentType: string;
    contentBytes: string;
  }[];
}
interface MockList {
  id: string;
  displayName: string;
  isOwner: boolean;
  isShared: boolean;
  wellknownListName: string;
}

export function createMock() {
  const app = new Hono();
  let counter = 0;
  let version = 1;
  const nextId = (kind: string) => `AAMk${kind}${++counter}=`;
  const lists = new Map<string, MockList>();
  const tasks = new Map<string, MockTask>();
  const extensions = new Map<string, Record<string, unknown>>();
  const codes = new Map<string, string>();
  const tokens = new Set<string>();
  /** Requests as `METHOD path`, for assertions. */
  const log: string[] = [];
  /** Status codes returned for the next API requests instead of an answer. */
  const failures: { status: number; headers?: Record<string, string> }[] = [];

  const addList = (
    displayName: string,
    wellknownListName = "none",
    isShared = false,
  ) => {
    const list = {
      id: nextId("List"),
      displayName,
      isOwner: true,
      isShared,
      wellknownListName,
    };
    lists.set(list.id, list);
    return list;
  };
  const addTask = (listId: string, input: Partial<GraphTask>) => {
    const task: MockTask = {
      title: "",
      body: { content: "", contentType: "text" },
      importance: "normal",
      status: "notStarted",
      isReminderOn: false,
      categories: [],
      hasAttachments: false,
      createdDateTime: new Date().toISOString(),
      checklistItems: [],
      linkedResources: [],
      files: [],
      ...input,
      lastModifiedDateTime: new Date().toISOString(),
      id: nextId("Task"),
      listId,
      version: ++version,
    };
    tasks.set(task.id, task);
    return task;
  };
  const touch = (task: MockTask) => {
    task.version = ++version;
    task.lastModifiedDateTime = new Date().toISOString();
  };
  const publicTask = ({
    listId: _l,
    version: _v,
    removed,
    files: _f,
    ...task
  }: MockTask) =>
    removed ? { id: task.id, "@removed": { reason: "deleted" } } : task;

  const defaultList = addList("Tasks", "defaultList");

  app.use(
    cors({
      origin: "*",
      allowHeaders: [
        "authorization",
        "content-type",
        "prefer",
        "content-range",
      ],
    }),
  );

  // Identity platform -------------------------------------------------------
  app.get("/common/oauth2/v2.0/authorize", (c) => {
    const q = c.req.query();
    if (q.code_challenge_method !== "S256" || !q.redirect_uri || !q.state)
      return c.text("bad request", 400);
    const code = crypto.randomUUID();
    codes.set(code, q.code_challenge ?? "");
    return c.redirect(
      `${q.redirect_uri}?${new URLSearchParams({ code, state: q.state })}`,
    );
  });
  app.post("/common/oauth2/v2.0/token", async (c) => {
    const form = await c.req.parseBody();
    if (form.grant_type === "authorization_code") {
      const digest = new Bun.CryptoHasher("sha256")
        .update(String(form.code_verifier))
        .digest("base64url");
      if (codes.get(String(form.code)) !== digest) {
        return c.json(
          {
            error: "invalid_grant",
            error_description: "PKCE verification failed",
          },
          400,
        );
      }
      codes.delete(String(form.code));
    } else if (!String(form.refresh_token).startsWith("refresh-")) {
      return c.json(
        { error: "invalid_grant", error_description: "Refresh token expired" },
        400,
      );
    }
    const access = `access-${crypto.randomUUID()}`;
    tokens.add(access);
    return c.json({
      access_token: access,
      refresh_token: `refresh-${crypto.randomUUID()}`,
      expires_in: 3600,
    });
  });

  // Graph -------------------------------------------------------------------
  const api = new Hono();
  const fail = (code: string, status: 400 | 401 | 404) =>
    Response.json({ error: { code, message: code } }, { status });
  api.use(async (c, next) => {
    log.push(
      `${c.req.method} ${decodeURIComponent(c.req.path.replace("/v1.0", ""))}`,
    );
    const failure = failures.shift();
    if (failure) return new Response("{}", failure);
    if (!tokens.has(c.req.header("Authorization")?.slice(7) ?? ""))
      return fail("InvalidAuthenticationToken", 401);
    await next();
  });
  api.get("/me", (c) =>
    c.json({
      id: "user-1",
      displayName: "Mara Muster",
      mail: "mara@example.com",
    }),
  );

  api.get("/me/todo/lists", (c) => c.json({ value: [...lists.values()] }));
  api.post("/me/todo/lists", async (c) =>
    c.json(
      addList((await c.req.json<{ displayName: string }>()).displayName),
      201,
    ),
  );
  api.on(["PATCH", "DELETE"], "/me/todo/lists/:list", async (c) => {
    const list = lists.get(c.req.param("list"));
    if (!list) return fail("ErrorItemNotFound", 404);
    if (list.wellknownListName !== "none")
      return fail("ErrorInvalidRequest", 400);
    if (c.req.method === "PATCH")
      return c.json(Object.assign(list, await c.req.json()));
    lists.delete(list.id);
    for (const task of tasks.values())
      if (task.listId === list.id) tasks.delete(task.id);
    return c.body(null, 204);
  });

  api.get("/me/todo/lists/:list/extensions/:name", (c) => {
    const extension = extensions.get(c.req.param("list") + c.req.param("name"));
    return extension ? c.json(extension) : fail("ErrorItemNotFound", 404);
  });
  api.patch("/me/todo/lists/:list/extensions/:name", async (c) => {
    const key = c.req.param("list") + c.req.param("name");
    if (!extensions.has(key)) return fail("ErrorItemNotFound", 404);
    extensions.set(key, await c.req.json());
    return c.json(extensions.get(key) ?? {});
  });
  api.post("/me/todo/lists/:list/extensions", async (c) => {
    const body = await c.req.json<{ extensionName: string }>();
    extensions.set(c.req.param("list") + body.extensionName, body);
    return c.json(body, 201);
  });

  api.get("/me/todo/lists/:list/tasks/delta", (c) => {
    const listId = c.req.param("list");
    if (!lists.has(listId)) return fail("ErrorItemNotFound", 404);
    const token = c.req.query("$deltatoken");
    if (token === "expired") return fail("syncStateNotFound", 400);
    const since = Number(token ?? 0);
    const value = [...tasks.values()]
      .filter(
        (task) =>
          task.listId === listId &&
          task.version > since &&
          (since > 0 || !task.removed),
      )
      .map(publicTask);
    const url = new URL(c.req.url);
    url.search = `?$deltatoken=${version}`;
    return c.json({ value, "@odata.deltaLink": url.href });
  });
  api.post("/me/todo/lists/:list/tasks", async (c) => {
    if (!lists.has(c.req.param("list"))) return fail("ErrorItemNotFound", 404);
    return c.json(
      publicTask(addTask(c.req.param("list"), await c.req.json())),
      201,
    );
  });

  const path = "/me/todo/lists/:list/tasks/:task";
  const find = (id: string) => {
    const task = tasks.get(id);
    return task && !task.removed ? task : undefined;
  };
  api.get(path, (c) => {
    const task = find(c.req.param("task"));
    return task ? c.json(publicTask(task)) : fail("ErrorItemNotFound", 404);
  });
  api.patch(path, async (c) => {
    const task = find(c.req.param("task"));
    if (!task) return fail("ErrorItemNotFound", 404);
    const patch = (await c.req.json()) as Partial<GraphTask>;
    if (patch.recurrence && !patch.dueDateTime && !task.dueDateTime)
      return fail("invalidRequest", 400);
    const completes =
      patch.status === "completed" && task.status !== "completed";
    Object.assign(task, patch);
    if (completes) {
      task.completedDateTime = {
        dateTime: new Date().toISOString().replace("Z", "0000"),
        timeZone: "UTC",
      };
      if (task.recurrence)
        addTask(task.listId, {
          ...task,
          status: "notStarted",
          completedDateTime: null,
        });
    }
    touch(task);
    return c.json(publicTask(task));
  });
  api.delete(path, (c) => {
    const task = find(c.req.param("task"));
    if (!task) return fail("ErrorItemNotFound", 404);
    task.removed = true;
    touch(task);
    return c.body(null, 204);
  });

  api.post(`${path}/checklistItems`, async (c) => {
    const task = find(c.req.param("task"));
    if (!task) return fail("ErrorItemNotFound", 404);
    const step = {
      ...(await c.req.json<Omit<GraphStep, "id">>()),
      id: nextId("Step"),
      createdDateTime: new Date().toISOString(),
    };
    task.checklistItems?.push(step);
    touch(task);
    return c.json(step, 201);
  });
  api.on(["PATCH", "DELETE"], `${path}/checklistItems/:step`, async (c) => {
    const task = find(c.req.param("task"));
    const step = task?.checklistItems?.find(
      (s) => s.id === c.req.param("step"),
    );
    if (!task || !step) return fail("ErrorItemNotFound", 404);
    touch(task);
    if (c.req.method === "PATCH")
      return c.json(Object.assign(step, await c.req.json()));
    task.checklistItems = task.checklistItems?.filter((s) => s !== step);
    return c.body(null, 204);
  });
  api.post(`${path}/linkedResources`, async (c) => {
    const link = { ...(await c.req.json<object>()), id: nextId("Link") };
    find(c.req.param("task"))?.linkedResources?.push(link);
    return c.json(link, 201);
  });

  api.get(`${path}/attachments`, (c) =>
    c.json({
      value:
        find(c.req.param("task"))?.files.map(
          ({ contentBytes: _, ...file }) => file,
        ) ?? [],
    }),
  );
  api.post(`${path}/attachments`, async (c) => {
    const task = find(c.req.param("task"));
    if (!task) return fail("ErrorItemNotFound", 404);
    const body = await c.req.json<{
      name: string;
      contentType: string;
      contentBytes: string;
    }>();
    task.files.push({
      ...body,
      id: nextId("File"),
      size: atob(body.contentBytes).length,
    });
    task.hasAttachments = true;
    touch(task);
    return c.json({}, 201);
  });
  api.get(`${path}/attachments/:file/$value`, (c) => {
    const file = find(c.req.param("task"))?.files.find(
      (f) => f.id === c.req.param("file"),
    );
    return file
      ? c.body(
          Uint8Array.from(atob(file.contentBytes), (ch) => ch.charCodeAt(0)),
        )
      : fail("ErrorItemNotFound", 404);
  });
  api.delete(`${path}/attachments/:file`, (c) => {
    const task = find(c.req.param("task"));
    if (!task) return fail("ErrorItemNotFound", 404);
    task.files = task.files.filter((f) => f.id !== c.req.param("file"));
    task.hasAttachments = task.files.length > 0;
    touch(task);
    return c.body(null, 204);
  });

  app.route("/v1.0", api);
  return {
    app,
    lists,
    tasks,
    extensions,
    tokens,
    log,
    failures,
    addList,
    addTask,
    defaultList,
    find,
    touch,
  };
}
