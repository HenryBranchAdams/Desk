import type {
  ScopedThreadRef,
  OrchestrationV2RecentRun,
  ThreadId,
  RunId,
  RuntimeRequestId,
} from "@t3tools/contracts";
import { truncate } from "@t3tools/shared/String";
import {
  extractInlineCodeSpans,
  extractMarkdownLinkHrefs,
  inlineCodeFilePathCandidate,
  parseMarkdownFileLink,
} from "@t3tools/shared/markdownLinks";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import type * as SqlClient from "effect/sql/SqlClient";

const MAX_CHANGES = 12;
const MAX_PATH = 1024;
const MAX_TEXT = 8192;
const MAX_REPLIES = 3;
const MAX_REFERENCES = 6;

type Activity = OrchestrationV2RecentRun;
type RecentEvent = {
  readonly run_id: RunId;
  readonly type: "approval_request" | "file_change" | "user_input_request";
  readonly request_id: RuntimeRequestId | null;
  readonly question: string | null;
  readonly status: Activity["changes"][number]["status"];
  readonly decision: string | null;
  readonly path: string | null;
  readonly operation: string | null;
};

/** A provider can close a change item successfully even when its approval was declined. */
function summarizeChanges(events: readonly RecentEvent[]) {
  const changes: Activity["changes"][number][] = [];
  let incomplete = false;
  let declined = false;
  let pendingQuestion: Activity["pendingQuestion"];
  for (const event of events) {
    if (event.type === "user_input_request") {
      if (!pendingQuestion && event.request_id && event.question) {
        pendingQuestion = { id: event.request_id, text: truncate(event.question, 240) };
      }
      continue;
    }
    if (event.type === "approval_request") {
      if (event.decision === "decline" || event.decision === "cancel") declined = true;
      if (!event.decision || event.status !== "completed") incomplete = true;
      continue;
    }
    if (!event.path || event.path.length > MAX_PATH || changes.length >= MAX_CHANGES) {
      incomplete = true;
      continue;
    }
    changes.push({
      path: event.path,
      status: event.status,
      ...(event.operation ? { operation: event.operation } : {}),
    });
  }
  return { changes, declined, incomplete, ...(pendingQuestion ? { pendingQuestion } : {}) };
}

