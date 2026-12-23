/** Reading stats: day maths, streaks, the reading clock, the store and the history backfill. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { openSqlJsDb } from "./db/sqljs";
import { runMigrations } from "./db/migrate";
import type { SqlDb } from "./db/sql";
import { statsMigrations } from "./stats/schema";
import { StatsStore } from "./stats/store";
import { ReadingClock, IDLE_MS } from "./shared/stats/clock";
import { addDays, computeStreak, dayKey, isDayKey, weekdayOf } from "./shared/stats/compute";
import type { DayTotal } from "./shared/stats/types";

const day = (d: string, seconds = 600): DayTotal => ({ day: d, seconds, pages: 1 });
const TODAY = new Date(2026, 11, 23, 12);

async function statsDb(before?: (db: SqlDb) => void): Promise<SqlDb> {
  const db = await openSqlJsDb();
  db.exec("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL); CREATE TABLE items (filePath TEXT, view TEXT);");
  before?.(db);
  assert.deepEqual(runMigrations(db, [{ area: "stats", migrations: statsMigrations }], () => {}).errors, []);
  return db;
}

test("day keys: leap years, year ends, weekdays, invalid dates", () => {
  assert.equal(addDays("2028-02-28", 1), "2028-02-29");
  assert.equal(addDays("2027-01-01", -1), "2026-12-31");
  assert.equal(weekdayOf("2026-12-21"), 0);
  assert.equal(weekdayOf("2026-12-27"), 6);
  assert.ok(!isDayKey("2026-02-30"));
  assert.ok(!isDayKey("2026-2-3"));
});

test("streak: today pending keeps it, a missed day breaks it, under a minute doesn't count", () => {
  const run = [day("2026-12-20"), day("2026-12-21"), day("2026-12-22")];
  assert.deepEqual(computeStreak(run, "2026-12-23"), { current: 3, best: 3, readToday: false });
  assert.deepEqual(computeStreak([...run, day("2026-12-23")], "2026-12-23"), { current: 4, best: 4, readToday: true });
  assert.deepEqual(computeStreak(run, "2026-12-24"), { current: 0, best: 3, readToday: false });
  assert.deepEqual(computeStreak([...run, day("2026-12-23", 59)], "2026-12-23"), { current: 3, best: 3, readToday: false });
  assert.deepEqual(computeStreak([], "2026-12-23"), { current: 0, best: 0, readToday: false });
});

const run = (clock: ReadingClock, from: number, to: number, state: { focused: boolean; listening: boolean }) => {
  for (let t = from + 5000; t <= to; t += 5000) clock.tick(t, state);
};
const seconds = (clock: ReadingClock) => clock.take().reduce((n, e) => n + e.seconds, 0);

test("clock: counts focused reading, stops when idle or unfocused, counts read-aloud anywhere", () => {
  const on = { focused: true, listening: false };
  const c = new ReadingClock(0, () => "2026-12-23");
  run(c, 0, 60_000, on);
  assert.equal(seconds(c), 60);
  run(c, 60_000, 120_000, { focused: false, listening: false });
  assert.equal(seconds(c), 0);
  run(c, 120_000, IDLE_MS + 600_000, on);
  assert.equal(seconds(c), (IDLE_MS - 120_000) / 1000, "idle time is cut at the limit");
  const t = IDLE_MS + 600_000;
  run(c, t, t + 60_000, { focused: false, listening: true });
  assert.equal(seconds(c), 60);
});

test("clock: sleep isn't credited, pages count once, fractions carry over, days split", () => {
  const c = new ReadingClock(0, (ms) => (ms < 10_000 ? "2026-12-22" : "2026-12-23"));
  c.tick(1500, { focused: true, listening: true });
  c.page("0:0", 1500);
  c.page("0:0", 1600);
  assert.deepEqual(c.take(), [{ day: "2026-12-22", seconds: 1, pages: 1 }]);
  c.tick(2000, { focused: true, listening: true });
  assert.deepEqual(c.take(), [{ day: "2026-12-22", seconds: 1, pages: 0 }]);
  c.tick(12_000, { focused: true, listening: true });
  assert.deepEqual(c.take(), [{ day: "2026-12-23", seconds: 10, pages: 0 }]);
  c.tick(8 * 3600_000, { focused: true, listening: true });
  assert.deepEqual(c.take(), []);
});

test("store: flushes add up, bad entries are ignored, ranges and goal", async () => {
  const store = new StatsStore(await statsDb(), () => TODAY);
  store.log([
    { filePath: "/a", title: "A", day: "2026-12-23", seconds: 60, pages: 2 },
    { filePath: "/a", title: "", day: "2026-12-23", seconds: 30, pages: 1 },
    { filePath: "/b", title: "B", day: "2026-11-30", seconds: 500, pages: 9 },
    { filePath: "/b", title: "B", day: "nope", seconds: 500, pages: 9 },
    { filePath: "", title: "", day: "2026-12-23", seconds: 500, pages: 9 },
    { filePath: "/c", title: "C", day: "2026-12-23", seconds: NaN, pages: -4 },
  ]);
  const o = store.overview();
  assert.equal(o.today, "2026-12-23");
  assert.equal(o.todaySeconds, 90);
  assert.equal(o.todayPages, 3);
  assert.equal(o.goalMinutes, 20);
  assert.deepEqual(o.years, [2026]);
  assert.deepEqual(store.books("week").map((b) => [b.title, b.seconds]), [["A", 90]]);
  assert.deepEqual(store.books("month").map((b) => b.title), ["B", "A"]);
  assert.equal(store.setGoal(1), 5);
  assert.equal(store.setGoal(45), 45);
  assert.equal(store.overview().goalMinutes, 45);
  assert.throws(() => store.setGoal(NaN));
});

test("year review: totals, best day, months, finished books from both sources", async () => {
  const db = await statsDb((d) => {
    d.exec("INSERT INTO items VALUES ('/a', 'finished'), ('/b', 'completed'), ('/c', 'reading');");
    d.exec("CREATE TABLE item_shelf (file_path TEXT PRIMARY KEY, rating REAL, finished_at INTEGER);");
  });
  db.run("INSERT INTO item_shelf VALUES ('/b', 4, ?)", [new Date(2025, 5, 1).getTime()]);
  const store = new StatsStore(db, () => TODAY);
  store.log([
    { filePath: "/a", title: "A", day: "2025-12-31", seconds: 900, pages: 5 },
    { filePath: "/a", title: "A", day: "2026-01-01", seconds: 600, pages: 5 },
    { filePath: "/b", title: "B", day: "2026-01-02", seconds: 1200, pages: 5 },
    { filePath: "/c", title: "C", day: "2026-03-02", seconds: 30, pages: 1 },
  ]);
  const y = store.year(2026);
  assert.equal(y.seconds, 1830);
  assert.equal(y.activeDays, 3);
  assert.equal(y.books, 2);
  assert.equal(y.longestStreak, 2);
  assert.equal(y.finished, 1, "/a by shelf; /b has a 2025 finish date");
  assert.equal(store.year(2025).finished, 1);
  assert.equal(y.bestDay?.day, "2026-01-02");
  assert.equal(y.months[0], 1800);
  assert.deepEqual(y.topBooks.map((b) => b.title), ["B", "A", "C"]);
  assert.equal(store.year(2020).bestDay, null);
});

test("backfill: estimates time from old page views once and leaves them alone", async () => {
  const db = await statsDb((d) => {
    d.exec(`CREATE TABLE reading_activity (id INTEGER PRIMARY KEY, filePath TEXT, title TEXT, chapterIndex INTEGER, pageIndex INTEGER, timestamp TEXT);
      INSERT INTO reading_activity (filePath, title, chapterIndex, pageIndex, timestamp) VALUES
        ('/a', 'A', 0, 0, '2026-12-01 12:00:00'),
        ('/a', 'A', 0, 1, '2026-12-01 12:01:00'),
        ('/a', 'A', 0, 0, '2026-12-01 12:11:00'),
        ('/a', 'A', 0, 1, 'garbage');`);
  });
  const expected = dayKey(new Date(Date.UTC(2026, 11, 1, 12)));
  // 60s, then a 10 minute gap capped at 180s, then 30s for the last page.
  assert.deepEqual(db.all("SELECT day, seconds, pages FROM reading_days"), [{ day: expected, seconds: 270, pages: 2 }]);
  runMigrations(db, [{ area: "stats", migrations: statsMigrations }], () => {});
  assert.equal(db.get<{ s: number }>("SELECT SUM(seconds) AS s FROM reading_days")?.s, 270);
  assert.equal(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM reading_activity")?.n, 4);
});
