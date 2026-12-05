// PreToolUse hook: stop Claude from reading secret .env files in this project.
// Blocks any tool call whose command/path/pattern mentions a .env file
// (.env, .env.local, apps/api/.env, ...). Only .env.example is allowed.
import { readFileSync } from "node:fs";

const input = JSON.parse(readFileSync(0, "utf8") || "{}");
const toolInput = input.tool_input ?? {};

const fields = ["command", "file_path", "path", "pattern", "glob", "notebook_path"]
  .map((key) => toolInput[key])
  .filter((value) => typeof value === "string");

// ".env" as a file name: preceded by start, a separator, quote, space or "=",
// optionally followed by ".something"; "process.env" etc. do not match.
const envFile = /(^|[\s/\\'"=*])\.env(\.[\w-]+)?(?=$|[\s'"/\\;|&)<>,*])/g;

const touchesSecretEnv = fields.some((text) =>
  [...text.matchAll(envFile)].some((match) => match[2] !== ".example"),
);

if (touchesSecretEnv) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason:
          "Blocked by project rule: Claude must never read .env files (they hold secrets). Only .env.example is allowed. Ask the user to check or edit the file themselves.",
      },
    }),
  );
}