export const recentThreadActivity = Effect.fn("ProjectionStore.recentThreadActivity")(function* (
  sql: SqlClient.SqlClient,
  ids: ReadonlyArray<ThreadId>,
) {
  const result = new Map<
    ThreadId,
    { recentRuns: Activity[]; initialThreadLink?: ScopedThreadRef }
  >();
  // Use the thread/ordinal index per id, not a window over the run history.
  const selected = ids.slice(0, 16);
  for (const id of selected) result.set(id, { recentRuns: [] });
  const runs = yield* sql<{
    readonly thread_id: ThreadId;
    readonly run_id: RunId;
    readonly status: Activity["status"];
    readonly requested_at: string;
    readonly completed_at: string | null;
    readonly prompt: string | null;
  }>`
    SELECT r.thread_id, r.run_id, r.status, r.requested_at, r.completed_at,
      substr(json_extract(u.payload_json, '$.text'), 1, ${MAX_TEXT + 1}) AS prompt
    FROM orchestration_v2_projection_threads t
    CROSS JOIN orchestration_v2_projection_runs r
    LEFT JOIN orchestration_v2_projection_messages u
      ON u.message_id = json_extract(r.payload_json, '$.userMessageId')
        AND u.thread_id = r.thread_id AND u.role = 'user'
    WHERE t.thread_id IN ${sql.in(selected)} AND t.deleted_at IS NULL
      AND r.rowid IN (
        SELECT rowid FROM orchestration_v2_projection_runs
        WHERE thread_id = t.thread_id AND status <> 'rolled_back'
        ORDER BY ordinal DESC LIMIT 3
      )
    ORDER BY r.ordinal DESC
  `;
  if (!runs.length) return result;
  // A paged transcript may no longer contain the first user message. Look up its native
  // link by the first surviving run, independent of any title or subsequent links.
  const links = yield* sql<{
    readonly thread_id: ThreadId;
    readonly host: ScopedThreadRef["environmentId"];
    readonly target: ThreadId;
  }>`
    SELECT t.thread_id,
      json_extract(c.value, '$.environmentId') AS host,
      json_extract(c.value, '$.threadId') AS target
    FROM orchestration_v2_projection_threads t
    CROSS JOIN orchestration_v2_projection_runs r
    CROSS JOIN orchestration_v2_projection_messages m
    CROSS JOIN json_each(m.payload_json, '$.context.records') c
    WHERE t.thread_id IN ${sql.in(selected)} AND t.deleted_at IS NULL
      AND r.rowid = (
        SELECT rowid FROM orchestration_v2_projection_runs
        WHERE thread_id = t.thread_id AND status <> 'rolled_back' ORDER BY ordinal LIMIT 1
      )
      AND m.message_id = json_extract(r.payload_json, '$.userMessageId')
      AND m.thread_id = t.thread_id AND m.role = 'user'
      AND json_extract(c.value, '$.kind') = 'thread' AND json_extract(c.value, '$.version') = 1
    GROUP BY t.thread_id HAVING COUNT(*) = 1
  `;
  for (const link of links) {
    const entry = result.get(link.thread_id);
    if (entry && link.host && link.target) {
      entry.initialThreadLink = { environmentId: link.host, threadId: link.target };
    }
  }
  // An agent can cite evidence, wait for an answer and then just say "Thanks".
  // T3 restamps updated_at on every message when the run closes. Only created_at
  // preserves the time a recommendation first appeared before an answer.
  // With a single run the thread/date index can win for ordering and scan old messages.
  const runIds = runs.map((run) => run.run_id);
  const replies = yield* sql<{
    readonly run_id: RunId;
    readonly text: string;
    readonly created_at: string;
  }>`
    SELECT r.run_id, substr(json_extract(m.payload_json, '$.text'), 1, ${MAX_TEXT + 1}) AS text, m.created_at
    FROM orchestration_v2_projection_runs r
    CROSS JOIN orchestration_v2_projection_messages m INDEXED BY orchestration_v2_projection_messages_run_idx
    WHERE r.run_id IN ${sql.in(runIds)}
      AND m.run_id = r.run_id AND m.thread_id = r.thread_id
      AND m.rowid IN (
        SELECT rowid FROM orchestration_v2_projection_messages
        WHERE run_id = r.run_id AND role = 'assistant' AND streaming = 0
        ORDER BY created_at DESC, rowid DESC LIMIT ${MAX_REPLIES + 1}
      )
    ORDER BY m.created_at DESC, m.rowid DESC
  `;
  const byReply = Map.groupBy(replies, (reply) => reply.run_id);
  const events = yield* sql<RecentEvent>`
    SELECT r.run_id, i.type, i.status, a.runtime_request_id AS request_id,
      CASE WHEN i.type = 'user_input_request' AND a.status = 'pending'
        AND a.kind = 'user_input' AND a.node_id = i.node_id
        AND json_array_length(i.payload_json, '$.questions') = 1
        THEN substr(json_extract(i.payload_json, '$.questions[0].question'), 1, 241)
      END AS question,
      CASE WHEN a.status = 'resolved' THEN json_extract(a.payload_json, '$.decision') END AS decision,
      substr(CASE WHEN c.key IS NULL THEN json_extract(i.payload_json, '$.fileName')
        ELSE json_extract(c.value, '$.path') END, 1, 1025) AS path,
      substr(json_extract(c.value, '$.operation'), 1, 48) AS operation
    FROM orchestration_v2_projection_runs r
    CROSS JOIN orchestration_v2_projection_turn_items i
    LEFT JOIN orchestration_v2_projection_runtime_requests a
      ON i.type IN ('approval_request','user_input_request') AND a.thread_id = i.thread_id
        AND a.runtime_request_id = json_extract(i.payload_json, '$.requestId')
    LEFT JOIN json_each(i.payload_json, '$.changes') c ON c.key <= ${MAX_CHANGES}
    WHERE r.run_id IN ${sql.in(runIds)}
      AND i.rowid IN (
        SELECT rowid FROM orchestration_v2_projection_turn_items
        WHERE run_id = r.run_id AND type IN ('file_change','approval_request','user_input_request')
        ORDER BY ordinal DESC LIMIT 25
      )
    ORDER BY i.ordinal DESC
  `;
  const byRun = Map.groupBy(events, (event) => event.run_id);
  for (const run of runs) {
    // A source the user attached still matters when the reply omits its citation.
    // Parse each message independently so an unfinished fence cannot cross roles.
    const messages = byReply.get(run.run_id) ?? [];
    const latest = messages[0];
    let referencesTruncated = messages.length > MAX_REPLIES;
    const references: string[] = [];
    const earlierCitations: NonNullable<Activity["earlierCitations"]>[number][] = [];
    const seen = new Set<string>();
    function collect(text: string | null, paths: string[], earlier?: string) {
      if (!text) return;
      if (text.length > MAX_TEXT) referencesTruncated = true;
      const excerpt = text.slice(0, MAX_TEXT);
      const links = extractMarkdownLinkHrefs(excerpt);
      // Keep parity with T3's inline file chips in replies. A bare filename,
      // fenced example or quoted command in the request is not a supplied source.
      if (paths === references) {
        for (const span of extractInlineCodeSpans(excerpt)) {
          const file = inlineCodeFilePathCandidate(span);
          if (file) links.push(file);
        }
      }
      for (const href of links) {
        const file = parseMarkdownFileLink(href);
        if (!file || seen.has(file.path)) continue;
        if (seen.size >= MAX_REFERENCES || file.path.length > MAX_PATH) {
          referencesTruncated = true;
          if (seen.size >= MAX_REFERENCES) break;
          continue;
        }
        seen.add(file.path);
        if (earlier)
          earlierCitations.push({ path: file.path, citedAt: DateTime.makeUnsafe(earlier) });
        else paths.push(file.path);
      }
    }
    for (const reply of messages.slice(0, MAX_REPLIES))
      collect(reply.text, references, reply === latest ? undefined : reply.created_at);
    // Keep only uncited inputs here. An attachment isn't evidence the agent read it.
    const requestFiles: string[] = [];
    collect(run.prompt, requestFiles);
    const records = byRun.get(run.run_id) ?? [];
    const summary = summarizeChanges(records);
    const row = result.get(run.thread_id);
    const incomplete = summary.incomplete || records.length >= 25;
    const excerpt =
      !row?.recentRuns.length &&
      run.status === "completed" &&
      run.completed_at &&
      latest?.text &&
      !incomplete &&
      !referencesTruncated &&
      !summary.declined &&
      summary.changes.every((change) => change.status === "completed")
        ? truncate(latest.text, 360)
        : undefined;
    row?.recentRuns.push({
      ...(excerpt ? { replyExcerpt: excerpt } : {}),
      runId: run.run_id,
      status: run.status,
      requestedAt: DateTime.makeUnsafe(run.requested_at),
      completedAt: run.completed_at ? DateTime.makeUnsafe(run.completed_at) : null,
      replyAt: latest ? DateTime.makeUnsafe(latest.created_at) : null,
      references,
      ...(requestFiles.length ? { requestFiles } : {}),
      ...(referencesTruncated ? { referencesTruncated: true as const } : {}),
      ...(earlierCitations.length ? { earlierCitations } : {}),
      ...summary,
      incomplete,
    });
  }
  return result;
});
