import { httpRouter } from 'convex/server'
import {
  companionSignIn,
  exchangeCompanionLinkCode,
} from './companionKeys'
import { ingestRawFinancialRecords } from './rawIngestion'
import { getSyncPlan } from './syncPlan'

const http = httpRouter()

http.route({
  path: '/api/v1/companion-auth',
  method: 'POST',
  handler: companionSignIn,
})

http.route({
  path: '/api/v1/companion-auth/exchange',
  method: 'POST',
  handler: exchangeCompanionLinkCode,
})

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
