import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const [source] = process.argv.slice(2);
if (!source) {
  console.error("usage: npm run check-spec -- <path to the Console's sandboxes.v1.yaml>");
  process.exit(2);
}
const vendored = fileURLToPath(new URL("../spec/sandboxes.v1.yaml", import.meta.url));
if (readFileSync(source, "utf8") !== readFileSync(vendored, "utf8")) {
  console.error("spec/sandboxes.v1.yaml differs from the Console's copy; copy it again");
  process.exit(1);
}
console.log("spec/sandboxes.v1.yaml matches the Console's copy");
