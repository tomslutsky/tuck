import { httpRouter } from 'convex/server'
import { ingestRawFinancialRecords } from './rawIngestion'
import { getSyncPlan } from './syncPlan'

const http = httpRouter()

http.route({
  path: '/api/v1/raw-ingestions',
  method: 'POST',
  handler: ingestRawFinancialRecords,
})

http.route({
  path: '/api/v1/sync-plan',
  method: 'GET',
  handler: getSyncPlan,
})

export default http
