import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_MIGRATIONS_FOLDER,
  createLocalBackend,
  deleteTaxEarner,
  getPlanningProfile,
  listTaxEarners,
  upsertTaxEarner,
} from './index.ts'

const tempDirs: Array<string> = []

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

describe('taxEarners & migration 0015', () => {
  it('creates, updates, lists, and deletes earners while syncing primary earner to planning_profile', () => {
    const backend = createLocalBackend({ dbPath: ':memory:' })
    try {
      expect(backend.runQuery(listTaxEarners)).toEqual([])

      // Create first earner -> automatically primary and synced to planning_profile
      const first = backend.runMutation(upsertTaxEarner, {
        label: 'מפרנס ראשי',
        annualGrossSalaryIls: 480_000,
        taxCreditPoints: 3.25,
        creditProfile: {
          isIsraeliResident: true,
          isWoman: false,
          children: [],
          hasAcademicDegree: true,
          reserveDutyPoints: 0,
          manualAdjustmentPoints: 0,
        },
        pensionEmployeePct: 6,
        pensionEmployerPct: 6.5,
        hishtalmutEmployeePct: 2.5,
        hishtalmutEmployerPct: 7.5,
        ytdGrossIls: 120_000,
        lastPayslipMonth: '2026-03',
        taxYear: 2026,
      })

      expect(first.isPrimary).toBe(true)
      expect(first.annualGrossSalaryIls).toBe(480_000)
      expect(first.taxCreditPoints).toBe(3.25)
      expect(first.creditProfile?.hasAcademicDegree).toBe(true)
      expect(first.summary.monthlyGrossIls).toBe(40_000)
      expect(first.summary.aboveHishtalmutCap).toBe(true)
      expect(first.summary.hishtalmutCapMonthlyIls).toBe(15_712)
      expect(first.summary.hishtalmutCapUtilizationPct).toBe(100)
      expect(first.summary.estimatedNetTakeHomeMonthlyIls).toBeGreaterThan(20_000)
      expect(first.summary.totalCompensationAnnualIls).toBeGreaterThan(480_000)

      // Check planning_profile sync
      const profile1 = backend.runQuery(getPlanningProfile)
      expect(profile1.annualGrossSalaryIls).toBe(480_000)
      expect(profile1.taxCreditPoints).toBe(3.25)
      expect(profile1.taxYear).toBe(2026)

      // Add a second (non-primary) earner -> planning_profile stays synced to primary
      const second = backend.runMutation(upsertTaxEarner, {
        label: 'בן/בת זוג',
        isPrimary: false,
        annualGrossSalaryIls: 240_000,
        taxCreditPoints: 2.75,
        taxYear: 2026,
      })
      expect(second.isPrimary).toBe(false)

      const list = backend.runQuery(listTaxEarners)
      expect(list).toHaveLength(2)
      expect(list[0]?.id).toBe(first.id)
      expect(list[1]?.id).toBe(second.id)

      const profile2 = backend.runQuery(getPlanningProfile)
      expect(profile2.annualGrossSalaryIls).toBe(480_000)
      expect(profile2.taxCreditPoints).toBe(3.25)

      // Promote second earner to primary -> first demoted, planning_profile updated
      const promoted = backend.runMutation(upsertTaxEarner, {
        id: second.id,
        label: 'בן/בת זוג',
        isPrimary: true,
        annualGrossSalaryIls: 300_000,
        taxCreditPoints: 4.25,
        taxYear: 2026,
      })
      expect(promoted.isPrimary).toBe(true)

      const profile3 = backend.runQuery(getPlanningProfile)
      expect(profile3.annualGrossSalaryIls).toBe(300_000)
      expect(profile3.taxCreditPoints).toBe(4.25)

      // Delete primary earner -> remaining earner promoted and synced
      const delRes = backend.runMutation(deleteTaxEarner, { id: second.id })
      expect(delRes.deleted).toBe(true)

      const afterDelete = backend.runQuery(listTaxEarners)
      expect(afterDelete).toHaveLength(1)
      expect(afterDelete[0]?.id).toBe(first.id)
      expect(afterDelete[0]?.isPrimary).toBe(true)

      const profile4 = backend.runQuery(getPlanningProfile)
      expect(profile4.annualGrossSalaryIls).toBe(480_000)
      expect(profile4.taxCreditPoints).toBe(3.25)
    } finally {
      backend.close()
    }
  })

  it('migration 0015 backfills primary earner from existing planning_profile salary', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'famfin-m15-'))
    tempDirs.push(tmpDir)
    const dbPath = path.join(tmpDir, 'test.sqlite')

    // Apply migrations 0000..0014 only, seed planning_profile, then run full migrations including 0015
    const sqlite = new Database(dbPath)
    const journalPath = path.join(
      DEFAULT_MIGRATIONS_FOLDER,
      'meta',
      '_journal.json',
    )
    const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8')) as {
      entries: Array<{ idx: number; tag: string; when: number }>
    }

    // Create Drizzle migrations tracking table
    sqlite.exec(`
      CREATE TABLE IF NOT EXISTS "__drizzle_migrations" (
        id SERIAL PRIMARY KEY,
        hash text NOT NULL,
        created_at numeric
      );
    `)

    for (const entry of journal.entries.filter((e) => e.idx <= 14)) {
      const sql = fs.readFileSync(
        path.join(DEFAULT_MIGRATIONS_FOLDER, `${entry.tag}.sql`),
        'utf8',
      )
      for (const stmt of sql.split('--> statement-breakpoint')) {
        const trimmed = stmt.trim()
        if (trimmed) sqlite.exec(trimmed)
      }
      sqlite
        .prepare(
          'INSERT INTO "__drizzle_migrations" (hash, created_at) VALUES (?, ?)',
        )
        .run(entry.tag, entry.when)
    }

    const now = Date.now()
    sqlite
      .prepare(
        'INSERT INTO households (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)',
      )
      .run('hh-1', 'Test Household', now, now)
    sqlite
      .prepare(
        `INSERT INTO planning_profile (
          household_id, marginal_tax_rate_pct, include_surtax,
          capital_gains_tax_rate_pct, gemel_effective_tax_rate_pct,
          annual_gross_salary_minor, tax_credit_points, tax_year, updated_at
        ) VALUES (?, 35, 0, 25, 10, ?, ?, ?, ?)`,
      )
      .run('hh-1', 42_000_000, 3.75, 2026, now)
    sqlite.close()

    // Now boot createLocalBackend which runs migration 0015
    const backend = createLocalBackend({ dbPath })
    try {
      const earners = backend.runQuery(listTaxEarners)
      expect(earners).toHaveLength(1)
      expect(earners[0]?.isPrimary).toBe(true)
      expect(earners[0]?.label).toBe('מפרנס ראשי')
      expect(earners[0]?.annualGrossSalaryIls).toBe(420_000)
      expect(earners[0]?.taxCreditPoints).toBe(3.75)
      expect(earners[0]?.taxYear).toBe(2026)
    } finally {
      backend.close()
    }
  })
})
