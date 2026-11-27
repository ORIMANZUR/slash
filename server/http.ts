/**
 * JSON over HTTP for the outside services Slash talks to (IP lookup, profile search).
 * They never throw on an HTTP error status: callers read `status` and decide.
 * Pass `AbortSignal.timeout(ms)` as the signal to put a time limit on a call.
 */
export interface JsonResponse {
  status: number;
  data: any;
}

export async function getJson(url: string, headers: Record<string, string>, signal: AbortSignal): Promise<JsonResponse> {
  const response = await fetch(url, { headers: { Accept: 'application/json', ...headers }, signal });
  return { status: response.status, data: await readJson(response) };
}

export async function postJson(url: string, body: unknown, headers: Record<string, string>, signal: AbortSignal): Promise<JsonResponse> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
    body: JSON.stringify(body),
    signal,
  });
  return { status: response.status, data: await readJson(response) };
}

async function readJson(response: Response): Promise<any> {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
