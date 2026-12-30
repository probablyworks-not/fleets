import type { Agent, AgentRepository, TaskAssignee } from "@flock/domain";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { immediateTransaction } from "./transaction.ts";

type Row = Record<string, SQLOutputValue>;

function text(value: SQLOutputValue | undefined): string {
  if (typeof value !== "string") throw new Error("Invalid agent row");
  return value;
}

function agentOf(row: Row): Agent {
  return Object.freeze({
    projectId: text(row.project_id),
    agentId: text(row.agent_id),
    revision: Number(row.revision),
    name: text(row.name),
    role: text(row.role),
    provider: text(row.provider) as Agent["provider"],
    instanceId: text(row.instance_id),
    model: text(row.model),
    effort: text(row.effort) as Agent["effort"],
    permission: text(row.permission) as Agent["permission"],
    status: text(row.status) as Agent["status"],
    updatedBy: text(row.actor),
    updatedAt: text(row.created_at),
  });
}

const latestRevision = `revision = (SELECT MAX(revision) FROM agents b
  WHERE b.project_id = a.project_id AND b.agent_id = a.agent_id)`;

export function sqliteAgents(db: DatabaseSync): AgentRepository {
  return {
    transaction: (work) =>
      db.isTransaction ? work() : immediateTransaction(db, work),
    latest(projectId, agentId) {
      const row = db
        .prepare(
          `SELECT * FROM agents a WHERE project_id=? AND agent_id=? AND ${latestRevision}`,
        )
        .get(projectId, agentId);
      return row && agentOf(row);
    },
    list(projectId) {
      return db
        .prepare(
          `SELECT * FROM agents a WHERE project_id=? AND ${latestRevision} ORDER BY name, agent_id`,
        )
        .all(projectId)
        .map(agentOf);
    },
    insert(agent) {
      db.prepare(
        "INSERT INTO agents (project_id,agent_id,revision,name,role,provider,instance_id,model,effort,permission,status,actor,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
      ).run(
        agent.projectId,
        agent.agentId,
        agent.revision,
        agent.name,
        agent.role,
        agent.provider,
        agent.instanceId,
        agent.model,
        agent.effort,
        agent.permission,
        agent.status,
        agent.updatedBy,
        agent.updatedAt,
      );
    },
    receipt(projectId, key) {
      const row = db
        .prepare(
          "SELECT fingerprint, response FROM client_receipts WHERE project_id=? AND command_key=?",
        )
        .get(projectId, key);
      return (
        row && {
          fingerprint: text(row.fingerprint),
          response: JSON.parse(text(row.response)),
        }
      );
    },
    saveReceipt(projectId, key, fingerprint, response, at) {
      db.prepare(
        "INSERT INTO client_receipts (project_id,command_key,fingerprint,response,created_at) VALUES (?,?,?,?,?)",
      ).run(projectId, key, fingerprint, JSON.stringify(response), at);
    },
    seshInProject(projectId, seshId) {
      return !!db
        .prepare("SELECT 1 FROM seshes WHERE project_id=? AND id=?")
        .get(projectId, seshId);
    },
    setMember(projectId, seshId, agentId, action, actor, at) {
      db.prepare(
        "INSERT INTO session_members (project_id,sesh_id,agent_id,action,actor,at) VALUES (?,?,?,?,?,?)",
      ).run(projectId, seshId, agentId, action, actor, at);
    },
    members(projectId, seshId) {
      return db
        .prepare(
          `SELECT agent_id FROM session_members m WHERE project_id=? AND sesh_id=?
             AND action='added' AND seq = (SELECT MAX(seq) FROM session_members n
               WHERE n.project_id=m.project_id AND n.sesh_id=m.sesh_id
                 AND n.agent_id=m.agent_id)
           ORDER BY seq`,
        )
        .all(projectId, seshId)
        .map((row) => text(row.agent_id));
    },
    assign(assignment) {
      db.prepare(
        "INSERT INTO task_agents (project_id,sesh_id,plan_revision,task_id,agent_id,actor,at) VALUES (?,?,?,?,?,?,?)",
      ).run(
        assignment.projectId,
        assignment.seshId,
        assignment.planRevision,
        assignment.taskId,
        assignment.agentId,
        assignment.assignedBy,
        assignment.assignedAt,
      );
    },
    assignees(projectId, seshId, planRevision) {
      return db
        .prepare(
          `SELECT * FROM task_agents t WHERE project_id=? AND sesh_id=? AND plan_revision=?
             AND seq = (SELECT MAX(seq) FROM task_agents u WHERE u.project_id=t.project_id
               AND u.sesh_id=t.sesh_id AND u.plan_revision=t.plan_revision AND u.task_id=t.task_id)
           ORDER BY task_id`,
        )
        .all(projectId, seshId, planRevision)
        .map(
          (row): TaskAssignee => ({
            projectId,
            seshId,
            planRevision,
            taskId: text(row.task_id),
            agentId: text(row.agent_id),
            assignedBy: text(row.actor),
            assignedAt: text(row.at),
          }),
        );
    },
  };
}
