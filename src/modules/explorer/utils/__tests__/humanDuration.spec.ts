import { humanDuration } from "../humanDuration"

describe("humanDuration", () => {
  it.each([
    [30, "less than a minute"],
    [60, "1 minute"],
    [5 * 60, "5 minutes"],
    [3600, "1 hour"],
    [3600 + 5 * 60, "1 hour 5 minutes"],
    [2 * 86400 + 3 * 3600 + 7 * 60, "2 days 3 hours"],
    [86400 + 59, "1 day"]
  ])("%i seconds reads %s", (seconds, text) => {
    expect(humanDuration(seconds)).toBe(text)
  })
})
