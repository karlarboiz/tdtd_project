import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SqliteDatabase } from '../db/sqlite-types.js'
import { SCORE_EVENT_KIND } from '../constants/TDTDConstants.js'
import type { ScoreEventKind } from '../schema/types.js'

const { insertActivityLog, listRecentActivityLogs } = vi.hoisted(() => ({
  insertActivityLog: vi.fn(),
  listRecentActivityLogs: vi.fn(),
}))

vi.mock('../dao/activityLog.dao.js', () => ({
  insertActivityLog,
  listRecentActivityLogs,
}))

import {
  ACTIVITY_ACTION,
  formatStudentDisplayName,
  listRecents,
  recordActivity,
  scoreKindLabel,
} from './activityLog.service.js'

const db = {
  transaction: (fn: (...args: unknown[]) => unknown) =>
    (...args: unknown[]) => fn(...args),
} as unknown as SqliteDatabase

const userId = 'teacher-1'

describe('recordActivity', () => {
  beforeEach(() => {
    insertActivityLog.mockReset()
  })

  it('inserts an activity row', () => {
    const before = Date.now()
    recordActivity(db, userId, {
      action: ACTIVITY_ACTION.STUDENT_REGISTERED,
      summary: 'Added student Ana Cruz',
      metadata: { studentId: 'student-1', count: 1 },
    })
    const after = Date.now()

    expect(insertActivityLog).toHaveBeenCalledTimes(1)
    const [passedDb, row] = insertActivityLog.mock.calls[0] as [
      SqliteDatabase,
      {
        id: string
        userId: string
        action: string
        summary: string
        metadata?: { studentId?: string; count?: number }
        createdAt: number
      },
    ]
    expect(passedDb).toBe(db)
    expect(row.userId).toBe(userId)
    expect(row.action).toBe(ACTIVITY_ACTION.STUDENT_REGISTERED)
    expect(row.summary).toBe('Added student Ana Cruz')
    expect(row.metadata).toEqual({ studentId: 'student-1', count: 1 })
    expect(row.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    )
    expect(row.createdAt).toBeGreaterThanOrEqual(before)
    expect(row.createdAt).toBeLessThanOrEqual(after)
  })

  it('logs and swallows dao failures', () => {
    const failure = new Error('insert failed')
    insertActivityLog.mockImplementation(() => {
      throw failure
    })
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      expect(() =>
        recordActivity(db, userId, {
          action: ACTIVITY_ACTION.SCORES_SAVED,
          summary: 'Saved scores',
        }),
      ).not.toThrow()
      expect(errorSpy).toHaveBeenCalledTimes(1)
      expect(errorSpy).toHaveBeenCalledWith(
        '[tdtd] activity log failed:',
        ACTIVITY_ACTION.SCORES_SAVED,
        failure,
      )
    } finally {
      errorSpy.mockRestore()
    }
  })
})

describe('listRecents', () => {
  const rows = [
    {
      id: 'log-1',
      action: ACTIVITY_ACTION.CLASS_CREATED,
      summary: 'Created class',
      createdAt: 1,
    },
  ]

  beforeEach(() => {
    listRecentActivityLogs.mockReset()
    listRecentActivityLogs.mockReturnValue(rows)
  })

  it.each([
    { label: 'undefined limit', raw: undefined, limit: 100 },
    { label: 'blank string', raw: '', limit: 100 },
    { label: 'whitespace-only string', raw: '   ', limit: 100 },
    { label: 'non-numeric string', raw: 'abc', limit: 100 },
    { label: 'zero string', raw: '0', limit: 100 },
    { label: 'negative string', raw: '-4', limit: 100 },
    { label: 'fractional string that floors', raw: '10.9', limit: 10 },
    { label: 'number zero', raw: 0, limit: 100 },
    { label: 'negative number', raw: -3, limit: 100 },
    { label: 'positive float', raw: 10.9, limit: 10 },
    { label: 'number above 500', raw: 750, limit: 500 },
    { label: 'string above 500', raw: '750', limit: 500 },
    { label: 'normal positive number', raw: 25, limit: 25 },
    { label: 'normal positive string', raw: '25', limit: 25 },
  ])('$label uses limit $limit', ({ raw, limit }) => {
    expect(listRecents(db, userId, raw)).toBe(rows)
    expect(listRecentActivityLogs).toHaveBeenCalledTimes(1)
    expect(listRecentActivityLogs).toHaveBeenCalledWith(db, userId, limit)
  })
})

describe('formatStudentDisplayName', () => {
  it('joins first and last name when there is no middle name', () => {
    expect(
      formatStudentDisplayName({ firstName: 'Ana', lastName: 'Cruz' }),
    ).toBe('Ana Cruz')
  })

  it('skips a whitespace-only middle name', () => {
    expect(
      formatStudentDisplayName({
        firstName: 'Ana',
        middleName: '   ',
        lastName: 'Cruz',
      }),
    ).toBe('Ana Cruz')
  })

  it('includes a trimmed middle name', () => {
    expect(
      formatStudentDisplayName({
        firstName: 'Ana',
        middleName: '  Marie  ',
        lastName: 'Cruz',
      }),
    ).toBe('Ana Marie Cruz')
  })
})

describe('scoreKindLabel', () => {
  it('labels every score event kind', () => {
    expect(scoreKindLabel(SCORE_EVENT_KIND.QUIZ)).toBe('Quiz')
    expect(scoreKindLabel(SCORE_EVENT_KIND.EXAM)).toBe('Exam')
    expect(scoreKindLabel(SCORE_EVENT_KIND.PARTICIPATION)).toBe('Participation')
  })

  it('falls back to an unknown kind', () => {
    expect(scoreKindLabel('FIELD_TRIP' as ScoreEventKind)).toBe('FIELD_TRIP')
  })
})
