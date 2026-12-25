import { cronJobs } from 'convex/server'
import { internal } from './_generated/api'

const crons = cronJobs()

// Run daily after US market close & IBKR end-of-day Flex statement generation
crons.daily(
  'sync-ibkr-flex-connections',
  { hourUTC: 4, minuteUTC: 30 },
  internal.ibkrFlex.syncAllIbkrConnections,
)

// Run daily after Bank of Israel publishes representative FX rates (~15:30 Israel time)
crons.daily(
  'sync-boi-fx-rates',
  { hourUTC: 14, minuteUTC: 0 },
  internal.fxRates.syncBoiRates,
)

export default crons
