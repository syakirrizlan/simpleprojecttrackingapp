import { db } from "./db";
import { withDerivedProgress } from "./progress";
import type { LogEntry, Milestone, Project } from "../types";

/** Sample tech note, keyed by project code (new installs only). */
const SAMPLE_NOTES: Record<string, { title: string; body: string }[]> = {
  "ACX-SAMPLE-001": [
    {
      title: "Network & IP plan",
      body: [
        "# Network & IP plan",
        "",
        "Gateway sits on **VLAN 30** (OT DMZ). Only port `4840` is open from the PLC VLAN.",
        "",
        "| Device | IP | Notes |",
        "|---|---|---|",
        "| Edge PC | 10.30.0.10 | Node-RED, InfluxDB |",
        "| PLC Line 2 | 10.20.2.11 | OPC UA enabled |",
        "",
        "## Checklist",
        "- [x] Firewall rule approved",
        "- [ ] NTP pointing at 10.30.0.1",
        "",
        "```bash",
        "# test the OPC UA endpoint from the edge PC",
        "opcua-client --url opc.tcp://10.20.2.11:4840 --browse ns=3",
        "```",
      ].join("\n"),
    },
    { title: "Tag naming convention", body: "# Tag naming\n\n`Area_Line_Equipment_Signal`, e.g. `PKG_L2_FILLER_SPEED`.\n\n- Units go in the description, not the name\n- Booleans end in `_ON` or `_ALM`" },
  ],
};

/** Sample checklists, keyed by milestone title (new installs only). */
const SAMPLE_TASKS: Record<string, [string, boolean][]> = {
  "Requirements & tag list": [["Collect PLC programs", true], ["Export tag database", true], ["Agree naming convention", true]],
  "Dashboard build": [["OPC UA subscriptions for line 2", true], ["Fix 6 Bad-quality tags", false], ["Grafana panels: OEE, downtime", false], ["Alarm thresholds review", false]],
  "Sensor install": [["Mount probes on boiler 1", false], ["Mount probes on boiler 2", false], ["Gateway on site power", false]],
};
import { addDays, todayIso } from "../lib/format";

const SEEDED_KEY = "sampleSeeded";

type SeedProject = Omit<Project, "id" | "createdAt" | "updatedAt" | "sample"> & {
  milestones: Omit<Milestone, "id" | "projectId" | "order">[];
  logs: Omit<LogEntry, "id" | "projectId" | "createdAt">[];
};

