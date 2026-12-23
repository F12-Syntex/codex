import type { SqlDb } from "../db/sql";
import {
  clampGoal, computeStreak, computeYear, dayKey, isDayKey, rangeStart, totalsByBook,
} from "../shared/stats/compute";
import {
  DEFAULT_GOAL_MINUTES,
  type BookDay, type BookTotal, type DayTotal, type ReadingLogEntry, type StatsOverview, type StatsRange, type YearReview,
} from "../shared/stats/types";
import { hasTable } from "./schema";

const GOAL_KEY = "readingGoalMinutes";
/** One flush covers well under a minute; anything near this is a bug, not reading. */
const MAX_FLUSH_SECONDS = 3600;
const MAX_FLUSH_PAGES = 1000;

const count = (v: unknown, max: number): number =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.floor(v))) : 0;

const DAY_COLUMNS = "day, file_path AS filePath, title, seconds, pages";

export class StatsStore {
  constructor(private readonly db: SqlDb, private readonly now: () => Date = () => new Date()) {}

  log(entries: readonly ReadingLogEntry[]): void {
    this.db.transaction(() => {
      for (const e of entries) {
        if (!e || typeof e.filePath !== "string" || !e.filePath || !isDayKey(e.day)) continue;
        const seconds = count(e.seconds, MAX_FLUSH_SECONDS);
        const pages = count(e.pages, MAX_FLUSH_PAGES);
        if (!seconds && !pages) continue;
        this.db.run(
          `INSERT INTO reading_days (day, file_path, title, seconds, pages, updated_at) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(day, file_path) DO UPDATE SET
             seconds = seconds + excluded.seconds, pages = pages + excluded.pages,
             title = CASE WHEN excluded.title != '' THEN excluded.title ELSE title END,
             updated_at = excluded.updated_at`,
          [e.day, e.filePath, typeof e.title === "string" ? e.title : "", seconds, pages, this.now().getTime()],
        );
      }
    });
  }

  goal(): number {
    if (!hasTable(this.db, "settings")) return DEFAULT_GOAL_MINUTES;
    const row = this.db.get<{ value: string }>("SELECT value FROM settings WHERE key = ?", [GOAL_KEY]);
    return clampGoal(row?.value) ?? DEFAULT_GOAL_MINUTES;
  }

  setGoal(minutes: unknown): number {
    const goal = clampGoal(minutes);
    if (goal === null) throw new Error("stats: goal must be a number of minutes");
    this.db.run("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", [GOAL_KEY, String(goal)]);
    return goal;
  }

  overview(): StatsOverview {
    const today = dayKey(this.now());
    const days = this.db.all<DayTotal>(
      "SELECT day, SUM(seconds) AS seconds, SUM(pages) AS pages FROM reading_days GROUP BY day ORDER BY day",
    );
    const t = days.find((d) => d.day === today);
    return {
      today,
      goalMinutes: this.goal(),
      todaySeconds: t?.seconds ?? 0,
      todayPages: t?.pages ?? 0,
      streak: computeStreak(days, today),
      days,
      years: [...new Set(days.map((d) => Number(d.day.slice(0, 4))))].sort((a, b) => b - a),
    };
  }

  books(range: StatsRange): BookTotal[] {
    const since = rangeStart(range, dayKey(this.now())) ?? "";
    return totalsByBook(
      this.db.all<BookDay>(`SELECT ${DAY_COLUMNS} FROM reading_days WHERE day >= ? ORDER BY day`, [since]),
    ).filter((b) => b.seconds > 0);
  }

  year(year: number): YearReview {
    const rows = this.db.all<BookDay>(
      `SELECT ${DAY_COLUMNS} FROM reading_days WHERE day >= ? AND day <= ? ORDER BY day`,
      [`${year}-01-01`, `${year}-12-31`],
    );
    return computeYear(year, rows, this.finishedIn(year));
  }

  /**
   * Books finished in a year. Exact dates come from `item_shelf` when the library records them;
   * other books on a Finished shelf count in the year they were last read.
   */
  private finishedIn(year: number): number {
    const files = new Set<string>();
    const dated = new Set<string>();
    if (hasTable(this.db, "item_shelf")) {
      const rows = this.db.all<{ file_path: string; finished_at: number }>(
        "SELECT file_path, finished_at FROM item_shelf WHERE finished_at IS NOT NULL",
      );
      for (const r of rows) {
        dated.add(r.file_path);
        if (new Date(Number(r.finished_at)).getFullYear() === year) files.add(r.file_path);
      }
    }
    if (hasTable(this.db, "items")) {
      const rows = this.db.all<{ filePath: string; last: string }>(
        `SELECT i.filePath, MAX(d.day) AS last FROM items i JOIN reading_days d ON d.file_path = i.filePath
         WHERE i.view IN ('finished', 'completed') GROUP BY i.filePath`,
      );
      for (const r of rows) if (!dated.has(r.filePath) && Number(r.last.slice(0, 4)) === year) files.add(r.filePath);
    }
    return files.size;
  }
}
