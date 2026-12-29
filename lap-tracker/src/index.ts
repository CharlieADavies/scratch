import { createApp } from "./app";
import { openStore } from "./store";

const store = openStore(Bun.env.DB_PATH ?? "lap-tracker.sqlite", Date.now);
const app = createApp(store, Date.now).listen(Number(Bun.env.PORT ?? 3000));

console.log(`Timekeeper listening on ${app.server?.url}`);
