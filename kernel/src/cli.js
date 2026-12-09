import { doctor } from "./doctor.js";

const command = process.argv[2] ?? "doctor";

if (command !== "doctor") {
  process.stderr.write(`unknown command: ${command}\n`);
  process.exit(2);
}

try {
  const report = await doctor();
  process.stdout.write(`${JSON.stringify(report)}\n`);
} catch (error) {
  const message = error instanceof Error ? error.stack ?? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exit(1);
}
