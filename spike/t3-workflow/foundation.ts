import { readFileSync, writeFileSync } from "node:fs";

const actionReceipt = new URL("./synthetic-action.receipt", import.meta.url);

const { workflow, step, ask, stop, wait } = T3;

export default workflow(
  "foundation",
  { version: 1, payload: Schema.Struct({ key: Schema.String, early: Schema.Boolean }) },
  Effect.fn(function* ({ key, early }) {
    const candidate = yield* step("candidate", { returns: Schema.String }, Effect.gen(function* () {
      if (key === "before") yield* Effect.sleep("8 seconds");
      return key;
    }));
    if (early) {
      const signal = yield* wait("ready", {
        channel: key,
        timeout: "10 seconds",
        returns: Schema.String,
      });
      if (Option.isNone(signal)) return yield* stop("signal timeout");
    }
    const answer = yield* ask("approval", {
      title: "Approve synthetic candidate?",
      choices: ["Approve", "Decline"],
      timeout: "30 seconds",
    });
    if (Option.isNone(answer)) return yield* stop("approval timeout");
    if (answer.value.choice !== "Approve") return yield* stop("approval declined");
    if (key === "external") {
      const action = yield* step("apply-once", { returns: Schema.String }, Effect.gen(function* () {
        const previous = yield* Effect.sync(() => {
          try {
            writeFileSync(actionReceipt, "one synthetic effect\n", { flag: "wx" });
            return false;
          } catch (error) {
            if (error?.code !== "EEXIST") throw error;
            if (readFileSync(actionReceipt, "utf8") !== "one synthetic effect\n") {
              throw new Error("Unrecognized effect receipt");
            }
            return true;
          }
        });
        if (!previous) yield* Effect.sleep("12 seconds");
        return previous ? "reconciled" : "created";
      }));
      return { candidate, action };
    }
    return { candidate };
  }),
);
