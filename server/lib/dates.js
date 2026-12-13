export const TIME_ZONE = 'Africa/Cairo'

export function zonedParts(date, timeZone = TIME_ZONE) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
  const parts = {}
  for (const part of fmt.formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value)
  }
  return parts
}

export function zonedTimeToUtc(year, month, day, hour = 0, minute = 0, second = 0, timeZone = TIME_ZONE) {
  let utc = new Date(Date.UTC(year, month - 1, day, hour, minute, second))
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = zonedParts(utc, timeZone)
    const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second)
    const offset = asUtc - utc.getTime()
    const corrected = new Date(Date.UTC(year, month - 1, day, hour, minute, second) - offset)
    if (corrected.getTime() === utc.getTime()) return corrected
    utc = corrected
  }
  return utc
}

export function dateKey(date, timeZone = TIME_ZONE) {
  const parts = zonedParts(date, timeZone)
  const month = String(parts.month).padStart(2, '0')
  const day = String(parts.day).padStart(2, '0')
  return `${parts.year}${month}${day}`
}

export function addDays(parts, days) {
  const utc = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days))
  return { year: utc.getUTCFullYear(), month: utc.getUTCMonth() + 1, day: utc.getUTCDate() }
}

export function startOfZonedDay(parts, timeZone = TIME_ZONE) {
  return zonedTimeToUtc(parts.year, parts.month, parts.day, 0, 0, 0, timeZone)
}

export function parseRange(query) {
  const now = new Date()
  const today = zonedParts(now)
  let fromParts = today
  let toExclusive = addDays(today, 1)

  if (query.from && query.to) {
    const fromDate = new Date(query.from)
    const toDate = new Date(query.to)
    if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) {
      return { from: startOfZonedDay(today), to: startOfZonedDay(addDays(today, 1)) }
    }
    return { from: fromDate, to: toDate }
  }

  const preset = query.preset || 'today'
  if (preset === 'yesterday') {
    fromParts = addDays(today, -1)
    toExclusive = today
  } else if (preset === 'week') {
    const weekday = new Date(Date.UTC(today.year, today.month - 1, today.day)).getUTCDay()
    const daysSinceSaturday = (weekday + 1) % 7
    fromParts = addDays(today, -daysSinceSaturday)
    toExclusive = addDays(today, 1)
  } else if (preset === 'month') {
    fromParts = { ...today, day: 1 }
    toExclusive = addDays(today, 1)
  }

  return {
    from: startOfZonedDay(fromParts),
    to: startOfZonedDay(toExclusive),
  }
}

export function previousRange(range) {
  const length = range.to.getTime() - range.from.getTime()
  return {
    from: new Date(range.from.getTime() - length),
    to: new Date(range.from.getTime()),
  }
}
