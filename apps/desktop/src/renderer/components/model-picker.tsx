// The composer's model and effort menu (F3-15, F3-16; new layout by user
// direction 2027-01-01). It offers only what the host reports.
// Provider marks: react-bits (MIT); each mark belongs to its owner.
import { useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { Popover } from "@base-ui/react/popover";
import { Button, Icon } from "./primitives";
import { record, rows, strings, text } from "./core-workspace";
import { copyText } from "../clipboard";
import { modelName, newestFirst } from "../model-names";
import type { Row } from "../session-records";
import "../model-picker.css";

export const providerName = (id: string) =>
  id === "claude" ? "Claude" : id === "codex" ? "Codex" : id;

const levels = [
  ["low", "Low"],
  ["medium", "Medium"],
  ["high", "High"],
  ["xhigh", "Extra"],
  ["max", "Max"],
] as const;
const levelName = (id: string) => levels.find(([v]) => v === id)?.[1] ?? id;

const marks: Record<string, { box: string; path: string }> = {
  claude: {
    box: "0 0 25 26",
    path: "M4.9 17.07l4.9-2.83.08-.25-.08-.14h-.24l-.82-.05-2.8-.08-2.43-.1-2.36-.13-.59-.13L0 12.61l.06-.38.5-.34.71.06 1.58.11 2.37.17 1.71.1 2.55.27h.4l.06-.17-.14-.1-.11-.1-2.44-1.72-2.65-1.8-1.39-1.04-.75-.53-.38-.49-.17-1.08.69-.77.91.07.23.06.93.73 1.98 1.58 2.59 1.96.37.33.16-.11.02-.08-.17-.29-1.41-2.62-1.5-2.66-.67-1.1-.18-.67a3.5 3.5 0 01-.1-.78L6.52.14 6.95 0l1.04.14.44.39.64 1.51 1.04 2.39 1.62 3.24.47.96.25.89.1.27h.16v-.16l.13-1.82.25-2.24.24-2.89.08-.81.39-.97.78-.53.6.3.5.73-.07.47-.3 1.99-.58 3.1-.38 2.08h.22l.25-.26 1.02-1.4 1.72-2.2.76-.88.88-.97.57-.46h1.07l.79 1.21-.35 1.25-1.11 1.44-.91 1.22-1.32 1.82-.82 1.45.08.12.2-.02 2.97-.65 1.6-.3 1.91-.34.87.42.09.42-.34.86-2.04.52-2.4.49-3.57.87-.04.03.05.07 1.61.15.69.04h1.68l3.14.24.82.56.49.68-.08.52-1.26.66-1.71-.42-3.97-.97-1.37-.35h-.19v.12l1.14 1.14 2.08 1.94 2.61 2.49.13.62-.33.48-.36-.05-2.29-1.77-.88-.8-2-1.73h-.13v.18l.46.69 2.44 3.77.13 1.16-.18.37-.63.23-.69-.13-1.43-2.06-1.47-2.32-1.19-2.08-.14.09-.7 7.76-.33.4-.76.29-.63-.49-.33-.8.33-1.58.4-2.06.33-1.64.3-2.03.18-.67-.02-.05-.14.02-1.49 2.1-2.26 3.15-1.8 1.98-.42.17-.75-.4.07-.7.42-.63 2.48-3.25 1.5-2.01.96-1.16v-.17h-.06l-6.59 4.4-1.17.16-.5-.49.06-.8.24-.26 1.98-1.4z",
  },
  codex: {
    box: "0 0 24 24",
    path: "M22.28 9.82a5.98 5.98 0 00-.52-4.91 6.05 6.05 0 00-6.51-2.9A6.07 6.07 0 004.98 4.18a5.98 5.98 0 00-4 2.9 6.05 6.05 0 00.74 7.1 5.98 5.98 0 00.51 4.91 6.05 6.05 0 006.52 2.9A5.98 5.98 0 0013.26 24a6.06 6.06 0 005.77-4.21 5.99 5.99 0 004-2.9 6.06 6.06 0 00-.75-7.07zm-9.02 12.61a4.48 4.48 0 01-2.88-1.04l.14-.08 4.78-2.76a.79.79 0 00.39-.68v-6.74l2.02 1.17a.07.07 0 01.04.05v5.59a4.5 4.5 0 01-4.49 4.49zm-9.66-4.13a4.47 4.47 0 01-.54-3.01l.15.09 4.78 2.76a.77.77 0 00.78 0l5.84-3.37v2.33a.08.08 0 01-.03.06L9.74 19.95a4.5 4.5 0 01-6.14-1.65zM2.34 7.9a4.49 4.49 0 012.37-1.97v5.67a.77.77 0 00.39.68l5.81 3.35-2.02 1.17a.08.08 0 01-.07 0l-4.83-2.79A4.5 4.5 0 012.34 7.87zm16.6 3.86L13.1 8.36 15.12 7.2a.08.08 0 01.07 0l4.83 2.79a4.49 4.49 0 01-.68 8.1v-5.68a.79.79 0 00-.4-.66zm2.01-3.03l-.14-.08-4.78-2.78a.78.78 0 00-.78 0L9.41 9.23V6.9a.07.07 0 01.03-.06l4.83-2.79a4.5 4.5 0 016.68 4.66zM8.31 12.86l-2.02-1.16a.08.08 0 01-.04-.06V6.07a4.5 4.5 0 017.38-3.45l-.15.08L8.7 5.46a.79.79 0 00-.39.68zm1.1-2.36l2.6-1.5 2.6 1.5v3l-2.59 1.5-2.61-1.5z",
  },
};

function ProviderMark({ id, size = 14 }: { id: string; size?: number }) {
  const mark = marks[id];
  if (!mark) return <Icon name="bot" size={size} />;
  return (
    <svg
      className={`mp-mark mp-mark-${id}`}
      viewBox={mark.box}
      width={size}
      height={size}
      fill="currentColor"
      aria-hidden="true"
    >
      <path d={mark.path} />
    </svg>
  );
}

function Star({ filled }: { filled: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="14"
      height="14"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z" />
    </svg>
  );
}

const favouritesKey = "pods.favouriteModels";
function storedFavourites(): string[] {
  try {
    return strings(JSON.parse(localStorage.getItem(favouritesKey) ?? "[]"));
  } catch {
    return [];
  }
}

type Model = {
  value: string;
  slug: string;
  name: string;
  driver: string;
  ready: boolean;
};

function models(providers: Row[]): Model[] {
  return providers.flatMap((p) =>
    strings(p.models)
      .toSorted(newestFirst)
      .map((slug) => ({
        value: `${text(p.instanceId)}\n${slug}`,
        slug,
        name: modelName(slug),
        driver: text(p.provider),
        ready: p.launchable === true,
      })),
  );
}

export type PanelProps = {
  capabilities: Row | undefined;
  value: string;
  effort: string;
  onChoose: (value: string) => void;
  onEffort: (effort: string) => void;
  onRefresh: () => void;
  refreshing: boolean;
};

/** What a person does to make a provider usable, in that provider's words. */
function NotReady({
  driver,
  provider,
  capabilities,
  onRefresh,
  refreshing,
}: {
  driver: string;
  provider: Row | undefined;
  capabilities: Row | undefined;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  const [copied, setCopied] = useState<boolean>();
  const home = record(capabilities?.codexSignIn).codexHome;
  const signIn =
    driver === "codex" &&
    provider?.auth === "unauthenticated" &&
    typeof home === "string";
  const command = signIn
    ? `CODEX_HOME=${JSON.stringify(home)} codex login`
    : "";
  const name = providerName(driver);
  return (
    <div className="mp-notice" role="status">
      <strong>
        {signIn
          ? "Sign in to see Codex models"
          : capabilities?.host !== "ready"
            ? "The local host is not running"
            : `${name} is not ready`}
      </strong>
      {signIn ? (
        <>
          <p>
            Pods keeps its own Codex sign-in, apart from your terminal's. Run
            this once in Terminal and use your ChatGPT account. No API key.
          </p>
          <code>{command}</code>
        </>
      ) : (
        <p>
          {capabilities?.host !== "ready"
            ? "Models appear once it starts."
            : text(provider?.reason, `The host reports no ${name} provider.`)}
        </p>
      )}
      <div className="mp-notice-actions">
        {signIn && (
          <Button
            size={24}
            onClick={(event) =>
              setCopied(
                copyText(
                  command,
                  event.currentTarget.parentElement ?? undefined,
                ),
              )
            }
          >
            <Icon name={copied ? "check" : "copy"} size={12} />
            {copied === false
              ? "Copy failed, select it"
              : copied
                ? "Copied"
                : "Copy command"}
          </Button>
        )}
        <Button size={24} loading={refreshing} onClick={onRefresh}>
          Check again
        </Button>
      </div>
    </div>
  );
}

export function ModelPanel({
  capabilities,
  value,
  effort,
  onChoose,
  onEffort,
  onRefresh,
  refreshing,
  initialTab,
}: PanelProps & { initialTab?: string }) {
  const providers = rows(capabilities?.providers);
  const all = models(providers);
  const chosen = all.find((m) => m.value === value);
  const [tab, setTab] = useState(initialTab ?? chosen?.driver ?? "claude");
  const [query, setQuery] = useState("");
  const [favourites, setFavourites] = useState(storedFavourites);
  const list = useRef<HTMLDivElement>(null);

  const wanted = query.trim().toLowerCase();
  const shown = wanted
    ? all.filter((m) =>
        `${providerName(m.driver)} ${m.name} ${m.slug}`
          .toLowerCase()
          .includes(wanted),
      )
    : all.filter((m) =>
        tab === "favourites" ? favourites.includes(m.value) : m.driver === tab,
      );
  const provider = providers.find((p) => p.provider === tab);
  const blocked =
    !wanted && tab !== "favourites" && provider?.launchable !== true;
  const efforts = strings(capabilities?.efforts);
  const missing = levels.filter(([id]) => !efforts.includes(id));
  const index = levels.findIndex(([id]) => id === effort);

  function favourite(id: string) {
    const next = favourites.includes(id)
      ? favourites.filter((f) => f !== id)
      : [...favourites, id];
    setFavourites(next);
    localStorage.setItem(favouritesKey, JSON.stringify(next));
  }
  /** Up and down move through the models, from the search box too. */
  function move(event: KeyboardEvent) {
    const step =
      event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    const items = [
      ...(list.current?.querySelectorAll<HTMLButtonElement>(
        ".mp-model:not(:disabled)",
      ) ?? []),
    ];
    if (!items.length) return;
    event.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = at < 0 ? (step > 0 ? 0 : items.length - 1) : at + step;
    items[(next + items.length) % items.length]!.focus();
  }

  const tabs = [
    ["favourites", "Favourites"],
    ["claude", "Claude"],
    ["codex", "Codex"],
  ] as const;

  return (
    <div className="mp-panel">
      <div className="mp-search">
        <Icon name="search" />
        <input
          type="text"
          aria-label="Search models"
          placeholder="Search models"
          value={query}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={move}
        />
      </div>
      <div className="mp-body">
        <div className="mp-rail" role="group" aria-label="Providers">
          {tabs.map(([id, label]) => {
            const found = providers.find((p) => p.provider === id);
            const ready = found?.launchable === true;
            return (
              <button
                key={id}
                type="button"
                className="mp-tab"
                aria-pressed={!wanted && tab === id}
                aria-label={
                  id === "favourites"
                    ? label
                    : `${label}, ${ready ? "ready" : "not ready"}`
                }
                title={label}
                onClick={() => {
                  setTab(id);
                  setQuery("");
                }}
              >
                {id === "favourites" ? (
                  <Star filled={false} />
                ) : (
                  <>
                    <ProviderMark id={id} size={18} />
                    <span className="mp-dot" data-ready={ready} />
                  </>
                )}
              </button>
            );
          })}
        </div>
        <div className="mp-list" ref={list} onKeyDown={move}>
          {blocked && (
            <NotReady
              driver={tab}
              provider={provider}
              capabilities={capabilities}
              onRefresh={onRefresh}
              refreshing={refreshing}
            />
          )}
          {!shown.length && !blocked && (
            <p className="mp-empty">
              {wanted
                ? "No model matches."
                : tab === "favourites"
                  ? "Star a model to keep it here."
                  : "No models reported."}
            </p>
          )}
          <ul aria-label="Models">
            {shown.map((model) => (
              <li key={model.value} data-selected={model.value === value}>
                <button
                  type="button"
                  className="mp-model"
                  aria-current={model.value === value || undefined}
                  disabled={!model.ready}
                  title={model.slug}
                  onClick={() => onChoose(model.value)}
                >
                  {(wanted || tab === "favourites") && (
                    <ProviderMark id={model.driver} />
                  )}
                  <span>{model.name}</span>
                  {model.value === value && <Icon name="check" />}
                </button>
                <button
                  type="button"
                  className="mp-star"
                  aria-pressed={favourites.includes(model.value)}
                  aria-label={`Favourite ${model.name}`}
                  onClick={() => favourite(model.value)}
                >
                  <Star filled={favourites.includes(model.value)} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <fieldset className="mp-effort">
        <legend>Effort</legend>
        <div className="mp-levels">
          {index >= 0 && (
            <span
              className="mp-thumb"
              style={{ transform: `translateX(${index * 100}%)` }}
            />
          )}
          {levels.map(([id, label]) => (
            <label key={id}>
              <input
                type="radio"
                name="mp-effort"
                value={id}
                checked={effort === id}
                disabled={!efforts.includes(id)}
                onChange={() => onEffort(id)}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
        {efforts.length > 0 && missing.length > 0 && (
          <p className="mp-note">
            {missing.map(([, label]) => label).join(" and ")}{" "}
            {missing.length > 1 ? "are" : "is"} not available in Pods yet.
          </p>
        )}
      </fieldset>
      <div className="mp-routing">
        <span id="mp-routing-label">Smart routing</span>
        <span className="mp-note">Not built yet</span>
        <input
          type="checkbox"
          role="switch"
          aria-labelledby="mp-routing-label"
          disabled
        />
      </div>
    </div>
  );
}

export function ModelPicker(props: PanelProps) {
  const [open, setOpen] = useState(false);
  const chosen = models(rows(props.capabilities?.providers)).find(
    (m) => m.value === props.value,
  );
  const effort = levelName(props.effort);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        className="mp-trigger"
        aria-label={
          chosen
            ? `Model: ${providerName(chosen.driver)} ${chosen.name}, effort ${effort}`
            : "Choose a model"
        }
      >
        {chosen ? (
          <>
            <ProviderMark id={chosen.driver} />
            <span className="mp-trigger-name">{chosen.name}</span>
            <span className="mp-trigger-effort">{effort}</span>
          </>
        ) : (
          <span className="mp-trigger-name">Choose a model</span>
        )}
        <Icon name="chevronDown" size={12} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          className="mp-positioner"
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={12}
          collisionAvoidance={{ align: "shift" }}
        >
          <Popover.Popup className="mp-popup" aria-label="Model and effort">
            <ModelPanel
              {...props}
              onChoose={(value) => {
                props.onChoose(value);
                setOpen(false);
              }}
            />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
