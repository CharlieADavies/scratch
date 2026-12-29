import { createApp } from "./app";
import { openStore } from "./store";

const store = openStore(Bun.env.DB_PATH ?? "lap-tracker.sqlite");
const app = createApp(store, Date.now).listen(Number(Bun.env.PORT ?? 3000));

console.log(`Lap tracker listening on ${app.server?.url}`);
