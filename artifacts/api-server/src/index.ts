import "./lib/env";
import app from "./app";
import { logger } from "./lib/logger";
import { dispatchDueReminders } from "./lib/reminders";

const rawPort = process.env["PORT"] || "5000";

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, "0.0.0.0", () => {
  logger.info({ port, host: "0.0.0.0" }, "Server listening on 0.0.0.0");

  // مجدول خفيف الوزن للتذكيرات الذكية (يعمل بكاش ٥ دقائق لتقليل استهلاك قاعدة البيانات)
  setTimeout(() => {
    void dispatchDueReminders().catch(() => undefined);
  }, 15_000);
  setInterval(() => {
    void dispatchDueReminders().catch(() => undefined);
  }, 60_000);
});
