import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'

export const households = sqliteTable('households', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
})

export const providerConnections = sqliteTable(
  'provider_connections',
  {
    id: text('id').primaryKey(),
    householdId: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(), // RAW_INGESTION_PROVIDERS | 'ibkr'
    label: text('label').notNull().default(''),
    /** Key name in OS Keychain / SecretStore; actual secret is NEVER stored in SQLite. */
    secretKey: text('secret_key').notNull(),
    /** Optional browser profile directory key (e.g. 'hapoalim' or 'hapoalim-<id>'). */
    sessionProfileKey: text('session_profile_key'),
    manualLogin: integer('manual_login', { mode: 'boolean' })
      .notNull()
      .default(false),
    /** Provider-specific config JSON (e.g. {"flexQueryId":"..."} for IBKR). */
    configJson: text('config_json'),
    enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
    lastSyncAt: integer('last_sync_at'),
    lastSyncStatus: text('last_sync_status'), // 'ok' | 'error' | 'running'
    lastError: text('last_error'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uidx_provider_connections_secret_key').on(table.secretKey),
    uniqueIndex('uidx_provider_connections_session_profile_key').on(
      table.sessionProfileKey,
    ),
    index('idx_provider_connections_household_provider').on(
      table.householdId,
      table.provider,
    ),
  ],
)

export const rawIngestionBatches = sqliteTable(
  'raw_ingestion_batches',
  {
    id: text('id').primaryKey(),
    householdId: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    connectionId: text('connection_id').references(
      () => providerConnections.id,
      { onDelete: 'set null' },
    ),
    batchId: text('batch_id').notNull(),
    payloadHash: text('payload_hash').notNull(),
    payloadKind: text('payload_kind').notNull().default('bank'), // 'bank' | 'brokerage' | 'equity'
    transport: text('transport').notNull().default('local-collector'), // 'local-collector' | 'file-upload' | 'local-cron' | 'manual'
    rawBlobPath: text('raw_blob_path'),
    rawAccountsJson: text('raw_accounts_json'),
    receivedAt: integer('received_at').notNull(),
    provider: text('provider').notNull(),
    sourceJson: text('source_json').notNull(),
    coverageStartDate: text('coverage_start_date').notNull(),
    coverageScrapedAt: text('coverage_scraped_at').notNull(),
    coverageJson: text('coverage_json').notNull(),
    accountCount: integer('account_count').notNull(),
    transactionCount: integer('transaction_count').notNull(),
    futureDebitsJson: text('future_debits_json'),
    reconciliationStatus: text('reconciliation_status').notNull().default('pending'), // 'pending' | 'done' | 'failed'
    reconciledAt: integer('reconciled_at'),
    reconcilerVersion: integer('reconciler_version'),
    reconciliationStatsJson: text('reconciliation_stats_json'),
    reconciliationError: text('reconciliation_error'),
  },
  (table) => [
    uniqueIndex('uidx_batches_batch_id').on(table.batchId),
    index('idx_batches_household_provider_received').on(
      table.householdId,
      table.provider,
      table.receivedAt,
    ),
    index('idx_batches_household_received').on(
      table.householdId,
      table.receivedAt,
    ),
    index('idx_batches_household_connection_received').on(
      table.householdId,
      table.connectionId,
      table.receivedAt,
    ),
  ],
)

export const normalizedAccounts = sqliteTable(
  'normalized_accounts',
  {
    id: text('id').primaryKey(),
    householdId: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    accountNumber: text('account_number').notNull(),
    currency: text('currency'),
    /** Balance in integer minor units (e.g. agorot / cents). */
    balanceMinor: integer('balance_minor'),
    balanceDate: text('balance_date'),
    /** Credit card frame in integer minor units. */
    cardFrameMinor: integer('card_frame_minor'),
    cardType: text('card_type'), // 'bankIssued' | 'companyIssued'
    accountKind: text('account_kind'), // 'bank' | 'card' | 'savings'
    savingsAccount: integer('savings_account', { mode: 'boolean' }),
    earliestCoveredDate: text('earliest_covered_date'),
    latestCoveredDate: text('latest_covered_date'),
    lastSuccessfulSyncAt: integer('last_successful_sync_at').notNull(),
    lastBatchId: text('last_batch_id').references(
      () => rawIngestionBatches.id,
      { onDelete: 'set null' },
    ),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uidx_accounts_household_provider_number').on(
      table.householdId,
      table.provider,
      table.accountNumber,
    ),
    index('idx_accounts_household').on(table.householdId),
  ],
)

