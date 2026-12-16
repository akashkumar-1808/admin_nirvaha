import { NextRequest } from 'next/server';
import { verifyUserRequest } from '@/lib/auth';
import { apiError, apiSuccess, handleApiError, ApiErrorCode } from '@/lib/apiResponse';

export const runtime = 'nodejs';

const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';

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
      return apiError('Server AI key is not configured.', 503, 'AI_NOT_CONFIGURED');
    }

    let body: { base64Image?: unknown };
    try {
      body = (await req.json()) as { base64Image?: unknown };
    } catch {
      return apiError('Invalid JSON request body', 400, ApiErrorCode.BAD_REQUEST);
    }

    const img = typeof body.base64Image === 'string' ? body.base64Image.trim() : '';
    if (!img.startsWith('data:image/') || img.length > 6 * 1024 * 1024) {
      return apiError('A valid base64 data URI image (max 6 MB) is required.', 400, ApiErrorCode.VALIDATION_ERROR);
    }

    const upstream = await fetch(GROQ_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'meta-llama/llama-4-scout-17b-16e-instruct',
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: "Does the person in this image have a beard or noticeable facial hair? Answer strictly with a single word: 'yes' or 'no'.",
              },
              { type: 'image_url', image_url: { url: img } },
            ],
          },
        ],
        temperature: 0.1,
        max_tokens: 10,
      }),
    });

    const data = (await upstream.json().catch(() => ({}))) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const reply = data.choices?.[0]?.message?.content?.trim().toLowerCase() || '';
    return apiSuccess({ hasBeard: upstream.ok ? reply.includes('yes') : true });
  } catch (error) {
    return handleApiError(error);
  }
}
