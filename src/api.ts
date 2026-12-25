let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export async function apiRequest<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set('X-Requested-With', 'MadarStudio');
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    const message =
      (data && typeof data.error === 'string' && data.error) ||
      (res.status === 504 || res.status === 502
        ? 'انتهت مهلة الاتصال بالخادم، يرجى المحاولة مرة أخرى.'
        : `Request failed (${res.status})`);
    const err = new Error(message) as Error & { status?: number; payload?: unknown };
    err.status = res.status;
    err.payload = data;
    throw err;
  }
  return data as T;
}

export async function downloadProjectZip(projectId: string, slug: string): Promise<void> {
  const headers = new Headers({ 'X-Requested-With': 'MadarStudio' });
  if (inMemoryToken) headers.set('Authorization', `Bearer ${inMemoryToken}`);
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/download`, {
    headers,
    credentials: 'include',
  });
  if (!res.ok) {
    throw new Error('Failed to export project archive.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slug}.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface StreamProgressEvent {
  stage: 'analyzing' | 'streaming' | 'parsing' | 'building' | 'autofixing';
  charsReceived?: number;
  message?: string;
}

export async function streamSsePost<TDone>(
  url: string,
  body: unknown,
  onProgress: (ev: StreamProgressEvent) => void
): Promise<TDone> {
  const headers = new Headers({
    'Content-Type': 'application/json',
    'X-Requested-With': 'MadarStudio',
    Accept: 'text/event-stream',
  });
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  const res = await fetch(url, {
    method: 'POST',
    headers,
    credentials: 'include',
    body: JSON.stringify(body),
  });

  if (!res.ok || !res.body) {
    const contentType = res.headers.get('content-type') || '';
    const errPayload = contentType.includes('application/json') ? await res.json().catch(() => null) : null;
    const fallbackMsg =
      res.status === 504 || res.status === 502
        ? 'انتهت مهلة الاتصال أثناء البناء، يرجى إعادة المحاولة.'
        : `Request failed (${res.status})`;
    throw new Error(errPayload?.error || fallbackMsg);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let result: TDone | null = null;
  let streamError: string | null = null;

  const processBlock = (rawBlock: string) => {
    const trimmedBlock = rawBlock.trim();
    if (!trimmedBlock || trimmedBlock.startsWith(':')) return;
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of trimmedBlock.split('\n')) {
      if (line.startsWith(':')) continue;
      if (line.startsWith('event:')) eventName = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
    }
    if (dataLines.length === 0) return;
    const jsonText = dataLines.join('\n');
    try {
      const parsed = JSON.parse(jsonText);
      if (eventName === 'progress') {
        onProgress(parsed as StreamProgressEvent);
      } else if (eventName === 'done') {
        result = parsed as TDone;
      } else if (eventName === 'error') {
        streamError = parsed?.error || 'Stream failed';
      }
    } catch {
      // Ignore malformed partial chunk
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

    let sepIndex: number;
    while ((sepIndex = buffer.indexOf('\n\n')) !== -1) {
      const rawBlock = buffer.slice(0, sepIndex);
      buffer = buffer.slice(sepIndex + 2);
      processBlock(rawBlock);
    }
  }

  if (buffer.trim()) {
    processBlock(buffer);
  }

  if (streamError) {
    throw new Error(streamError);
  }
  if (result === null) {
    throw new Error('انقطع البث قبل اكتمال البناء، يرجى المحاولة مرة أخرى.');
  }
  return result;
}

