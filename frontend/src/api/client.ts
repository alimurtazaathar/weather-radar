/** The error shape every endpoint returns. `code` is stable; `fields` names invalid input. */
interface ErrorBody {
  error: { code: string; message: string; fields: Record<string, string[]> };
}

export class ApiError extends Error {
  readonly code: string;
  readonly fields: Record<string, string[]>;

  constructor({ code, message, fields }: ErrorBody["error"]) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.fields = fields;
  }
}

/** Calls the backend. Throws `ApiError` for every failure except an aborted request. */
export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, init);
  } catch (error) {
    if (init?.signal?.aborted) throw error;
    throw new ApiError({
      code: "network_error",
      message: "Can't reach the server. Check your connection and try again.",
      fields: {},
    });
  }
  const body: unknown = await response.json().catch(() => null);
  if (response.ok && body !== null) return body as T;
  // The hosting platform can fail a request before it reaches the backend.
  throw new ApiError(
    isErrorBody(body)
      ? body.error
      : {
          code: "internal_error",
          message: "Something went wrong. Try again.",
          fields: {},
        },
  );
}

function isErrorBody(body: unknown): body is ErrorBody {
  return typeof body === "object" && body !== null && "error" in body;
}
