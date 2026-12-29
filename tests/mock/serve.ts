/** Standalone mock with sample data: `bun run mock`, then start the app with the URLs from `.env.example`. */
import { addDays, today } from "@/lib/dates";
import { createMock } from "./graph";

const mock = createMock();
const due = (days: number) => ({
  dateTime: `${addDays(today(), days)}T00:00:00.0000000`,
  timeZone: "UTC",
});
const work = mock.addList("💼 Work");
const home = mock.addList("🏠 Home", "none", true);
mock.addTask(mock.defaultList.id, {
  title: "Renew passport",
  dueDateTime: due(-2),
  importance: "high",
});
mock.addTask(mock.defaultList.id, {
  title: "Call the dentist",
  dueDateTime: due(0),
});
mock.addTask(work.id, {
  title: "Prepare quarterly review #work",
  dueDateTime: due(1),
  categories: ["Blue category"],
  body: { content: "Numbers are in the shared folder.", contentType: "text" },
  checklistItems: [
    {
      id: "s1",
      displayName: "Collect numbers",
      isChecked: true,
      createdDateTime: "2026-01-01T08:00:00Z",
    },
    {
      id: "s2",
      displayName: "Draft slides",
      isChecked: false,
      createdDateTime: "2026-01-01T09:00:00Z",
    },
  ],
});
mock.addTask(home.id, { title: "Water the plants", dueDateTime: due(3) });
mock.addTask(home.id, {
  title: "Fix the bike light",
  status: "completed",
  completedDateTime: due(-1),
});

const server = Bun.serve({
  port: Number(process.env.MOCK_PORT ?? 4000),
  fetch: mock.app.fetch,
});
console.log(`Mock Microsoft services at ${server.url}`);
