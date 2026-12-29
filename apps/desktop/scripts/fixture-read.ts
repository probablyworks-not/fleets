import { createFixtureBridge } from "../src/fixture-bridge.ts";

// Trusted host-only helper. There is no caller-supplied operation or payload.
try {
  if (process.argv.length !== 3)
    throw new Error("Invalid fixture host invocation");
  const result = await createFixtureBridge(process.argv[2]).request({
    operation: "project.list",
  });
  if (!result.ok) console.log(JSON.stringify(result));
  else if (Array.isArray(result.result))
    console.log(
      JSON.stringify({ ok: true, projectCount: result.result.length }),
    );
  else throw new Error("Unexpected fixture projection");
} catch {
  console.log(
    JSON.stringify({
      ok: false,
      error: {
        code: "backend_unavailable",
        message: "Fixture read unavailable",
      },
    }),
  );
}
