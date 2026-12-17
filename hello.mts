import { runAgent } from "@future-agi/omega-core";

const result = await runAgent(
  { name: "Greeter", instructions: "Answer in one short sentence.", model: "google:gemini-3.5-flash-lite" },
  "Reply with exactly: Omega is working.",
);
console.log(result.content);
