import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Tooltip } from "@base-ui/react/tooltip";
import { Button, Icon, IconButton, Section } from "./components/primitives";
import {
  InputField,
  TextareaField,
  SearchInput,
  SelectField,
  CheckField,
  CheckboxList,
  SwitchField,
} from "./components/forms";
import {
  DropdownMenu,
  Modal,
  HoverCard,
  ToastHost,
  notifyInfo,
  notifyError,
  notifyUndo,
} from "./components/overlays";
import {
  TabSet,
  PanelTabs,
  closePanelTab,
  SegmentedControl,
  Disclosure,
  SidebarNav,
} from "./components/navigation";
import {
  Card,
  DataTable,
  EmptyState,
  Skeleton,
  ScrollRegion,
} from "./components/surfaces";
import { ResizableSplit } from "./components/resizable";
import { podsIconNames } from "../theme/icons";
import "./styles.css";
type Summary =
  | { ok: true; projectCount: number }
  | { ok: false; error: { code: string; message: string } };
declare global {
  interface Window {
    podsFixture?: { summary: () => Promise<Summary> };
  }
}
const groups = [
  { id: "buttons", title: "Buttons" },
  { id: "fields", title: "Inputs & selection" },
  { id: "overlays", title: "Menus & dialogs" },
  { id: "navigation", title: "Tabs & toggles" },
  { id: "surfaces", title: "Cards & tables" },
  { id: "feedback", title: "Feedback & states" },
  { id: "icons", title: "Pods Garden icons" },
];
const options = [
  { value: "outline", label: "Outline" },
  { value: "ghost", label: "Ghost" },
  { value: "default", label: "Default" },
  { value: "disabled", label: "Unavailable", disabled: true },
];
const initialPanelTabs = [
  { id: "contract", label: "CONTRACT.md", content: "Contract fixture" },
  { id: "tasks", label: "TASKS.md", content: "Task fixture" },
];
const exampleRows = [
  { id: "CMP-01", name: "Button", category: "Controls", state: "Example" },
  { id: "CMP-02", name: "Input", category: "Forms", state: "Example" },
  { id: "CMP-03", name: "Select", category: "Forms", state: "Example" },
  { id: "CMP-04", name: "Dropdown", category: "Overlays", state: "Example" },
  { id: "CMP-05", name: "Dialog", category: "Overlays", state: "Example" },
];
function App() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [loading, setLoading] = useState(false);
  const inFlight = useRef(false);
  const [activeId, setActiveId] = useState(
    () => location.hash.slice(1) || "buttons",
  );
  const [choice, setChoice] = useState("outline"),
    [segment, setSegment] = useState("all"),
    [menuRadio, setMenuRadio] = useState("outline");
  const [checked, setChecked] = useState(true),
    [checked2, setChecked2] = useState(false),
    [enabled, setEnabled] = useState(true);
  const [panelTabs, setPanelTabs] = useState<{
    items: typeof initialPanelTabs;
    activeId: string | null;
  }>({ items: initialPanelTabs, activeId: "contract" });
  const [listValues, setListValues] = useState<string[]>(["files"]);
  const [dialogOpen, setDialogOpen] = useState(false),
    [name, setName] = useState(""),
    [error, setError] = useState<string | undefined>();
  const [saving, setSaving] = useState(false),
    [selected, setSelected] = useState(false),
    [visible, setVisible] = useState(true);
  async function refresh() {
    if (inFlight.current) return;
    inFlight.current = true;
    setLoading(true);
    try {
      setSummary(
        window.podsFixture
          ? await window.podsFixture.summary()
          : {
              ok: false,
              error: {
                code: "unavailable",
                message: "Electron fixture bridge is not connected",
              },
            },
      );
    } catch {
      setSummary({
        ok: false,
        error: { code: "backend_unavailable", message: "Fixture read failed" },
      });
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }
  useEffect(() => {
    void refresh();
    const change = () => setActiveId(location.hash.slice(1) || "buttons");
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  function confirm() {
    if (!name.trim()) {
      setError("Name is required");
      return;
    }
    setSaving(true);
    setError(undefined);
    window.setTimeout(() => {
      setSaving(false);
      setDialogOpen(false);
      notifyInfo("Fixture example saved");
    }, 350);
  }
  return (
    <Tooltip.Provider delay={300}>
      <div
        className="shell"
        data-sidebar-state={sidebarCollapsed ? "collapsed" : "expanded"}
      >
        <header className="titlebar">
          <div className="titlebar-left">
            <Icon name="layoutGrid" />
            <span>Pods</span>
            <Icon name="chevronRight" />
            <span className="muted">UI foundation</span>
          </div>
          <span className="mono muted">UI-0 · Fixture only</span>
        </header>
        <SidebarNav
          label="Component catalogue"
          items={groups}
          activeId={activeId}
          collapsed={sidebarCollapsed}
          onCollapsedChange={setSidebarCollapsed}
        >
          <Icon name="shield" /> No live execution
        </SidebarNav>
        <main className="workspace">
          <div className="page-heading">
            <div>
              <h1>Component catalogue</h1>
              <p>Graphite · Base UI · Pods Garden</p>
            </div>
            <Button onClick={() => void refresh()} loading={loading}>
              <Icon name="database" /> Check fixture
            </Button>
          </div>
          <div className="connection" role="status">
            <Icon
              name={loading ? "loader" : summary?.ok ? "check" : "circleAlert"}
            />
            <div>
              <strong>
                {loading
                  ? "Reading fixture…"
                  : summary?.ok
                    ? "Fixture connected"
                    : "Fixture unavailable"}
              </strong>
              <div className="muted">
                {summary?.ok
                  ? `${summary.projectCount} registered projects (disposable state)`
                  : summary && !summary.ok
                    ? `${summary.error.message} · ${summary.error.code}`
                    : "No connection checked"}
              </div>
            </div>
          </div>
          <div className="catalogue-grid">
            <Section id="buttons" title="Buttons">
              <div className="row">
                <Button variant="default">Primary</Button>
                <Button>Outline</Button>
                <Button variant="ghost">Ghost</Button>
                <Button variant="destructive">Destructive</Button>
              </div>
              <div className="row">
                <Button size={20}>20 px</Button>
                <Button size={24}>24 px</Button>
                <Button size={28}>28 px</Button>
                <Button disabled>Disabled</Button>
                <Button loading>Loading</Button>
                <IconButton
                  name="settings"
                  label="Settings example"
                  onClick={() => notifyInfo("Component example")}
                />
              </div>
            </Section>
            <Section id="fields" title="Inputs & selection">
              <InputField label="Project name" placeholder="Project name" />
              <SearchInput label="Search" placeholder="Search components" />
              <InputField label="Invalid field" error="Name is required" />
              <InputField
                label="Disabled field"
                disabled
                value="Unavailable"
                readOnly
              />
              <TextareaField
                label="Description"
                rows={2}
                placeholder="Describe the fixture"
              />
              <SelectField
                label="Button style"
                value={choice}
                onChange={setChoice}
                options={options}
              />
            </Section>
            <Section id="overlays" title="Menus & dialogs">
              <div className="row">
                <DropdownMenu
                  label="Actions"
                  actions={[
                    {
                      id: "copy",
                      label: "Copy example",
                      onSelect: () => notifyInfo("Copied example"),
                    },
                    {
                      id: "disabled",
                      label: "Unavailable",
                      disabled: true,
                      onSelect: () => {},
                    },
                  ]}
                  radio={{
                    value: menuRadio,
                    onChange: setMenuRadio,
                    items: options,
                  }}
                />
                <Modal
                  trigger="Open dialog"
                  title="Fixture dialog"
                  description="This form only changes local catalogue state."
                  open={dialogOpen}
                  onOpenChange={setDialogOpen}
                  confirm={{ label: "Save example", onClick: confirm }}
                  submitting={saving}
                  error={error}
                >
                  <InputField
                    label="Name"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      setError(undefined);
                    }}
                    disabled={saving}
                  />
                </Modal>
              </div>
              <HoverCard href="#icons" label="Pods Garden reference">
                <strong>Custom icon set</strong>
                <p className="muted">
                  63 source entries. See the icon catalogue.
                </p>
              </HoverCard>
            </Section>
            <Section id="navigation" title="Tabs & toggles">
              <TabSet
                label="Fixture tabs"
                defaultValue="overview"
                items={[
                  {
                    id: "overview",
                    label: "Overview",
                    content: "Overview content",
                  },
                  {
                    id: "details",
                    label: "Details",
                    count: 2,
                    content: "Details content",
                  },
                ]}
              />
              <PanelTabs
                label="Fixture panel tabs"
                items={panelTabs.items}
                activeId={panelTabs.activeId}
                onChange={(id) =>
                  setPanelTabs((previous) => ({ ...previous, activeId: id }))
                }
                onClose={(id) =>
                  setPanelTabs((previous) =>
                    closePanelTab(previous.items, previous.activeId, id),
                  )
                }
              />
              <Button
                onClick={() =>
                  setPanelTabs({
                    items: initialPanelTabs,
                    activeId: "contract",
                  })
                }
              >
                Reset panel tabs
              </Button>
              <SegmentedControl
                label="Fixture filter"
                value={segment}
                onChange={setSegment}
                items={[
                  { value: "all", label: "All" },
                  { value: "active", label: "Active" },
                  {
                    value: "unavailable",
                    label: "Unavailable",
                    disabled: true,
                  },
                ]}
              />
              <div className="row">
                <CheckField
                  label="Checked"
                  checked={checked}
                  onChange={setChecked}
                />
                <CheckField
                  label="Unchecked"
                  checked={checked2}
                  onChange={setChecked2}
                />
                <CheckField
                  label="Disabled"
                  checked={false}
                  onChange={() => {}}
                  disabled
                />
                <SwitchField
                  label={enabled ? "On" : "Off"}
                  checked={enabled}
                  onChange={setEnabled}
                />
              </div>
              <CheckboxList
                label="Fixture attachments"
                items={[
                  { id: "files", label: "Files" },
                  { id: "checks", label: "Checks" },
                  { id: "logs", label: "Logs", disabled: true },
                ]}
                values={listValues}
                onChange={setListValues}
              />
              <Disclosure label="Disclosure">Expanded content.</Disclosure>
            </Section>
            <Section id="surfaces" title="Cards & tables">
              <div className="card-grid">
                <Card title="Static card">Fixture context</Card>
                <Card
                  title="Selectable card"
                  selected={selected}
                  onClick={() => setSelected((v) => !v)}
                >
                  {selected ? "Selected" : "Not selected"}
                </Card>
              </div>
              <DataTable
                label="Component examples"
                rows={exampleRows}
                rowKey={(row) => row.id}
                columns={[
                  { id: "id", label: "Component ID", cell: (r) => r.id },
                  { id: "name", label: "Name", cell: (r) => r.name },
                  {
                    id: "category",
                    label: "Category",
                    cell: (r) => r.category,
                  },
                  { id: "state", label: "State", cell: (r) => r.state },
                ]}
                onSelect={(row) => notifyInfo(row.name)}
              />
              <ResizableSplit
                id="catalogue-split"
                label="Resizable panels"
                primary={
                  <>
                    <strong>Workspace</strong>
                    <p className="muted">Drag the divider or use arrow keys.</p>
                  </>
                }
                secondary={
                  <>
                    <strong>Document</strong>
                    <p className="muted">CONTRACT.md</p>
                  </>
                }
              />
              <ScrollRegion label="Scrollable component list">
                {groups.map((group) => (
                  <div className="scroll-row" key={group.id}>
                    {group.title}
                  </div>
                ))}
              </ScrollRegion>
            </Section>
            <Section id="feedback" title="Feedback & states">
              <div className="row">
                <Button onClick={() => notifyInfo("Example notification")}>
                  Info toast
                </Button>
                <Button onClick={() => notifyError("Example error")}>
                  Error toast
                </Button>
                <Button
                  onClick={() => {
                    setVisible(false);
                    notifyUndo("Example removed", () => setVisible(true));
                  }}
                  disabled={!visible}
                >
                  Remove with undo
                </Button>
              </div>
              <p className="muted">
                {visible ? "Example visible" : "Example removed"}
              </p>
              <Skeleton label="Example loading" />
              <EmptyState
                title="No items yet"
                description="Fixture catalogue empty state."
                action={{
                  label: "Retry example",
                  onClick: () => notifyInfo("Retried example"),
                }}
              />
            </Section>
            <Section id="icons" title="Pods Garden icons">
              <div className="icon-grid">
                {podsIconNames.map((name) => (
                  <div key={name} title={name}>
                    <Icon name={name} size={16} />
                    <span>{name}</span>
                  </div>
                ))}
              </div>
            </Section>
          </div>
        </main>
      </div>
      <ToastHost />
    </Tooltip.Provider>
  );
}
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
