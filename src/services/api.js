export class ApiError extends Error {
  constructor(message, status, details) {
    super(message)
    this.status = status
    this.details = details
  }
}

export async function api(path, options = {}) {
  const response = await fetch(path, {
    method: options.method || 'GET',
    credentials: 'include',
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.idempotencyKey ? { 'Idempotency-Key': options.idempotencyKey } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  })
  const text = await response.text()
  const data = text ? JSON.parse(text) : {}
  if (response.status === 401 && !path.includes('/auth/login')) {
    window.dispatchEvent(new Event('auth:expired'))
  }
  if (!response.ok) throw new ApiError(data.error || 'Something went wrong. Please try again.', response.status, data.details)
  return data
}