export const connectionAccounts = sqliteTable(
  'connection_accounts',
  {
    connectionId: text('connection_id')
      .notNull()
      .references(() => providerConnections.id, { onDelete: 'cascade' }),
    accountId: text('account_id')
      .notNull()
      .references(() => normalizedAccounts.id, { onDelete: 'cascade' }),
    lastSeenAt: integer('last_seen_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.connectionId, table.accountId] }),
    index('idx_connection_accounts_account').on(table.accountId),
  ],
)

export const normalizedTransactions = sqliteTable(
  'normalized_transactions',
  {
    id: text('id').primaryKey(),
    householdId: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    accountNumber: text('account_number').notNull(),
    dedupKey: text('dedup_key').notNull(),
    externalId: text('external_id'),
    type: text('type').notNull(), // 'normal' | 'installments'
    date: text('date').notNull(),
    processedDate: text('processed_date').notNull(),
    originalAmountMinor: integer('original_amount_minor').notNull(),
    originalCurrency: text('original_currency').notNull(),
    chargedAmountMinor: integer('charged_amount_minor').notNull(),
    chargedCurrency: text('charged_currency'),
    description: text('description').notNull(),
    memo: text('memo'),
    status: text('status').notNull(), // 'completed' | 'pending'
    installmentNumber: integer('installment_number'),
    installmentTotal: integer('installment_total'),
    providerCategory: text('provider_category'),
    merchantKey: text('merchant_key'),
    autoCategory: text('auto_category'),
    autoCategorySource: text('auto_category_source'), // 'rule' | 'heuristic' | 'provider'
    autoExcluded: integer('auto_excluded', { mode: 'boolean' }),
    firstSeenBatchId: text('first_seen_batch_id').references(
      () => rawIngestionBatches.id,
      { onDelete: 'set null' },
    ),
    lastSeenBatchId: text('last_seen_batch_id').references(
      () => rawIngestionBatches.id,
      { onDelete: 'set null' },
    ),
    firstSeenAt: integer('first_seen_at').notNull(),
    lastSeenAt: integer('last_seen_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    // Household overlay fields (never overwritten by bank reconciliation)
    householdCategory: text('household_category'),
    householdNotes: text('household_notes'),
    householdExcluded: integer('household_excluded', { mode: 'boolean' }),
    householdOneOff: integer('household_one_off', { mode: 'boolean' }),
    householdEarmarkId: text('household_earmark_id').references(
      () => cashflowEarmarks.id,
      { onDelete: 'set null' },
    ),
  },
  (table) => [
    uniqueIndex('uidx_txns_household_provider_acct_dedup').on(
      table.householdId,
      table.provider,
      table.accountNumber,
      table.dedupKey,
    ),
    index('idx_txns_household_date_id').on(
      table.householdId,
      table.date,
      table.id,
    ),
    index('idx_txns_household_provider_acct_date').on(
      table.householdId,
      table.provider,
      table.accountNumber,
      table.date,
    ),
    index('idx_txns_household_merchant_key').on(
      table.householdId,
      table.merchantKey,
    ),
    index('idx_txns_household_status').on(table.householdId, table.status),
    index('idx_txns_household_earmark_id').on(table.householdEarmarkId),
  ],
)

export const categoryRules = sqliteTable(
  'category_rules',
  {
    id: text('id').primaryKey(),
    householdId: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    matchKey: text('match_key').notNull(),
    sampleDescription: text('sample_description').notNull(),
    category: text('category').notNull(),
    excluded: integer('excluded', { mode: 'boolean' }),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uidx_rules_household_match_key').on(
      table.householdId,
      table.matchKey,
    ),
  ],
)

// ---------------------------------------------------------------------------
// Stage 2: Brokerage & Equity Awards (IBKR, Schwab EAC, Israeli Trustee)
// ---------------------------------------------------------------------------

export const normalizedBrokerageAccounts = sqliteTable(
  'normalized_brokerage_accounts',
  {
    id: text('id').primaryKey(),
    householdId: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(), // 'ibkr' | 'schwab' | 'trustee'
    accountNumber: text('account_number').notNull(),
    baseCurrency: text('base_currency').notNull(),
    navInBaseMinor: integer('nav_in_base_minor'),
    navDate: text('nav_date'),
    earliestCoveredDate: text('earliest_covered_date'),
    latestCoveredDate: text('latest_covered_date'),
    lastSuccessfulSyncAt: integer('last_successful_sync_at').notNull(),
    lastBatchId: text('last_batch_id').references(
      () => rawIngestionBatches.id,
      { onDelete: 'set null' },
    ),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uidx_brokerage_accts_household_provider_num').on(
      table.householdId,
      table.provider,
      table.accountNumber,
    ),
    index('idx_brokerage_accts_household').on(table.householdId),
  ],
)

