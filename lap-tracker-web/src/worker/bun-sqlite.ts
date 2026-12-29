import sqlite3InitModule, { type OpfsSAHPoolDatabase, type SAHPoolUtil, type Sqlite3Static, type SqlValue } from "@sqlite.org/sqlite-wasm";

// Stands in for `bun:sqlite` in the worker, where lap-tracker's store is compiled against it (see
// astro.config.ts). It covers the part of the API the store uses, over SQLite's WebAssembly build
// with its database file in the origin private file system (OPFS).

const NAME = "lap-tracker";

let sqlite3: Sqlite3Static;
let files: SAHPoolUtil;
let connections: OpfsSAHPoolDatabase[] = [];

async function acquireFiles() {
  if (files) return files.unpauseVfs();
  sqlite3 ??= await sqlite3InitModule();
  // Without `preserveOnInitFailure`, failing to open any one file deletes them all.
  return sqlite3.installOpfsSAHPoolVfs({ name: NAME, preserveOnInitFailure: true });
}

/**
 * Runs `use`, during which databases can be opened, and closes them again afterwards.
 *
 * Only one worker at a time can have the files open, and every tab has a worker. So each holds
 * them just for the length of one call, and the others wait their turn.
 */
export function withDatabases<Result>(use: () => Promise<Result>): Promise<Result> {
  return navigator.locks.request(NAME, async () => {
    files = await acquireFiles();
    try {
      return await use();
    } finally {
      for (const connection of connections) connection.close();
      connections = [];
      files.pauseVfs();
    }
  });
}

export class Database {
  readonly #connection: OpfsSAHPoolDatabase;

  constructor(path: string) {
    this.#connection = new files.OpfsSAHPoolDb(path);
    connections.push(this.#connection);
  }

  exec(sql: string) {
    this.#connection.exec(sql);
  }

  query<Row, Params extends SqlValue[]>(sql: string) {
    const connection = this.#connection;
    return {
      all: (...params: Params) => connection.selectObjects(sql, params) as Row[],
      run: (...params: Params) => {
        connection.exec({ sql, bind: params });
        return { lastInsertRowid: sqlite3.capi.sqlite3_last_insert_rowid(connection) };
      },
    };
  }

  transaction<Args extends unknown[], Result>(run: (...args: Args) => Result) {
    return (...args: Args): Result => this.#connection.transaction(() => run(...args));
  }
}
