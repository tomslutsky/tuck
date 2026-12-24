import { httpRouter } from 'convex/server'
import { ingestRawFinancialRecords } from './rawIngestion'

const http = httpRouter()

http.route({
  path: '/api/v1/raw-ingestions',
  method: 'POST',
  handler: ingestRawFinancialRecords,
})

export default http
