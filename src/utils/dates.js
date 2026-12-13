const TIME_ZONE = 'Africa/Cairo'

function parts(date) {
  const bag = {}
  for (const part of new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)) {
    if (part.type !== 'literal') bag[part.type] = Number(part.value)
  }
  return bag
}

function utcFromZoned(year, month, day) {
  let utc = new Date(Date.UTC(year, month - 1, day))
  for (let i = 0; i < 3; i += 1) {
    const bag = {}
    for (const part of new Intl.DateTimeFormat('en-US', {
      timeZone: TIME_ZONE,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).formatToParts(utc)) {
      if (part.type !== 'literal') bag[part.type] = Number(part.value)
    }
    const asUtc = Date.UTC(bag.year, bag.month - 1, bag.day, bag.hour, bag.minute, bag.second)
    const next = new Date(Date.UTC(year, month - 1, day) - (asUtc - utc.getTime()))
    if (next.getTime() === utc.getTime()) return next
    utc = next
  }
  return utc
}

function shift(dateParts, days) {
  const next = new Date(Date.UTC(dateParts.year, dateParts.month - 1, dateParts.day + days))
  return { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate() }
}

export function rangeForPreset(preset) {
  const today = parts(new Date())
  let start = today
  let end = shift(today, 1)
  if (preset === 'yesterday') {
    start = shift(today, -1)
    end = today
  } else if (preset === 'week') {
    const weekday = new Date(Date.UTC(today.year, today.month - 1, today.day)).getUTCDay()
    start = shift(today, -((weekday + 1) % 7))
  } else if (preset === 'month') {
    start = { ...today, day: 1 }
  }
  return { from: utcFromZoned(start.year, start.month, start.day).toISOString(), to: utcFromZoned(end.year, end.month, end.day).toISOString(), preset }
}

export function rangeFromDates(fromDate, toDate) {
  const [fy, fm, fd] = fromDate.split('-').map(Number)
  const [ty, tm, td] = toDate.split('-').map(Number)
  const end = shift({ year: ty, month: tm, day: td }, 1)
  return {
    from: utcFromZoned(fy, fm, fd).toISOString(),
    to: utcFromZoned(end.year, end.month, end.day).toISOString(),
    preset: 'custom',
  }
}
