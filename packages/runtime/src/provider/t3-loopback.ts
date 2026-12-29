import { ProviderError } from "./contract.ts";
import { record } from "./t3-wire.ts";
import type { Fields, T3Wire } from "./t3-wire.ts";

const maxReplyBytes = 8 * 1024 * 1024;
const timeoutMs = 12_000;

type WireIo = {
  fetch: typeof fetch;
  socket: (url: string, headers: Record<string, string>) => WebSocket;
};

// The pinned Node runtime supports header options in its WebSocket constructor.
const NodeWebSocket = WebSocket as unknown as new (
  url: string,
  options: { headers: Record<string, string> },
) => WebSocket;

const realIo: WireIo = {
  fetch: (...args) => fetch(...args),
  socket: (url, headers) => new NodeWebSocket(url, { headers }),
};

function loopback(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ProviderError("invalid_input", "Expected a local T3 origin");
  }
  if (
    url.protocol !== "http:" ||
    url.hostname !== "127.0.0.1" ||
    !url.port ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new ProviderError(
      "invalid_input",
      "T3 origin must be an explicit IPv4 loopback port",
    );
  }
  return url;
}

function bearer(token: string): string {
  if (
    typeof token !== "string" ||
    !/^[A-Za-z0-9._~+/-]+=*$/.test(token) ||
    token.length > 8192
  ) {
    throw new ProviderError(
      "invalid_input",
      "Expected a scoped local T3 bearer session",
    );
  }
  return `Bearer ${token}`;
}

function parse(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    throw new ProviderError("protocol", "T3 returned malformed JSON");
  }
}

async function readMcp(response: Response, id: number): Promise<Fields> {
  const reader = response.body?.getReader();
  if (!reader)
    throw new ProviderError("protocol", "Missing T3 MCP response body");
  const decoder = new TextDecoder();
  const eventStream = response.headers
    .get("content-type")
    ?.includes("text/event-stream");
  let size = 0;
  let buffered = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (value) {
        size += value.byteLength;
        if (size > maxReplyBytes)
          throw new ProviderError("protocol", "T3 response exceeds size limit");
        buffered += decoder.decode(value, { stream: !done });
      }
      if (!eventStream && done) {
        const item = record(parse(buffered + decoder.decode()));
        if (item.id === id) return item;
        break;
      }
      if (eventStream) {
        // MCP sends JSON-RPC responses as SSE frames, possibly interleaved with notifications.
        const frames = buffered.split(/\r?\n\r?\n/);
        buffered = frames.pop() ?? "";
        for (const frame of frames) {
          const data = frame
            .split(/\r?\n/)
            .filter((line) => line.startsWith("data:"))
            .map((line) => line.slice(5).replace(/^ /, ""))
            .join("\n");
          if (!data) continue;
          const item = record(parse(data));
          if (item.id === id) return item;
        }
      }
      if (done) break;
    }
    throw new ProviderError(
      "protocol",
      "T3 MCP response did not match the request",
    );
  } finally {
    // A matched response is sufficient even if the server leaves the SSE stream open.
    void reader.cancel().catch(() => undefined);
  }
}

