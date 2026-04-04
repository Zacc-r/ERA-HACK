/**
 * Langfuse-compatible tracing module for Pixel Agents server.
 *
 * Tracks both main agents and Pokemon sub-agents as hierarchical traces:
 *   - Each main agent gets a top-level trace
 *   - Each sub-agent activity creates a child span under the parent agent's trace
 *   - Sub-agents also get their own trace for independent tracking
 *
 * All trace data is available via getTraceStats() / getSubAgentTraceStats()
 * for rendering on sprites in the webview.
 *
 * If LANGFUSE_SECRET_KEY and LANGFUSE_PUBLIC_KEY are set, everything is
 * pushed to Langfuse for full observability.
 *
 * Backend integration:
 *   - Import { startTrace, startSpan, endSpan, endTrace, startSubAgentTrace, ... }
 *   - Or set LANGFUSE env vars and all data flows to Langfuse automatically
 */

import Langfuse from 'langfuse';

// ── Types (exported for backend consumers) ──────────────────────────────────

export interface TraceStats {
  latencyMs: number;
  totalTokens: number;
  costUsd: number;
  activeSpans: number;
  totalSpans: number;
  status: 'running' | 'success' | 'error';
  traceId: string;
}

export interface SpanRecord {
  id: string;
  name: string;
  startTime: number;
  endTime: number | null;
  inputTokens: number;
  outputTokens: number;
  tokens: number;
  costUsd: number;
  status: 'running' | 'success' | 'error';
  metadata?: Record<string, unknown>;
  /** Parent span ID (for nested spans) */
  parentSpanId?: string;
  /** Sub-agent ID that owns this span */
  subAgentId?: string;
}

export interface TraceRecord {
  traceId: string;
  agentId: number;
  agentName: string;
  startTime: number;
  spans: Map<string, SpanRecord>;
  totalTokens: number;
  totalCostUsd: number;
  /** Sub-agent trace IDs linked to this parent trace */
  childTraceIds: string[];
  /** If this trace belongs to a sub-agent, the parent trace ID */
  parentTraceId?: string;
  subAgentId?: string;
  subAgentLabel?: string;
}

// ── Cost model ──────────────────────────────────────────────────────────────

const COST_PER_INPUT_TOKEN = 0.000003;
const COST_PER_OUTPUT_TOKEN = 0.000015;

// ── Langfuse client (optional) ──────────────────────────────────────────────

let langfuseClient: Langfuse | null = null;

const hasLangfuse = !!(process.env.LANGFUSE_SECRET_KEY && process.env.LANGFUSE_PUBLIC_KEY);

if (hasLangfuse) {
  langfuseClient = new Langfuse({
    secretKey: process.env.LANGFUSE_SECRET_KEY!,
    publicKey: process.env.LANGFUSE_PUBLIC_KEY!,
    baseUrl: process.env.LANGFUSE_BASE_URL || 'https://us.cloud.langfuse.com',
  });
  console.log('[Tracing] Langfuse client initialized — traces will be exported');
} else {
  console.log('[Tracing] No Langfuse keys — running in local-only mode');
}

// ── Trace storage ───────────────────────────────────────────────────────────

/** Agent ID -> active trace */
const activeTraces = new Map<number, TraceRecord>();

/** Sub-agent string ID -> active trace */
const subAgentTraces = new Map<string, TraceRecord>();

/** All completed traces (ring buffer, last 200) */
const traceHistory: TraceRecord[] = [];
const MAX_HISTORY = 200;

let traceCounter = 0;

function genTraceId(prefix: string): string {
  return `${prefix}-${++traceCounter}-${Date.now().toString(36)}`;
}

function archiveTrace(trace: TraceRecord): void {
  traceHistory.push(trace);
  if (traceHistory.length > MAX_HISTORY) traceHistory.shift();
}

// ── Main agent tracing ──────────────────────────────────────────────────────

/** Start a new trace for a main agent. */
export function startTrace(agentId: number, agentName: string): string {
  const traceId = genTraceId('trace');

  const trace: TraceRecord = {
    traceId,
    agentId,
    agentName,
    startTime: Date.now(),
    spans: new Map(),
    totalTokens: 0,
    totalCostUsd: 0,
    childTraceIds: [],
  };

  activeTraces.set(agentId, trace);

  if (langfuseClient) {
    langfuseClient.trace({
      id: traceId,
      name: `${agentName} task`,
      userId: `agent-${agentId}`,
      metadata: { agentName, agentId, type: 'main-agent' },
      tags: ['pixel-agents', 'agent', agentName.toLowerCase()],
    });
  }

  return traceId;
}