/** Sample projects, dated relative to today so the dashboard always looks realistic. */
function sampleProjects(): SeedProject[] {
  const d = (n: number) => addDays(todayIso(), n);
  return [
    {
      code: "ACX-SAMPLE-001", title: "Plant SCADA data integration", description: "Bridge PLC tags from line 2 into a historian and dashboard.",
      client: "Example Client A", type: "SCADA", status: "active", techTags: ["OPC UA", "Node-RED", "InfluxDB"], site: "Example site, Line 2",
      links: [{ label: "Tag list", url: "https://example.com/tag-list" }], startDate: d(-85), dueDate: d(10), progress: 62,
      milestones: [
        { title: "Requirements & tag list", dueDate: d(-74), done: true },
        { title: "Gateway setup", dueDate: d(-36), done: true },
        { title: "Dashboard build", dueDate: d(10), done: false },
        { title: "FAT with operators", dueDate: d(17), done: false },
      ],
      logs: [
        { date: d(-5), note: "Mapped 148 OPC UA tags; 6 return Bad quality, check PLC side." },
        { date: d(-26), note: "Gateway on VLAN 30, firewall rule approved." },
      ],
    },
    {
      code: "ACX-SAMPLE-002", title: "Boiler IoT retrofit", description: "Retrofit temperature and pressure sensors with MQTT telemetry.",
      client: "Example Client B", type: "IoT", status: "active", techTags: ["MQTT", "ESP32", "LoRaWAN"], site: "Example boiler house",
      links: [], startDate: d(-41), dueDate: d(67), progress: 25,
      milestones: [
        { title: "Kick-off", dueDate: d(-36), done: true },
        { title: "Sensor install", dueDate: d(20), done: false },
        { title: "Commissioning", dueDate: d(56), done: false },
      ],
      logs: [{ date: d(-15), note: "Sensors ordered; firmware OTA tested on bench." }],
    },
    {
      code: "ACX-SAMPLE-003", title: "Cold room temperature monitoring", description: "12 probes over RS485 to a gateway with alerting.",
      client: "Example Client C", type: "IoT", status: "proposal", techTags: ["Modbus RTU", "Grafana"], site: "Example cold store",
      links: [], startDate: d(6), dueDate: d(82), progress: 0,
      milestones: [
        { title: "Technical proposal", dueDate: d(3), done: false },
        { title: "Site survey", dueDate: d(15), done: false },
      ],
      logs: [{ date: d(-3), note: "Drafted architecture: probes → RS485 → gateway." }],
    },
    {
      code: "ACX-SAMPLE-004", title: "Fleet GPS telemetry pipeline", description: "Ingest vehicle positions at 10 s intervals.",
      client: "Example Client D", type: "Software", status: "lead", techTags: ["Kafka", "PostgreSQL"], site: "Remote",
      links: [], startDate: "", dueDate: d(96), progress: 0,
      milestones: [{ title: "Discovery meeting", dueDate: d(8), done: false }],
      logs: [{ date: d(-6), note: "Intro call; about 200 vehicles." }],
    },
    {
      code: "ACX-SAMPLE-005", title: "Office network refresh", description: "New switches, VLAN plan and cabling.",
      client: "Example Client A", type: "Network", status: "completed", techTags: ["VLAN", "UniFi"], site: "Example HQ",
      links: [], startDate: d(-168), dueDate: d(-56), progress: 100,
      milestones: [
        { title: "Cabling", dueDate: d(-133), done: true },
        { title: "Switch install", dueDate: d(-87), done: true },
        { title: "Handover", dueDate: d(-56), done: true },
      ],
      logs: [{ date: d(-56), note: "Handover done; configs backed up." }],
    },
    {
      code: "ACX-SAMPLE-006", title: "PLC historian migration", description: "Move historian data to SQL Server.",
      client: "Example Client E", type: "SCADA", status: "onHold", techTags: ["Siemens S7", "SQL Server"], site: "Example plant",
      links: [], startDate: d(-147), dueDate: d(-5), progress: 30,
      milestones: [
        { title: "Data export", dueDate: d(-116), done: true },
        { title: "Cutover plan", dueDate: d(-5), done: false },
      ],
      logs: [{ date: d(-51), note: "On hold: waiting for plant shutdown window." }],
    },
  ];
}

/** Insert sample data once, on first launch only. Does nothing if the user cleared it. */
export async function seedIfFirstRun() {
  await db.transaction("rw", [db.projects, db.milestones, db.tasks, db.notes, db.logs, db.meta], async () => {
    if (await db.meta.get(SEEDED_KEY)) return;
    await db.meta.put({ key: SEEDED_KEY, value: true });
    if ((await db.projects.count()) > 0) return;
    await insertSamples();
  });
}

async function insertSamples() {
  const now = Date.now();
  for (const { milestones, logs, ...p } of sampleProjects()) {
    // Progress follows milestones; the hand-set value is kept for when milestones are removed.
    const projectId = await db.projects.add(withDerivedProgress({ ...p, sample: true, createdAt: now, updatedAt: now }, milestones));
    const msIds = await db.milestones.bulkAdd(milestones.map((m, i) => ({ ...m, projectId, order: i })), { allKeys: true });
    for (const [i, m] of milestones.entries()) {
      const tasks = SAMPLE_TASKS[m.title];
      if (tasks) await db.tasks.bulkAdd(tasks.map(([title, done], order) => ({ projectId, milestoneId: msIds[i] as number, title, done, order, createdAt: now })));
    }
    await db.logs.bulkAdd(logs.map((l) => ({ ...l, projectId, createdAt: now })));
    const notes = SAMPLE_NOTES[p.code];
    if (notes) await db.notes.bulkAdd(notes.map((n) => ({ ...n, projectId, createdAt: now, updatedAt: now })));
  }
}

/** Remove only the sample projects (and their milestones, tasks and logs). */
export async function clearSamples() {
  await db.transaction("rw", [db.projects, db.milestones, db.tasks, db.notes, db.attachments, db.logs], async () => {
    const ids = (await db.projects.filter((p) => p.sample === true).primaryKeys()) as number[];
    await db.attachments.where("projectId").anyOf(ids).delete();
    await db.tasks.where("projectId").anyOf(ids).delete();
    await db.notes.where("projectId").anyOf(ids).delete();
    await db.milestones.where("projectId").anyOf(ids).delete();
    await db.logs.where("projectId").anyOf(ids).delete();
    await db.projects.bulkDelete(ids);
  });
}
