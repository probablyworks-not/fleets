type NativeFailure = {
  error: { codexErrorInfo: string };
};

type Dispatch = () => void;

// This spike exercises a proposed orchestration boundary without a live provider.
export function handleFailedTurn(
  failure: NativeFailure,
  retrySameProvider: Dispatch,
): "waiting_quota" | "retry_requested" {
  if (failure.error.codexErrorInfo === "usageLimitExceeded") {
    return "waiting_quota";
  }
  retrySameProvider();
  return "retry_requested";
}
