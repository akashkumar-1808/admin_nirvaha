import { NextRequest } from 'next/server';
import { verifyUserRequest } from '@/lib/auth';
import { apiError, apiSuccess, handleApiError, ApiErrorCode } from '@/lib/apiResponse';

export const runtime = 'nodejs';

const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';

interface IncomingChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export async function POST(req: NextRequest) {
  try {
    const authResult = await verifyUserRequest(req);
    if (!authResult.authorized) {
      return apiError(
        authResult.error || 'Authentication required',
        authResult.status || 401,
        ApiErrorCode.UNAUTHORIZED
      );
    }

    const apiKey = process.env.GROQ_API_KEY || process.env.EXPO_PUBLIC_GROQ_API_KEY;
    if (!apiKey) {
      return apiError(
        'Server AI key is not configured (set GROQ_API_KEY in server environment).',
        503,
        'AI_NOT_CONFIGURED'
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
      return apiError('Messages must be a non-empty array (max 30 turns).', 400, ApiErrorCode.VALIDATION_ERROR);
    }

    const sanitizedMessages: IncomingChatMessage[] = [];
    for (const msg of body.messages) {
      if (!msg || typeof msg !== 'object') {
        return apiError('Invalid message format.', 400, ApiErrorCode.VALIDATION_ERROR);
      }
      const m = msg as { role?: unknown; content?: unknown };
      if (
        (m.role !== 'system' && m.role !== 'user' && m.role !== 'assistant') ||
        typeof m.content !== 'string' ||
        m.content.trim().length === 0 ||
        m.content.length > 8000
      ) {
        return apiError('Each message must have a valid role and non-empty content (max 8000 chars).', 400, ApiErrorCode.VALIDATION_ERROR);
      }
      sanitizedMessages.push({ role: m.role, content: m.content });
    }

    const model =
      typeof body.model === 'string' && /^[a-zA-Z0-9._:/-]{3,80}$/.test(body.model)
        ? body.model
        : 'llama-3.3-70b-versatile';
    const temperature = Math.min(1.2, Math.max(0, Number(body.temperature ?? 0.72) || 0.72));
    const topP = Math.min(1, Math.max(0.1, Number(body.topP ?? 0.95) || 0.95));
    const maxTokens = Math.min(900, Math.max(32, Math.round(Number(body.maxTokens ?? 600) || 600)));

    const upstream = await fetch(GROQ_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: sanitizedMessages,
        temperature,
        top_p: topP,
        max_tokens: maxTokens,
      }),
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

    return apiSuccess({ reply: replyText });
  } catch (error) {
    return handleApiError(error);
  }
}