export const normalizedCashBalances = sqliteTable(
  'normalized_cash_balances',
  {
    id: text('id').primaryKey(),
    householdId: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    accountNumber: text('account_number').notNull(),
    currency: text('currency').notNull(),
    endingCashMinor: integer('ending_cash_minor').notNull(),
    settledCashMinor: integer('settled_cash_minor'),
    accruedDividendsMinor: integer('accrued_dividends_minor'),
    asOfDate: text('as_of_date').notNull(),
    lastBatchId: text('last_batch_id').references(
      () => rawIngestionBatches.id,
      { onDelete: 'set null' },
    ),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uidx_cash_household_provider_acct_ccy').on(
      table.householdId,
      table.provider,
      table.accountNumber,
      table.currency,
    ),
    index('idx_cash_household').on(table.householdId),
  ],
)

export const normalizedPositions = sqliteTable(
  'normalized_positions',
  {
    id: text('id').primaryKey(),
    householdId: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    accountNumber: text('account_number').notNull(),
    symbol: text('symbol').notNull(),
    isin: text('isin'),
    assetCategory: text('asset_category'),
    description: text('description'),
    currency: text('currency').notNull(),
    quantity: real('quantity').notNull(),
    multiplier: real('multiplier'),
    markPrice: real('mark_price'),
    marketValueMinor: integer('market_value_minor').notNull(),
    costBasisMinor: integer('cost_basis_minor'),
    unrealizedPnlMinor: integer('unrealized_pnl_minor'),
    asOfDate: text('as_of_date').notNull(),
    restrictionStatus: text('restriction_status').notNull().default('sellable'),
    lastBatchId: text('last_batch_id').references(
      () => rawIngestionBatches.id,
      { onDelete: 'set null' },
    ),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uidx_pos_household_provider_acct_symbol').on(
      table.householdId,
      table.provider,
      table.accountNumber,
      table.symbol,
    ),
    index('idx_pos_household').on(table.householdId),
  ],
)