/** Credentials are already-authorized local T3 sessions. This connector never issues them. */
export function t3LoopbackWire(
  origin: string,
  credentials: Readonly<{ mcpBearer: string; rpcBearer: string }>,
  io: WireIo = realIo,
): T3Wire {
  const url = loopback(origin);
  const mcpAuthorization = bearer(credentials.mcpBearer);
  const rpcAuthorization = bearer(credentials.rpcBearer);
  let session: string | undefined;
  const protocol = "2025-03-26";
  let requestId = 0;
  let initialization: Promise<void> | undefined;

  async function post(
    method: string,
    params?: Fields,
    notification = false,
  ): Promise<Fields | undefined> {
    const id = notification ? undefined : ++requestId;
    try {
      const response = await io.fetch(new URL("/mcp", url), {
        method: "POST",
        redirect: "error",
        headers: {
          Authorization: mcpAuthorization,
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": protocol,
          ...(session ? { "Mcp-Session-Id": session } : {}),
        },
        body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status === 401 || response.status === 403) {
        throw new ProviderError(
          "permission_denied",
          "T3 rejected the local MCP session",
        );
      }
      if (response.status === 429)
        throw new ProviderError("quota", "T3 reported a request limit");
      if (!response.ok)
        throw new ProviderError("transport", "Local T3 MCP request failed");
      const assigned = response.headers.get("mcp-session-id");
      if (assigned) {
        if (session && session !== assigned)
          throw new ProviderError("protocol", "T3 MCP session changed");
        session = assigned;
      }
      if (id === undefined) {
        void response.body?.cancel().catch(() => undefined);
        return;
      }
      const reply = await readMcp(response, id);
      if (reply.jsonrpc !== "2.0")
        throw new ProviderError("protocol", "Unexpected T3 MCP protocol");
      if (reply.error) {
        const error = record(reply.error);
        if (error.code === -32602)
          throw new ProviderError(
            "invalid_input",
            "T3 rejected MCP parameters",
          );
        throw new ProviderError("protocol", "T3 MCP command failed");
      }
      return record(reply.result);
    } catch (error) {
      if (error instanceof ProviderError) throw error;
      throw new ProviderError("transport", "Local T3 MCP connection failed");
    }
  }

  async function initialize() {
    const result = await post("initialize", {
      protocolVersion: protocol,
      capabilities: {},
      clientInfo: { name: "flock-provider", version: "1" },
    });
    if (result?.protocolVersion !== protocol) {
      throw new ProviderError(
        "unsupported",
        "T3 MCP protocol is outside the adapter pin",
      );
    }
    await post("notifications/initialized", undefined, true);
  }

  return {
    async mcp(tool, payload) {
      if (!initialization) initialization = initialize();
      try {
        await initialization;
      } catch (error) {
        initialization = undefined;
        session = undefined;
        throw error;
      }
      const result = await post("tools/call", {
        name: tool,
        arguments: payload,
      });
      if (result?.structuredContent === undefined) {
        throw new ProviderError(
          "protocol",
          "Missing structured T3 tool result",
        );
      }
      if (
        result.isError === true &&
        typeof record(result.structuredContent).code !== "string"
      ) {
        throw new ProviderError(
          "protocol",
          "T3 tool failed without a structured error code",
        );
      }
      return result.structuredContent;
    },
    rpc(method, payload) {
      return new Promise((resolve, reject) => {
        const endpoint = new URL("/ws?orchestrationProtocol=2", url);
        endpoint.protocol = "ws:";
        let socket: WebSocket;
        try {
          socket = io.socket(endpoint.href, {
            Authorization: rpcAuthorization,
          });
        } catch {
          reject(
            new ProviderError("transport", "Local T3 WebSocket could not open"),
          );
          return;
        }
        let settled = false;
        function finish(error: ProviderError | null, result?: unknown) {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          socket.close();
          if (error) reject(error);
          else resolve(result);
        }
        const timer = setTimeout(
          () =>
            finish(new ProviderError("transport", "Local T3 RPC timed out")),
          timeoutMs,
        );
        socket.addEventListener(
          "open",
          () => {
            try {
              socket.send(
                JSON.stringify({
                  _tag: "Request",
                  id: "1",
                  tag: method,
                  payload,
                  headers: [],
                }),
              );
            } catch {
              finish(
                new ProviderError("transport", "Local T3 RPC send failed"),
              );
            }
          },
          { once: true },
        );
        const disconnected = () =>
          finish(new ProviderError("transport", "Local T3 RPC disconnected"));
        socket.addEventListener("error", disconnected, { once: true });
        socket.addEventListener("close", disconnected, { once: true });
        socket.addEventListener("message", ({ data }) => {
          try {
            if (
              typeof data !== "string" ||
              Buffer.byteLength(data) > maxReplyBytes
            ) {
              throw new ProviderError("protocol", "Invalid T3 RPC frame");
            }
            for (const value of [parse(data)].flat()) {
              const frame = record(value);
              if (frame._tag !== "Exit" || frame.requestId !== "1") continue;
              const result = record(frame.exit);
              if (result._tag !== "Success") {
                const cause = JSON.stringify(result.cause ?? null);
                if (cause.includes('"EnvironmentAuthorizationError"')) {
                  throw new ProviderError(
                    "permission_denied",
                    "T3 denied the scoped RPC session",
                  );
                }
                throw new ProviderError("protocol", "T3 RPC command failed");
              }
              finish(null, result.value);
            }
          } catch (error) {
            finish(
              error instanceof ProviderError
                ? error
                : new ProviderError("protocol", "Invalid T3 RPC response"),
            );
          }
        });
      });
    },
  };
}
