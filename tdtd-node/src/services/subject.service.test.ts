import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SqliteDatabase } from '../db/sqlite-types.js'
import { HttpError } from '../errors/http-error.js'
import type { SubjectRow } from '../schema/types.js'
import {
  assertClassExists,
  createSubject,
  listSubjects,
  normalizeSubjectShortCode,
  resolveSubjectIdForRegistration,
} from './subject.service.js'

const mocks = vi.hoisted(() => ({
  listSubjects: vi.fn(),
  findSubjectByNameInsensitive: vi.fn(),
  findSubjectByShortCodeInsensitive: vi.fn(),
  insertSubject: vi.fn(),
  assertClassOwned: vi.fn(),
}))

vi.mock('../dao/subject.dao.js', () => ({
  listSubjects: mocks.listSubjects,
  findSubjectByNameInsensitive: mocks.findSubjectByNameInsensitive,
  findSubjectByShortCodeInsensitive: mocks.findSubjectByShortCodeInsensitive,
  insertSubject: mocks.insertSubject,
}))

vi.mock('../lib/ownership.js', () => ({
  assertClassOwned: mocks.assertClassOwned,
}))

const db = {} as SqliteDatabase
const userId = 'teacher-1'

function subject(overrides: Partial<SubjectRow> = {}): SubjectRow {
  return {
    id: 'sub-1',
    userId,
    name: 'Mathematics',
    createdAt: 1,
    ...overrides,
  }
}

describe('subject.service', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('normalizeSubjectShortCode', () => {
    it('drops non-strings and blank values', () => {
      expect(normalizeSubjectShortCode(12)).toBeUndefined()
      expect(normalizeSubjectShortCode(null)).toBeUndefined()
      expect(normalizeSubjectShortCode('   ')).toBeUndefined()
    })

    it('trims a real code', () => {
      expect(normalizeSubjectShortCode('  math  ')).toBe('math')
    })
  })

  describe('listSubjects', () => {
    it('returns the dao rows for the teacher', () => {
      const rows = [subject()]
      mocks.listSubjects.mockReturnValue(rows)
      expect(listSubjects(db, userId)).toBe(rows)
      expect(mocks.listSubjects).toHaveBeenCalledWith(db, userId)
    })
  })

  describe('createSubject', () => {
    it('rejects a blank name', () => {
      expect(() => createSubject(db, userId, { name: '   ' })).toThrow(HttpError)
    })

    it('rejects a duplicate name', () => {
      mocks.findSubjectByNameInsensitive.mockReturnValue(subject({ name: 'Math' }))
      expect(() => createSubject(db, userId, { name: 'math' })).toThrow(
        /a subject named "Math" already exists/,
      )
    })

    it('rejects a duplicate short code', () => {
      mocks.findSubjectByNameInsensitive.mockReturnValue(undefined)
      mocks.findSubjectByShortCodeInsensitive.mockReturnValue(
        subject({ name: 'Physics', shortCode: 'PHY' }),
      )
      expect(() =>
        createSubject(db, userId, { name: 'Science', shortCode: ' phy ' }),
      ).toThrow(/short code "PHY" is already used by "Physics"/)
    })

    it('uses the requested short code when the existing row has none', () => {
      mocks.findSubjectByNameInsensitive.mockReturnValue(undefined)
      mocks.findSubjectByShortCodeInsensitive.mockReturnValue(
        subject({ name: 'Physics', shortCode: undefined }),
      )
      expect(() =>
        createSubject(db, userId, { name: 'Science', shortCode: 'PHY' }),
      ).toThrow(/short code "PHY" is already used by "Physics"/)
    })

    it('creates a subject without a short code', () => {
      mocks.findSubjectByNameInsensitive.mockReturnValue(undefined)
      const row = createSubject(db, userId, { name: '  Science  ', shortCode: '  ' })
      expect(row).toMatchObject({ userId, name: 'Science', shortCode: undefined })
      expect(mocks.findSubjectByShortCodeInsensitive).not.toHaveBeenCalled()
      expect(mocks.insertSubject).toHaveBeenCalledWith(db, row)
    })

    it('creates a subject with a short code', () => {
      mocks.findSubjectByNameInsensitive.mockReturnValue(undefined)
      mocks.findSubjectByShortCodeInsensitive.mockReturnValue(undefined)
      const row = createSubject(db, userId, { name: 'Math', shortCode: ' M ' })
      expect(row.shortCode).toBe('M')
      expect(mocks.findSubjectByShortCodeInsensitive).toHaveBeenCalledWith(db, userId, 'M')
    })

  })

  describe('resolveSubjectIdForRegistration', () => {
    it('rejects a blank name', () => {
      expect(() => resolveSubjectIdForRegistration(db, userId, { name: ' ' })).toThrow(
        'name is required',
      )
    })

    it('reuses a subject found by name when no short code is given', () => {
      mocks.findSubjectByNameInsensitive.mockReturnValue(subject({ id: 'existing' }))
      expect(
        resolveSubjectIdForRegistration(db, userId, { name: 'Mathematics' }),
      ).toBe('existing')
      expect(mocks.insertSubject).not.toHaveBeenCalled()
    })

    it('reuses a subject when the short code already belongs to it', () => {
      mocks.findSubjectByNameInsensitive.mockReturnValue(subject({ id: 'existing' }))
      mocks.findSubjectByShortCodeInsensitive.mockReturnValue(
        subject({ id: 'existing', shortCode: 'MATH' }),
      )
      expect(
        resolveSubjectIdForRegistration(db, userId, {
          name: 'Mathematics',
          shortCode: ' MATH ',
        }),
      ).toBe('existing')
    })

    it('rejects a short code owned by a different subject', () => {
      mocks.findSubjectByNameInsensitive.mockReturnValue(subject({ id: 'existing' }))
      mocks.findSubjectByShortCodeInsensitive.mockReturnValue(
        subject({ id: 'other', name: 'Physics', shortCode: 'PHY' }),
      )
      expect(() =>
        resolveSubjectIdForRegistration(db, userId, {
          name: 'Mathematics',
          shortCode: 'PHY',
        }),
      ).toThrow(/already used by "Physics"/)
    })

    it('rejects a new subject whose short code is taken', () => {
      mocks.findSubjectByNameInsensitive.mockReturnValue(undefined)
      mocks.findSubjectByShortCodeInsensitive.mockReturnValue(
        subject({ id: 'other', name: 'Physics', shortCode: 'PHY' }),
      )
      expect(() =>
        resolveSubjectIdForRegistration(db, userId, { name: 'Science', shortCode: 'PHY' }),
      ).toThrow(/already used/)
      expect(mocks.insertSubject).not.toHaveBeenCalled()
    })

    it('creates a subject when the name is new', () => {
      mocks.findSubjectByNameInsensitive.mockReturnValue(undefined)
      mocks.findSubjectByShortCodeInsensitive.mockReturnValue(undefined)
      const id = resolveSubjectIdForRegistration(db, userId, {
        name: 'Science',
        shortCode: 'SCI',
      })
      expect(id).toEqual(expect.any(String))
      expect(mocks.insertSubject).toHaveBeenCalled()
    })
  })

  describe('assertClassExists', () => {
    it('delegates to class ownership', () => {
      assertClassExists(db, 'class-1', userId)
      expect(mocks.assertClassOwned).toHaveBeenCalledWith(db, 'class-1', userId)
    })

    it('propagates an ownership error', () => {
      mocks.assertClassOwned.mockImplementation(() => {
        throw new HttpError(404, 'class not found')
      })
      expect(() => assertClassExists(db, 'missing', userId)).toThrow('class not found')
    })
  })
})