export const normalizedBrokerageActivities = sqliteTable(
  'normalized_brokerage_activities',
  {
    id: text('id').primaryKey(),
    householdId: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    accountNumber: text('account_number').notNull(),
    dedupKey: text('dedup_key').notNull(),
    externalId: text('external_id'),
    activityType: text('activity_type').notNull(),
    date: text('date').notNull(),
    settlementDate: text('settlement_date'),
    symbol: text('symbol'),
    quantity: real('quantity'),
    price: real('price'),
    amountMinor: integer('amount_minor').notNull(),
    currency: text('currency').notNull(),
    feeMinor: integer('fee_minor'),
    fxRateToBase: real('fx_rate_to_base'),
    description: text('description').notNull(),
    firstSeenBatchId: text('first_seen_batch_id').references(
      () => rawIngestionBatches.id,
      { onDelete: 'set null' },
    ),
    lastSeenBatchId: text('last_seen_batch_id').references(
      () => rawIngestionBatches.id,
      { onDelete: 'set null' },
    ),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uidx_brok_act_household_provider_acct_dedup').on(
      table.householdId,
      table.provider,
      table.accountNumber,
      table.dedupKey,
    ),
    index('idx_brok_act_household_date').on(table.householdId, table.date),
  ],
)

export const fxRateSnapshots = sqliteTable(
  'fx_rate_snapshots',
  {
    id: text('id').primaryKey(),
    /** Null for global rates (e.g. Bank of Israel representative rates). */
    householdId: text('household_id').references(() => households.id, {
      onDelete: 'cascade',
    }),
    provider: text('provider').notNull(), // 'ibkr' | 'schwab' | 'trustee' | 'boi'
    fromCurrency: text('from_currency').notNull(),
    toCurrency: text('to_currency').notNull(),
    rate: real('rate').notNull(),
    reportDate: text('report_date').notNull(),
    lastBatchId: text('last_batch_id').references(
      () => rawIngestionBatches.id,
      { onDelete: 'set null' },
    ),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('idx_fx_household_pair_date').on(
      table.householdId,
      table.fromCurrency,
      table.toCurrency,
      table.reportDate,
    ),
  ],
)

export const equityGrants = sqliteTable(
  'equity_grants',
  {
    id: text('id').primaryKey(),
    householdId: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(), // 'schwab' | 'trustee'
    grantId: text('grant_id').notNull(),
    employerSymbol: text('employer_symbol').notNull(),
    grantType: text('grant_type').notNull(),
    grantDate: text('grant_date'),
    totalShares: real('total_shares').notNull(),
    vestedShares: real('vested_shares').notNull(),
    unvestedShares: real('unvested_shares').notNull(),
    soldShares: real('sold_shares').notNull(),
    /** Optional 30-day avg FMV / grant price per share in minor units (Israeli Section 102 ordinary income basis). */
    grantPriceMinor: integer('grant_price_minor'),
    grantPriceCurrency: text('grant_price_currency'),
    section102LockupDate: text('section102_lockup_date'),
    trusteeName: text('trustee_name'),
    notes: text('notes'),
    lastBatchId: text('last_batch_id').references(
      () => rawIngestionBatches.id,
      { onDelete: 'set null' },
    ),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uidx_grants_household_grant_id').on(
      table.householdId,
      table.grantId,
    ),
    index('idx_grants_household').on(table.householdId),
  ],
)

export const equityVestingTranches = sqliteTable(
  'equity_vesting_tranches',
  {
    id: text('id').primaryKey(),
    householdId: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    grantRowId: text('grant_row_id')
      .notNull()
      .references(() => equityGrants.id, { onDelete: 'cascade' }),
    grantId: text('grant_id').notNull(),
    vestDate: text('vest_date').notNull(),
    shares: real('shares').notNull(),
    status: text('status').notNull(),
    fmvAtVestMinor: integer('fmv_at_vest_minor'),
    currency: text('currency'),
    taxWithheldShares: real('tax_withheld_shares'),
    taxWithheldAmountMinor: integer('tax_withheld_amount_minor'),
    netSharesDelivered: real('net_shares_delivered'),
    section102ReleaseDate: text('section102_release_date'),
    lastBatchId: text('last_batch_id').references(
      () => rawIngestionBatches.id,
      { onDelete: 'set null' },
    ),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uidx_tranches_household_grant_vest').on(
      table.householdId,
      table.grantId,
      table.vestDate,
    ),
    index('idx_tranches_household').on(table.householdId),
    index('idx_tranches_grant_row').on(table.grantRowId),
  ],
)

