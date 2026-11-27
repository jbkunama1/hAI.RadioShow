/**
 * Gemini Managed Agents client.
 * The server only sends user prompts — no inline system instructions.
 */

/* ────────────────────────────────────────────────────────── */
/*  Types                                                      */
/* ────────────────────────────────────────────────────────── */

import { getEffectiveGeminiApiKey } from "./studioAuth.ts";

export interface InteractionOptions {
  prompt: string;
  apiKey?: string;
  agentName?: string;
  environmentId?: string;
  previousInteractionId?: string;
  stream?: boolean;
  inlineSources?: Array<{
    type: string;
    content: string;
    target: string;
  }>;
  tools?: Array<{
    type: string;
    [key: string]: unknown;
  }>;
  signal?: AbortSignal;
}

export interface AgentEvent {
  type:
    | "thinking"
    | "text"
    | "tool_call"
    | "tool_result"
    | "interaction"
    | "complete"
    | "error"
    | "done";
  text?: string;
  name?: string;
  arguments?: Record<string, unknown>;
  result?: string;
  interaction?: Record<string, unknown>;
  message?: string;
}

/* ────────────────────────────────────────────────────────── */
/*  Create an interaction                                       */
/* ────────────────────────────────────────────────────────── */
export const API_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";

export async function createInteraction(
  opts: InteractionOptions
): Promise<Response> {
  const agentName = opts.agentName ?? "antigravity-preview-05-2026";

  const payload: Record<string, unknown> = {
    agent: agentName,
    input: [
      {
        type: "text",
        text: opts.prompt,
      },
    ],
    tools: opts.tools ?? [
      { type: "code_execution" },
      { type: "google_search" },
      { type: "url_context" },
    ],
    stream: true,
  };

  // Environment config
  if (opts.environmentId) {
    payload.environment = { env_id: opts.environmentId };
  } else {
    // SECURITY: Never inject GEMINI_API_KEY or x-goog-api-key into the remote
    // bash sandbox. All Gemini TTS, music, metadata, and cover image synthesis
    // runs strictly on the Node server after research/script preparation.
    const envConfig: Record<string, unknown> = {
      type: "remote",
      sources: opts.inlineSources ?? [],
      network: {
        allowlist: [
          { domain: "pypi.org" },
          { domain: "files.pythonhosted.org" },
          { domain: "hacker-news.firebaseio.com" },
          { domain: "news.ycombinator.com" },
          { domain: "api.github.com" },
          { domain: "github.com" },
          { domain: "raw.githubusercontent.com" },
          { domain: "arxiv.org" },
          { domain: "export.arxiv.org" },
        ],
      },
    };
    payload.environment = envConfig;
  }

  if (opts.previousInteractionId) {
    payload.previous_interaction_id = opts.previousInteractionId;
  }

  const apiKey = (opts.apiKey || getEffectiveGeminiApiKey()).trim();
  const response = await fetch(`${API_BASE_URL}/interactions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
      "x-server-timeout": "600",
      "Api-Revision": "2026-05-20",
      "x-goog-api-client": "applet-ai-radio/1.0.0",
    },
    body: JSON.stringify(payload),
    signal: opts.signal,
  });

  return response;
}

/* ────────────────────────────────────────────────────────── */
/*  Parse SSE stream                                            */
/* ────────────────────────────────────────────────────────── */

/**
 * Async generator that yields parsed AgentEvent objects from
 * the Gemini Managed Agents SSE stream.
 */
export async function* streamInteraction(
  response: Response
): AsyncGenerator<AgentEvent> {
  const reader = response.body?.getReader();
  if (!reader) {
    console.error(`[streamInteraction] Error: response.body.getReader() is undefined`);
    yield { type: "error", message: "No response body" };
    return;
  }

  const decoder = new TextDecoder();
  let buffer = "";
  let currentSseEvent: string | undefined;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }

      buffer += decoder.decode(value, { stream: true });

      // Process complete lines
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? ""; // Keep incomplete line in buffer

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) {
          currentSseEvent = undefined;
          continue;
        }

        if (trimmed.startsWith("event:")) {
          currentSseEvent = trimmed.slice(6).trim() || undefined;
          continue;
        }

        if (!trimmed.startsWith("data:")) {
          continue;
        }

        const dataStr = trimmed.slice(5).trim();
        if (!dataStr) continue;
        if (dataStr === "[DONE]") {
          yield { type: "done" };
          return;
        }

        try {
          const data = JSON.parse(dataStr) as Record<string, unknown>;
          if (!data.event_type && currentSseEvent) {
            data.event_type = currentSseEvent;
          }
          const event = parseAgentEvent(data);
          if (event) {
            yield event;
          }
        } catch (jsonErr: any) {
          console.warn(`[streamInteraction] Skipped malformed SSE JSON chunk: ${jsonErr.message}`);
          continue;
        }
      }
    }

    buffer += decoder.decode();
    const trailing = buffer.trim();
    if (trailing.startsWith("data:")) {
      const dataStr = trailing.slice(5).trim();
      if (dataStr && dataStr !== "[DONE]") {
        try {
          const data = JSON.parse(dataStr) as Record<string, unknown>;
          if (!data.event_type && currentSseEvent) {
            data.event_type = currentSseEvent;
          }
          const event = parseAgentEvent(data);
          if (event) yield event;
        } catch {
          // ignore trailing parse error
        }
      }
    }
  } catch (err: any) {
    console.error(`[streamInteraction] Stream read exception:`, err?.message || err);
    yield { type: "error", message: `Stream read exception: ${err.message}` };
  } finally {
    reader.releaseLock();
  }
}

/* ────────────────────────────────────────────────────────── */
/*  Parse a single raw SSE event into a frontend-friendly fmt  */
/* ────────────────────────────────────────────────────────── */

function extractStepToolEvent(step: Record<string, unknown>): AgentEvent | null {
  const resultVal = step.result !== undefined ? step.result : step.response;
  if (
    step.type === "function_result" ||
    step.type === "code_execution_result" ||
    (resultVal !== undefined && resultVal !== null)
  ) {
    let resultStr = "";
    if (resultVal === undefined || resultVal === null) {
      resultStr = "";
    } else if (typeof resultVal === "object") {
      resultStr = JSON.stringify(resultVal);
    } else {
      resultStr = String(resultVal);
    }
    return {
      type: "tool_result",
      name: (step.name as string | undefined) || (step.type === "code_execution_result" ? "code_execution" : undefined),
      result: resultStr,
    };
  }

  const argumentsObj =
    (step.arguments as Record<string, unknown> | undefined) ||
    ((step.call as Record<string, unknown> | undefined)?.arguments as Record<string, unknown> | undefined);
  const callName =
    (step.name as string | undefined) ||
    ((step.call as Record<string, unknown> | undefined)?.name as string | undefined) ||
    (step.type === "code_execution_call" ? "code_execution_call" : undefined);

  if (
    step.type === "function_call" ||
    step.type === "code_execution_call" ||
    callName ||
    argumentsObj
  ) {
    return {
      type: "tool_call",
      name: callName || "code_execution_call",
      arguments: argumentsObj ?? {},
    };
  }

  return null;
}

function parseAgentEvent(
  event: Record<string, unknown>
): AgentEvent | null {
  const eventType = event.event_type as string | undefined;

  if (
    eventType === "interaction.created" ||
    eventType === "interaction.start" ||
    eventType === "interaction.status_update"
  ) {
    const nestedData = event.data as Record<string, unknown> | undefined;
    return {
      type: "interaction",
      interaction:
        (event.interaction as Record<string, unknown>) ??
        (nestedData?.interaction as Record<string, unknown>) ??
        event,
    };
  }

  if (eventType === "step.start") {
    const step = event.step as Record<string, unknown> | undefined;
    if (!step) return null;
    // Emit tool calls/results carried directly on step.start (e.g., function_result, function_call)
    const toolEvent = extractStepToolEvent(step);
    if (toolEvent) return toolEvent;
    // Thought/text step start markers have no payload yet; content arrives in step.delta
    return null;
  }

  if (
    eventType === "step.stop" ||
    eventType === "step.end" ||
    eventType === "content.start" ||
    eventType === "content.stop" ||
    eventType === "heartbeat" ||
    eventType === "ping"
  ) {
    return null;
  }

  if (eventType === "error" || eventType === "interaction.failed") {
    const errObj = event.error as Record<string, unknown> | undefined;
    const message =
      (typeof errObj?.message === "string" && errObj.message) ||
      (typeof event.message === "string" && event.message) ||
      "Agent interaction failed";
    return { type: "error", message };
  }

  if (eventType === "step.delta") {
    const delta = event.delta as Record<string, unknown> | undefined;
    if (!delta) return null;

    // 1. Tool calls & results (function calls/results, code execution output, etc.)
    const toolEvent = extractStepToolEvent(delta);
    if (toolEvent) return toolEvent;

    // 2. Text & Reasoning / Thinking deltas (content modalities)
    let extractedText = "";
    let isThinking = false;

    // Check if the step delta is annotated as a thought/reasoning step
    if (
      delta.type === "thought_summary" ||
      delta.type === "thinking" ||
      delta.type === "thought" ||
      delta.type === "thought_delta"
    ) {
      isThinking = true;
    }

    if (typeof delta.text === "string") {
      extractedText = delta.text;
    } else if (typeof delta.thought === "string") {
      extractedText = delta.thought;
      isThinking = true;
    } else if (typeof delta.summary === "string" && isThinking) {
      extractedText = delta.summary;
    }

    // Parse the content modalities representation: "content" represents modalities only
    const content = delta.content;
    if (content !== undefined && content !== null) {
      if (Array.isArray(content)) {
        for (const part of content) {
          if (part && typeof part === "object") {
            const partObj = part as Record<string, unknown>;
            if (partObj.type === "thought") {
              isThinking = true;
              if (typeof partObj.text === "string") {
                extractedText += partObj.text;
              } else if (typeof partObj.thought === "string") {
                extractedText += partObj.thought;
              }
            } else if (partObj.type === "text" && typeof partObj.text === "string") {
              extractedText += partObj.text;
            } else if (typeof partObj.text === "string") {
              extractedText += partObj.text;
            } else if (typeof partObj.thought === "string") {
              extractedText += partObj.thought;
              isThinking = true;
            }
          } else if (typeof part === "string") {
            extractedText += part;
          }
        }
      } else if (typeof content === "object") {
        const cObj = content as Record<string, unknown>;
        if (cObj.type === "thought") {
          isThinking = true;
          if (typeof cObj.text === "string") {
            extractedText = cObj.text;
          } else if (typeof cObj.thought === "string") {
            extractedText = cObj.thought;
          }
        } else if (cObj.type === "text" && typeof cObj.text === "string") {
          extractedText = cObj.text;
        } else if (typeof cObj.text === "string") {
          extractedText = cObj.text;
        } else if (typeof cObj.thought === "string") {
          extractedText = cObj.thought;
          isThinking = true;
        }
      } else if (typeof content === "string") {
        extractedText = content;
      }
    }

    if (extractedText) {
      return {
        type: isThinking ? "thinking" : "text",
        text: extractedText,
      };
    }

    return null;
  }

  // Fallback for step payloads delivered without an explicit event_type wrapper
  if (!eventType && event.step && typeof event.step === "object") {
    return extractStepToolEvent(event.step as Record<string, unknown>);
  }

  // Interaction complete
  if (eventType === "interaction.completed" || eventType === "interaction.complete") {
    return {
      type: "complete",
      interaction: (event.interaction as Record<string, unknown>) ?? {},
    };
  }

  if (process.env.DEBUG_AGENT_SSE === "1") {
    console.log(`[parseAgentEvent] Ignored event_type="${eventType}"`);
  }
  return null;
}