/** Start a span within a main agent's trace. */
export function startSpan(
  agentId: number,
  spanName: string,
  toolName?: string,
  metadata?: Record<string, unknown>,
): string {
  const trace = activeTraces.get(agentId);
  if (!trace) return '';

  const spanId = `span-${trace.spans.size + 1}-${Date.now().toString(36)}`;

  const span: SpanRecord = {
    id: spanId,
    name: spanName,
    startTime: Date.now(),
    endTime: null,
    inputTokens: 0,
    outputTokens: 0,
    tokens: 0,
    costUsd: 0,
    status: 'running',
    metadata,
  };

  trace.spans.set(spanId, span);

  if (langfuseClient) {
    const lfTrace = langfuseClient.trace({ id: trace.traceId });
    if (toolName && isLLMTool(toolName)) {
      lfTrace.generation({
        id: spanId,
        name: spanName,
        model: 'claude-sonnet-4-20250514',
        metadata: { toolName, ...metadata },
      });
    } else {
      lfTrace.span({
        id: spanId,
        name: spanName,
        metadata: { toolName, ...metadata },
      });
    }
  }

  return spanId;
}

/** End a span on a main agent's trace. */
export function endSpan(
  agentId: number,
  spanId: string,
  opts?: { inputTokens?: number; outputTokens?: number; status?: 'success' | 'error' },
): void {
  const trace = activeTraces.get(agentId);
  if (!trace) return;
  finalizeSpan(trace, spanId, opts);
}

/** End the active trace for a main agent. */
export function endTrace(agentId: number, status?: 'success' | 'error'): void {
  const trace = activeTraces.get(agentId);
  if (!trace) return;
  finalizeTrace(trace, status);
  archiveTrace(trace);
}

/** Get live trace stats for a main agent. */
export function getTraceStats(agentId: number): TraceStats | null {
  const trace = activeTraces.get(agentId);
  if (!trace) return null;
  return computeStats(trace);
}

// ── Sub-agent tracing ───────────────────────────────────────────────────────

/** Start a trace for a sub-agent, linked to its parent agent's trace. */
export function startSubAgentTrace(
  subAgentId: string,
  subAgentLabel: string,
  parentAgentId: number,
): string {
  const traceId = genTraceId('sub');

  const parentTrace = activeTraces.get(parentAgentId);

  const trace: TraceRecord = {
    traceId,
    agentId: parentAgentId,
    agentName: subAgentLabel,
    startTime: Date.now(),
    spans: new Map(),
    totalTokens: 0,
    totalCostUsd: 0,
    childTraceIds: [],
    parentTraceId: parentTrace?.traceId,
    subAgentId,
    subAgentLabel,
  };

  subAgentTraces.set(subAgentId, trace);

  // Link to parent
  if (parentTrace) {
    parentTrace.childTraceIds.push(traceId);
  }

  if (langfuseClient) {
    langfuseClient.trace({
      id: traceId,
      name: `${subAgentLabel} sub-task`,
      userId: `subagent-${subAgentId}`,
      metadata: {
        subAgentId,
        subAgentLabel,
        parentAgentId,
        parentTraceId: parentTrace?.traceId,
        type: 'sub-agent',
      },
      tags: ['pixel-agents', 'sub-agent', subAgentLabel.toLowerCase()],
    });

    // Also create a child span on the parent trace
    if (parentTrace) {
      const lfParent = langfuseClient.trace({ id: parentTrace.traceId });
      lfParent.span({
        id: `${traceId}-link`,
        name: `Sub-agent: ${subAgentLabel}`,
        metadata: { subAgentId, childTraceId: traceId },
      });
    }
  }

  return traceId;
}

/** Start a span on a sub-agent's trace. */
export function startSubAgentSpan(
  subAgentId: string,
  spanName: string,
  toolName?: string,
  metadata?: Record<string, unknown>,
): string {
  const trace = subAgentTraces.get(subAgentId);
  if (!trace) return '';

  const spanId = `sub-span-${trace.spans.size + 1}-${Date.now().toString(36)}`;

  const span: SpanRecord = {
    id: spanId,
    name: spanName,
    startTime: Date.now(),
    endTime: null,
    inputTokens: 0,
    outputTokens: 0,
    tokens: 0,
    costUsd: 0,
    status: 'running',
    subAgentId,
    metadata,
  };

  trace.spans.set(spanId, span);

  if (langfuseClient) {
    const lfTrace = langfuseClient.trace({ id: trace.traceId });
    lfTrace.span({
      id: spanId,
      name: spanName,
      metadata: { subAgentId, toolName, ...metadata },
    });
  }

  return spanId;
}