export const pensionAccounts = sqliteTable(
  'pension_accounts',
  {
    id: text('id').primaryKey(),
    householdId: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    accountKey: text('account_key').notNull(),
    providerCode: text('provider_code').notNull(),
    providerName: text('provider_name').notNull(),
    productType: text('product_type').notNull(), // 'pension' | 'hishtalmut' | 'gemel_lehashkaa' | 'provident' | 'managers_insurance' | 'other'
    wealthBucket: text('wealth_bucket').notNull(), // 'accessible' | 'locked_medium_term' | 'retirement'
    policyNumber: text('policy_number').notNull(),
    planName: text('plan_name').notNull(),
    status: text('status').notNull(), // 'active' | 'inactive'
    asOfDate: text('as_of_date').notNull(),
    joinDate: text('join_date'),
    liquidityDate: text('liquidity_date'),
    balanceMinor: integer('balance_minor').notNull(),
    currency: text('currency').notNull().default('ILS'),
    feeDepositPct: real('fee_deposit_pct'),
    feeAccumulationPct: real('fee_accumulation_pct'),
    ytdReturnPct: real('ytd_return_pct'),
    expectedMonthlyPensionMinor: integer('expected_monthly_pension_minor'),
    expectedRetirementBalanceMinor: integer('expected_retirement_balance_minor'),
    tracksJson: text('tracks_json').notNull().default('[]'),
    lastBatchId: text('last_batch_id'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('idx_pension_household_key').on(
      table.householdId,
      table.accountKey,
    ),
    index('idx_pension_household_bucket').on(
      table.householdId,
      table.wealthBucket,
    ),
  ],
)

// ---------------------------------------------------------------------------
// Monthly Cash Flow: Settings (with optional category targets) & Checking Earmarks
// ---------------------------------------------------------------------------

export const cashflowSettings = sqliteTable('cashflow_settings', {
  householdId: text('household_id')
    .primaryKey()
    .references(() => households.id, { onDelete: 'cascade' }),
  /** Minimum cash reserve to protect in checking (integer minor units). */
  emergencyFloorMinor: integer('emergency_floor_minor').notNull().default(0),
  /** Expected primary salary day of month (1..31). */
  expectedSalaryDay: integer('expected_salary_day').notNull().default(10),
  /** Optional explicit expected monthly income (minor units); null = 3m average. */
  expectedMonthlyIncomeMinor: integer('expected_monthly_income_minor'),
  /** Optional monthly target for total variable spending (minor units); null = 3m average. */
  variableBudgetMinor: integer('variable_budget_minor'),
  /** Optional monthly planned savings/investments transfer (minor units); null = 3m average. */
  plannedSavingsMinor: integer('planned_savings_minor'),
  /** Optional per-category monthly targets JSON map: Record<categoryLabel, targetMinor>. */
  categoryTargetsJson: text('category_targets_json').notNull().default('{}'),
  updatedAt: integer('updated_at').notNull(),
})

export const planningProfile = sqliteTable('planning_profile', {
  householdId: text('household_id')
    .primaryKey()
    .references(() => households.id, { onDelete: 'cascade' }),
  /** Marginal income tax rate (%) for Section 102 ordinary portion & early-sale RSUs. */
  marginalTaxRatePct: real('marginal_tax_rate_pct').notNull().default(47),
  /** Whether to include Israeli surtax (מס יסף: +3% ordinary / +5% capital gains per 2025 Amendment 277). */
  includeSurtax: integer('include_surtax', { mode: 'boolean' })
    .notNull()
    .default(false),
  /** Capital gains tax rate (%) for Section 102 gains & IBKR unrealized gains. */
  capitalGainsTaxRatePct: real('capital_gains_tax_rate_pct')
    .notNull()
    .default(25),
  /** Effective tax rate (%) applied to Gemel LeHashkaa balances (Masleka XML omits cost basis). */
  gemelEffectiveTaxRatePct: real('gemel_effective_tax_rate_pct')
    .notNull()
    .default(10),
  /** Optional baseline monthly rent (minor units) for absolute-rent rental comparisons. */
  currentMonthlyRentMinor: integer('current_monthly_rent_minor'),
  /** Optional annual gross salary in ILS minor units for progressive Israeli tax calculation. */
  annualGrossSalaryMinor: integer('annual_gross_salary_minor'),
  /** Israeli tax credit points (נקודות זיכוי; default 2.25 for resident employee). */
  taxCreditPoints: real('tax_credit_points'),
  /** Statutory Israeli tax year table to use (e.g. 2025 or 2026). */
  taxYear: integer('tax_year'),
  updatedAt: integer('updated_at').notNull(),
})

export const scenarios = sqliteTable(
  'scenarios',
  {
    id: text('id').primaryKey(),
    householdId: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** 'rental' | 'custom' */
    kind: text('kind').notNull().default('rental'),
    notes: text('notes'),
    /** Strict Zod v1 JSON payload describing only diffs from the household baseline. */
    paramsJson: text('params_json').notNull(),
    /** 'user' | 'assistant' */
    createdBy: text('created_by').notNull().default('user'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('idx_scenarios_household_updated').on(
      table.householdId,
      table.updatedAt,
    ),
  ],
)

export const cashflowEarmarks = sqliteTable(
  'cashflow_earmarks',
  {
    id: text('id').primaryKey(),
    householdId: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** Optional goal target in minor units (e.g. 30,000 ILS for a vacation). */
    targetAmountMinor: integer('target_amount_minor'),
    /** Optional target date ('YYYY-MM' or 'YYYY-MM-DD'). */
    targetDate: text('target_date'),
    /** Auto-accrued monthly contribution at the start of each month (minor units). */
    monthlyContributionMinor: integer('monthly_contribution_minor')
      .notNull()
      .default(0),
    /** Starting balance already set aside in checking prior to startMonth (minor units). */
    initialBalanceMinor: integer('initial_balance_minor').notNull().default(0),
    /** First month ('YYYY-MM') when monthlyContributionMinor starts accruing. */
    startMonth: text('start_month').notNull(),
    /** 'active' | 'paused' | 'completed' */
    status: text('status').notNull().default('active'),
    /** Optional per-month contribution overrides JSON map: Record<'YYYY-MM', amountMinor>. */
    monthOverridesJson: text('month_overrides_json').notNull().default('{}'),
    notes: text('notes'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('idx_cf_earmarks_household_status').on(
      table.householdId,
      table.status,
    ),
  ],
)

export const assistantThreads = sqliteTable(
  'assistant_threads',
  {
    id: text('id').primaryKey(),
    householdId: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    /** Provider identifier, e.g. 'codex'. */
    provider: text('provider').notNull().default('codex'),
    /** External provider thread/session id (e.g. Codex app-server threadId). */
    providerSessionId: text('provider_session_id'),
    model: text('model'),
    effort: text('effort'),
    pinned: integer('pinned').notNull().default(0),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('idx_assistant_threads_household_updated').on(
      table.householdId,
      table.updatedAt,
    ),
  ],
)

export const assistantMessages = sqliteTable(
  'assistant_messages',
  {
    id: text('id').primaryKey(),
    threadId: text('thread_id')
      .notNull()
      .references(() => assistantThreads.id, { onDelete: 'cascade' }),
    /** 'user' | 'assistant' */
    role: text('role').notNull(),
    /** 'streaming' | 'done' | 'error' | 'aborted' */
    status: text('status').notNull().default('done'),
    text: text('text').notNull().default(''),
    /** Versioned JSON envelope `{ version: 1, parts: [...] }` for tool/reasoning/message timeline. */
    partsJson: text('parts_json').notNull().default('{"version":1,"parts":[]}'),
    error: text('error'),
    durationMs: integer('duration_ms'),
    viewContextJson: text('view_context_json'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('idx_assistant_messages_thread_created').on(
      table.threadId,
      table.createdAt,
    ),
  ],
)

export const proposalExecutions = sqliteTable(
  'proposal_executions',
  {
    householdId: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    proposalId: text('proposal_id').notNull(),
    /** 'applied' | 'undone' */
    status: text('status').notNull(),
    appliedAt: integer('applied_at').notNull(),
    undoneAt: integer('undone_at'),
    undoSnapshotJson: text('undo_snapshot_json'),
  },
  (table) => [
    primaryKey({ columns: [table.householdId, table.proposalId] }),
  ],
)

export const visitSnapshots = sqliteTable(
  'visit_snapshots',
  {
    id: text('id').primaryKey(),
    householdId: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    capturedAt: integer('captured_at').notNull(),
    version: integer('version').notNull().default(1),
    snapshotJson: text('snapshot_json').notNull(),
  },
  (table) => [
    uniqueIndex('uidx_visit_snapshots_household').on(table.householdId),
  ],
)

export const recurringOverrides = sqliteTable(
  'recurring_overrides',
  {
    householdId: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    merchantKey: text('merchant_key').notNull(),
    /** Optional user override: 'subscription' | 'fixed_bill' */
    kindOverride: text('kind_override'),
    /** When true, excluded from recurring list & totals. */
    dismissed: integer('dismissed', { mode: 'boolean' })
      .notNull()
      .default(false),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.householdId, table.merchantKey] }),
  ],
)

export const manualAssets = sqliteTable(
  'manual_assets',
  {
    id: text('id').primaryKey(),
    householdId: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** 'real_estate' | 'vehicle' | 'other_asset' | 'mortgage' | 'loan' | 'other_liability' */
    kind: text('kind').notNull(),
    /** 'asset' | 'liability' */
    side: text('side').notNull(),
    /** Positive integer minor units (e.g. agorot / cents). */
    amountMinor: integer('amount_minor').notNull(),
    currency: text('currency').notNull().default('ILS'),
    notes: text('notes'),
    includeInNetWorth: integer('include_in_net_worth', { mode: 'boolean' })
      .notNull()
      .default(true),
    updatedAt: integer('updated_at').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [index('idx_manual_assets_household').on(table.householdId)],
)

export const taxEarners = sqliteTable(
  'tax_earners',
  {
    id: text('id').primaryKey(),
    householdId: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    label: text('label').notNull().default('מפרנס ראשי'),
    isPrimary: integer('is_primary', { mode: 'boolean' })
      .notNull()
      .default(false),
    annualGrossSalaryMinor: integer('annual_gross_salary_minor')
      .notNull()
      .default(0),
    taxCreditPoints: real('tax_credit_points').notNull().default(2.25),
    creditProfileJson: text('credit_profile_json'),
    pensionEmployeePct: real('pension_employee_pct').notNull().default(6),
    pensionEmployerPct: real('pension_employer_pct').notNull().default(6.5),
    hishtalmutEmployeePct: real('hishtalmut_employee_pct')
      .notNull()
      .default(2.5),
    hishtalmutEmployerPct: real('hishtalmut_employer_pct')
      .notNull()
      .default(7.5),
    ytdGrossMinor: integer('ytd_gross_minor'),
    lastPayslipMonth: text('last_payslip_month'),
    taxYear: integer('tax_year').notNull().default(2026),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [index('idx_tax_earners_household').on(table.householdId)],
)

export const insightDismissals = sqliteTable(
  'insight_dismissals',
  {
    householdId: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    insightKey: text('insight_key').notNull(),
    fingerprint: text('fingerprint').notNull(),
    dismissedAt: integer('dismissed_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.householdId, table.insightKey] }),
  ],
)
