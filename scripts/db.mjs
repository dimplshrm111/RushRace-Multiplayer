import { dirname, resolve } from "node:path";
import { openRecordsDatabase } from "../src/lib/db.mjs";

const [command = "check", destination] = process.argv.slice(2);
if (!["init", "check", "backup"].includes(command) || (command !== "backup" && destination)) {
  console.error("Usage: db.mjs init|check|backup [destination]");
  process.exit(2);
}
let connection;
try {
  connection = openRecordsDatabase(undefined, { create: command === "init" });
  if (command === "backup") {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    console.log(`Backup saved: ${connection.backup(destination || resolve(dirname(connection.path), "backups", `rushrace-${stamp}.db`))}`);
  } else {
    console.log(JSON.stringify(connection.check()));
  }
} catch (error) {
  console.error(`Records database ${command} failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  connection?.close();
}
