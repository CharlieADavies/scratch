import { treaty } from "@elysiajs/eden";
import type { createApp } from "@lap-tracker/app";
import type { requestSchemas } from "@lap-tracker/schemas";
import type { Elysia } from "elysia";
import type { z } from "zod";
import { workerFetch } from "../transport";

type Schemas = ReturnType<typeof requestSchemas>;

// Elysia types a request body as what its schema resolves to, which for lap-tracker is the change
// to store. These are the bodies as they are sent.
type Bodies = {
  stopwatch: {
    start: { post: z.input<Schemas["startStopwatch"]> };
    lap: { post: z.input<Schemas["lapStopwatch"]> };
    end: { post: z.input<Schemas["endStopwatch"]> };
  };
  alarm: { add: { post: z.input<Schemas["addAlarm"]> } };
  reminder: { add: { post: z.input<Schemas["addReminder"]> } };
};

type WithBodies<Routes, Bodies> = {
  [Key in keyof Routes]: Key extends "body"
    ? Bodies
    : Key extends keyof Bodies
      ? WithBodies<Routes[Key], Bodies[Key]>
      : Routes[Key];
};

type App =
  ReturnType<typeof createApp> extends Elysia<infer Base, infer Singleton, infer Definitions, infer Metadata, infer Routes, infer Ephemeral, infer Volatile>
    ? Elysia<Base, Singleton, Definitions, Metadata, WithBodies<Routes, Bodies>, Ephemeral, Volatile>
    : never;

const worker = new Worker(new URL("../worker/index.ts", import.meta.url), { type: "module" });

/** lap-tracker's API, served by the worker. */
export const api = treaty<App>(location.origin, {
  fetcher: workerFetch(worker) as typeof fetch,
  // Leave instants as the strings the API's types say they are.
  parseDate: false,
});
