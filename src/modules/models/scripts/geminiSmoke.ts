import { createModelProvider } from "../providerFactory";

async function main(): Promise<void> {
  if (!process.env.GEMINI_API_KEY) {
    console.log("Skipping Gemini smoke test: GEMINI_API_KEY is not set.");
    return;
  }

  const provider = createModelProvider();

  const text = await provider.generateText({
    systemInstruction: "You are a smoke test. Reply with a tiny confirmation.",
    messages: [{ role: "user", content: "Say ok." }],
    temperature: 0
  });
  console.log(`Text generation OK: ${text.text}`);

  const structured = await provider.generateStructured<{ ok: boolean }>({
    systemInstruction: "You are a smoke test.",
    messages: [{ role: "user", content: "Return an object where ok is true." }],
    schema: {
      type: "object",
      properties: {
        ok: { type: "boolean" }
      },
      required: ["ok"]
    },
    temperature: 0
  });
  console.log(`Structured generation OK: ${JSON.stringify(structured.data)}`);

  const embedding = await provider.embedText({
    text: "Sama Mentor Gemini smoke test."
  });
  console.log(`Embedding OK: ${embedding.embedding.length} dimensions from ${embedding.model}.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
