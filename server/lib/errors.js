export class HttpError extends Error {
  constructor(status, message, details) {
    super(message)
    this.status = status
    this.details = details
  }
}

export function isUniqueError(error) {
  return error?.code === 'P2002'
}
