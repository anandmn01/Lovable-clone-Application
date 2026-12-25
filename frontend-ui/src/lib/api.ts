import type {
  AuthResponse,
  ChatResponse,
  DeployResponse,
  FileTreeDto,
  MemberResponse,
  ProjectResponse,
  ProjectRole,
  ProjectSummary,
  SubscriptionResponse,
} from '../types/api';

const BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '';

export class ApiRequestError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

let onUnauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorizedHandler = handler;
}

async function extractErrorMessage(res: Response): Promise<string> {
  const rawText = await res.text().catch(() => '');
  if (!rawText) {
    return `Request failed (${res.status} ${res.statusText})`;
  }
  try {
    const parsed = JSON.parse(rawText) as {
      message?: string;
      error?: string;
      errors?: Array<{ field?: string; message?: string }>;
    };
    if (parsed.errors && parsed.errors.length > 0) {
      return parsed.errors.map((e) => `${e.field ?? 'field'}: ${e.message ?? 'invalid'}`).join(', ');
    }
    return parsed.message || parsed.error || rawText;
  } catch {
    return rawText;
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null,
  expectText = false,
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers,
  });

  if (res.status === 401 && token && onUnauthorizedHandler) {
    onUnauthorizedHandler();
  }

  if (!res.ok) {
    throw new ApiRequestError(res.status, await extractErrorMessage(res));
  }

  if (res.status === 204) {
    return undefined as T;
  }

  if (expectText) {
    return (await res.text()) as T;
  }

  return (await res.json()) as T;
}

export const authApi = {
  login(username: string, password: string): Promise<AuthResponse> {
    return request<AuthResponse>('/api/v1/account/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
  },

  signup(username: string, name: string, password: string): Promise<AuthResponse> {
    return request<AuthResponse>('/api/v1/account/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ username, name, password }),
    });
  },
};

export const billingApi = {
  getSubscription(token: string): Promise<SubscriptionResponse> {
    return request<SubscriptionResponse>('/api/v1/account/api/me/subscription', {}, token);
  },

  createCheckout(token: string, planId: number): Promise<{ checkoutUrl: string }> {
    return request<{ checkoutUrl: string }>(
      '/api/v1/account/api/payments/checkout',
      { method: 'POST', body: JSON.stringify({ planId }) },
      token,
    );
  },

  openPortal(token: string): Promise<{ portalUrl: string }> {
    return request<{ portalUrl: string }>(
      '/api/v1/account/api/payments/portal',
      { method: 'POST' },
      token,
    );
  },
};

export const projectsApi = {
  list(token: string): Promise<ProjectSummary[]> {
    return request<ProjectSummary[]>('/api/v1/workspace/projects', {}, token);
  },

  getById(token: string, projectId: number): Promise<ProjectSummary> {
    return request<ProjectSummary>(`/api/v1/workspace/projects/${projectId}`, {}, token);
  },

  create(token: string, name: string): Promise<ProjectResponse> {
    return request<ProjectResponse>(
      '/api/v1/workspace/projects',
      { method: 'POST', body: JSON.stringify({ name }) },
      token,
    );
  },

  rename(token: string, projectId: number, name: string): Promise<ProjectResponse> {
    return request<ProjectResponse>(
      `/api/v1/workspace/projects/${projectId}`,
      { method: 'PATCH', body: JSON.stringify({ name }) },
      token,
    );
  },

  remove(token: string, projectId: number): Promise<void> {
    return request<void>(`/api/v1/workspace/projects/${projectId}`, { method: 'DELETE' }, token);
  },

  deploy(token: string, projectId: number): Promise<DeployResponse> {
    return request<DeployResponse>(
      `/api/v1/workspace/projects/${projectId}/deploy`,
      { method: 'POST' },
      token,
    );
  },
};

export const filesApi = {
  getTree(token: string, projectId: number): Promise<FileTreeDto> {
    return request<FileTreeDto>(`/api/v1/workspace/projects/${projectId}/files`, {}, token);
  },

  getContent(token: string, projectId: number, path: string): Promise<string> {
    const query = new URLSearchParams({ path }).toString();
    return request<string>(
      `/api/v1/workspace/projects/${projectId}/files/content?${query}`,
      {},
      token,
      true,
    );
  },
};

export const membersApi = {
  list(token: string, projectId: number): Promise<MemberResponse[]> {
    return request<MemberResponse[]>(`/api/v1/workspace/projects/${projectId}/members`, {}, token);
  },

  invite(token: string, projectId: number, username: string, role: ProjectRole): Promise<MemberResponse> {
    return request<MemberResponse>(
      `/api/v1/workspace/projects/${projectId}/members`,
      { method: 'POST', body: JSON.stringify({ username, role }) },
      token,
    );
  },

  updateRole(
    token: string,
    projectId: number,
    memberId: number,
    role: ProjectRole,
  ): Promise<MemberResponse> {
    return request<MemberResponse>(
      `/api/v1/workspace/projects/${projectId}/members/${memberId}`,
      { method: 'PATCH', body: JSON.stringify({ role }) },
      token,
    );
  },

  remove(token: string, projectId: number, memberId: number): Promise<void> {
    return request<void>(
      `/api/v1/workspace/projects/${projectId}/members/${memberId}`,
      { method: 'DELETE' },
      token,
    );
  },
};

export const chatApi = {
  getHistory(token: string, projectId: number): Promise<ChatResponse[]> {
    return request<ChatResponse[]>(`/api/v1/intelligence/chat/projects/${projectId}`, {}, token);
  },

  async stream(
    token: string,
    projectId: number,
    message: string,
    onChunk: (text: string) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const res = await fetch(`${BASE_URL}/api/v1/intelligence/chat/stream`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ projectId, message }),
      signal,
    });

    if (res.status === 401 && onUnauthorizedHandler) {
      onUnauthorizedHandler();
    }

    if (!res.ok) {
      throw new ApiRequestError(res.status, await extractErrorMessage(res));
    }

    if (!res.body) {
      throw new Error('Streaming response body unavailable');
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let streamError: string | null = null;

    const processLine = (rawLine: string) => {
      const line = rawLine.replace(/\r$/, '');
      if (!line.startsWith('data:')) {
        return;
      }
      const payload = line.slice(5).trim();
      if (!payload) {
        return;
      }
      try {
        const parsed = JSON.parse(payload) as { text?: string };
        if (parsed.text) {
          const errorMatch = parsed.text.match(/<message phase="error">([\s\S]*?)<\/message>/);
          if (errorMatch) {
            const prefix = parsed.text.slice(0, errorMatch.index);
            if (prefix) {
              onChunk(prefix);
            }
            streamError = errorMatch[1].trim() || 'Streaming interrupted';
            return;
          }
          onChunk(parsed.text);
        }
      } catch {
        onChunk(payload);
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        processLine(line);
      }
      if (streamError) {
        await reader.cancel().catch(() => {});
        throw new Error(streamError);
      }
    }

    if (buffer.trim()) {
      processLine(buffer);
      if (streamError) {
        throw new Error(streamError);
      }
    }
  },
};