/** End a span on a sub-agent's trace. */
export function endSubAgentSpan(
  subAgentId: string,
  spanId: string,
  opts?: { inputTokens?: number; outputTokens?: number; status?: 'success' | 'error' },
): void {
  const trace = subAgentTraces.get(subAgentId);
  if (!trace) return;
  finalizeSpan(trace, spanId, opts);
}

/** End a sub-agent's trace. */
export function endSubAgentTrace(subAgentId: string, status?: 'success' | 'error'): void {
  const trace = subAgentTraces.get(subAgentId);
  if (!trace) return;
  finalizeTrace(trace, status);
  archiveTrace(trace);

  // End the link span on parent trace
  if (langfuseClient && trace.parentTraceId) {
    const lfParent = langfuseClient.trace({ id: trace.parentTraceId });
    lfParent.span({
      id: `${trace.traceId}-link`,
      endTime: new Date(),
      statusMessage: status ?? 'success',
    });
  }
}

/** Get live trace stats for a sub-agent. */
export function getSubAgentTraceStats(subAgentId: string): TraceStats | null {
  const trace = subAgentTraces.get(subAgentId);
  if (!trace) return null;
  return computeStats(trace);
}

// ── Query API (for backend integration) ─────────────────────────────────────

/** Get all active traces (main agents). */
export function getActiveTraces(): TraceRecord[] {
  return [...activeTraces.values()];
}

/** Get all active sub-agent traces. */
export function getActiveSubAgentTraces(): TraceRecord[] {
  return [...subAgentTraces.values()];
}

/** Get completed trace history. */
export function getTraceHistory(): TraceRecord[] {
  return [...traceHistory];
}

/** Get a specific trace by ID (searches active + history). */
export function getTraceById(traceId: string): TraceRecord | null {
  for (const t of activeTraces.values()) {
    if (t.traceId === traceId) return t;
  }
  for (const t of subAgentTraces.values()) {
    if (t.traceId === traceId) return t;
  }
  for (const t of traceHistory) {
    if (t.traceId === traceId) return t;
  }
  return null;
}

// ── Shared helpers ──────────────────────────────────────────────────────────

function finalizeSpan(
  trace: TraceRecord,
  spanId: string,
  opts?: { inputTokens?: number; outputTokens?: number; status?: 'success' | 'error' },
): void {
  const span = trace.spans.get(spanId);
  if (!span) return;

  span.endTime = Date.now();
  span.status = opts?.status ?? 'success';
  span.inputTokens = opts?.inputTokens ?? 0;
  span.outputTokens = opts?.outputTokens ?? 0;
  span.tokens = span.inputTokens + span.outputTokens;
  span.costUsd = span.inputTokens * COST_PER_INPUT_TOKEN + span.outputTokens * COST_PER_OUTPUT_TOKEN;

  trace.totalTokens += span.tokens;
  trace.totalCostUsd += span.costUsd;

  if (langfuseClient) {
    const lfTrace = langfuseClient.trace({ id: trace.traceId });
    if (span.tokens > 0) {
      lfTrace.generation({
        id: spanId,
        endTime: new Date(),
        usage: { input: span.inputTokens, output: span.outputTokens },
        statusMessage: span.status,
      });
    } else {
      lfTrace.span({
        id: spanId,
        endTime: new Date(),
        statusMessage: span.status,
      });
    }
  }
}

function finalizeTrace(trace: TraceRecord, status?: 'success' | 'error'): void {
  for (const span of trace.spans.values()) {
    if (!span.endTime) {
      span.endTime = Date.now();
      span.status = status ?? 'success';
    }
  }

  if (langfuseClient) {
    langfuseClient.trace({
      id: trace.traceId,
      metadata: {
        totalTokens: trace.totalTokens,
        totalCostUsd: trace.totalCostUsd,
        status: status ?? 'success',
        childTraceIds: trace.childTraceIds,
      },
    });
  }
}

function computeStats(trace: TraceRecord): TraceStats {
  let activeSpans = 0;
  let hasError = false;
  for (const span of trace.spans.values()) {
    if (!span.endTime) activeSpans++;
    if (span.status === 'error') hasError = true;
  }

  return {
    latencyMs: Date.now() - trace.startTime,
    totalTokens: trace.totalTokens,
    costUsd: trace.totalCostUsd,
    activeSpans,
    totalSpans: trace.spans.size,
    status: hasError ? 'error' : activeSpans > 0 ? 'running' : 'success',
    traceId: trace.traceId,
  };
}

function isLLMTool(toolName: string): boolean {
  return ['Read', 'Edit', 'Write', 'Bash', 'Grep', 'Glob', 'WebFetch', 'WebSearch'].includes(toolName);
}

/** Flush Langfuse client (call on shutdown). */
export async function flushTracing(): Promise<void> {
  if (langfuseClient) {
    await langfuseClient.shutdownAsync();
  }
}
