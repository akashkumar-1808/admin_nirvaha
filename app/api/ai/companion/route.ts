import { NextRequest } from 'next/server';
import { verifyUserRequest } from '@/lib/auth';
import { apiError, apiSuccess, handleApiError, ApiErrorCode } from '@/lib/apiResponse';
import {
  checkNirvahaGuardrails,
  matchContextualSuggestions,
  NIRVAHA_SYSTEM_PROMPT,
} from '@/lib/nirvahaChatGuardrails';

export const runtime = 'nodejs';

const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';
const DEFAULT_MODEL = 'llama-3.3-70b-versatile';
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 20;

const rateLimitStore = new Map<string, number[]>();

export function checkUserRateLimit(uid: string, nowMs = Date.now()): boolean {
  const timestamps = (rateLimitStore.get(uid) || []).filter(
    (ts) => nowMs - ts < RATE_LIMIT_WINDOW_MS
  );
  if (timestamps.length >= RATE_LIMIT_MAX_REQUESTS) {
    rateLimitStore.set(uid, timestamps);
    return false;
  }
  timestamps.push(nowMs);
  rateLimitStore.set(uid, timestamps);
  return true;
}

interface IncomingChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export async function POST(req: NextRequest) {
  try {
    const authResult = await verifyUserRequest(req);
    if (!authResult.authorized || !authResult.uid) {
      return apiError(
        authResult.error || 'Authentication required',
        authResult.status || 401,
        ApiErrorCode.UNAUTHORIZED
      );
    }

    if (!checkUserRateLimit(authResult.uid)) {
      return apiError(
        'Too many messages in a short time. Please take a breath and try again in a moment.',
        429,
        'RATE_LIMITED'
      );
    }

    let body: {
      messages?: unknown;
      model?: unknown;
      temperature?: unknown;
      topP?: unknown;
      maxTokens?: unknown;
    };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return apiError('Invalid JSON request body', 400, ApiErrorCode.BAD_REQUEST);
    }

    if (!Array.isArray(body.messages) || body.messages.length === 0 || body.messages.length > 30) {
      return apiError(
        'Messages must be a non-empty array (max 30 turns).',
        400,
        ApiErrorCode.VALIDATION_ERROR
      );
    }

    // Strip any client-supplied system messages and enforce server-side Nirvaha prompt
    const conversationTurns: IncomingChatMessage[] = [];
    for (const msg of body.messages) {
      if (!msg || typeof msg !== 'object') {
        return apiError('Invalid message format.', 400, ApiErrorCode.VALIDATION_ERROR);
      }
      const m = msg as { role?: unknown; content?: unknown };
      if (m.role === 'system') continue;
      if (
        (m.role !== 'user' && m.role !== 'assistant') ||
        typeof m.content !== 'string' ||
        m.content.trim().length === 0 ||
        m.content.length > 4000
      ) {
        return apiError(
          'Each message must have a valid role and non-empty content (max 4000 chars).',
          400,
          ApiErrorCode.VALIDATION_ERROR
        );
      }
      conversationTurns.push({ role: m.role, content: m.content.trim() });
    }

    if (conversationTurns.length === 0) {
      return apiError('At least one user message is required.', 400, ApiErrorCode.VALIDATION_ERROR);
    }

    const latestUserMsg = [...conversationTurns].reverse().find((m) => m.role === 'user');
    if (!latestUserMsg) {
      return apiError('At least one user message is required.', 400, ApiErrorCode.VALIDATION_ERROR);
    }

    // Server-side guardrails (emergency, prompt injection, off-topic)
    const guardrail = checkNirvahaGuardrails(latestUserMsg.content);
    if (guardrail.blocked && guardrail.reply) {
      return apiSuccess({
        reply: guardrail.reply,
        suggestions: guardrail.suggestions,
      });
    }

    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) {
      return apiError(
        'Nirvaha Chat service is temporarily unavailable (server GROQ_API_KEY not configured).',
        503,
        'AI_NOT_CONFIGURED'
      );
    }

    const model =
      typeof body.model === 'string' && /^[a-zA-Z0-9._:/-]{3,80}$/.test(body.model)
        ? body.model
        : DEFAULT_MODEL;
    const temperature = Math.min(0.9, Math.max(0.2, Number(body.temperature ?? 0.65) || 0.65));
    const topP = Math.min(1, Math.max(0.1, Number(body.topP ?? 0.9) || 0.9));
    const maxTokens = Math.min(550, Math.max(64, Math.round(Number(body.maxTokens ?? 420) || 420)));

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);

    try {
      const upstream = await fetch(GROQ_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: NIRVAHA_SYSTEM_PROMPT },
            ...conversationTurns.slice(-12),
          ],
          temperature,
          top_p: topP,
          max_tokens: maxTokens,
        }),
        signal: controller.signal,
      });

      const data = (await upstream.json().catch(() => ({}))) as {
        error?: { message?: string };
        choices?: Array<{ message?: { content?: string } }>;
      };
      if (!upstream.ok) {
        return apiError(
          data.error?.message || 'AI provider request failed',
          upstream.status >= 400 && upstream.status < 500 ? upstream.status : 502,
          'AI_UPSTREAM_ERROR'
        );
      }

      const replyText = data.choices?.[0]?.message?.content?.trim();
      if (!replyText) {
        return apiError('Empty response from AI provider', 502, 'AI_EMPTY_RESPONSE');
      }

      const suggestions = matchContextualSuggestions(`${latestUserMsg.content} ${replyText}`);
      return apiSuccess({ reply: replyText, suggestions });
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        return apiError('Nirvaha Chat timed out. Please try again.', 504, 'AI_TIMEOUT');
      }
      throw err;
    } finally {
      clearTimeout(timeout);
    }
  } catch (error) {
    return handleApiError(error);
  }
}
