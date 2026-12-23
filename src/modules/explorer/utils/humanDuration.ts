const unit = (n: number, name: string) => `${n} ${name}${n === 1 ? "" : "s"}`

// A duration in words, at most two units, without zero parts: "5 minutes", "1 hour 5 minutes", "2 days 3 hours".
export const humanDuration = (seconds: number) => {
  const minutesTotal = Math.floor(seconds / 60)
  if (minutesTotal < 1) return "less than a minute"
  const days = Math.floor(minutesTotal / 1440)
  const hours = Math.floor((minutesTotal % 1440) / 60)
  const minutes = minutesTotal % 60
  if (days) return [unit(days, "day"), hours ? unit(hours, "hour") : ""].filter(Boolean).join(" ")
  if (hours) return [unit(hours, "hour"), minutes ? unit(minutes, "minute") : ""].filter(Boolean).join(" ")
  return unit(minutes, "minute")
}
