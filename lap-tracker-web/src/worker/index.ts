import { createApp } from "@lap-tracker/app";
import { openStore } from "@lap-tracker/store";
import { serveMessages } from "../transport";
import { withDatabases } from "./bun-sqlite";

// The database is only open for the length of a request, so the store and the app over it are too.
serveMessages((request) =>
  withDatabases(async () => createApp(openStore("/lap-tracker.sqlite", Date.now), Date.now).handle(request)),
);
