import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  listSubjects: listSubjectsDao,
  findSubjectByNameInsensitive,
  findSubjectByShortCodeInsensitive,
  insertSubject,
  getSubjectById,
  updateSubject: updateSubjectDao,
  deleteSubjectById,
  getSubjectDeleteUsage,
  classExists,
  insertActivityLog,
} = vi.hoisted(() => ({
  listSubjects: vi.fn(),
  findSubjectByNameInsensitive: vi.fn(),
  findSubjectByShortCodeInsensitive: vi.fn(),
  insertSubject: vi.fn(),
  getSubjectById: vi.fn(),
  updateSubject: vi.fn(),
  deleteSubjectById: vi.fn(),
  getSubjectDeleteUsage: vi.fn(),
  classExists: vi.fn(),
  insertActivityLog: vi.fn(),
}))

vi.mock('../dao/subject.dao.js', () => ({
  listSubjects: listSubjectsDao,
  findSubjectByNameInsensitive,
  findSubjectByShortCodeInsensitive,
  insertSubject,
  getSubjectById,
  updateSubject: updateSubjectDao,
  deleteSubjectById,
  getSubjectDeleteUsage,
}))

vi.mock('../dao/student.dao.js', () => ({
  classExists,
}))

vi.mock('../dao/activityLog.dao.js', () => ({
  insertActivityLog,
}))

import { ACTIVITY_ACTION } from '../constants/ActivityActions.js'
import type { SqliteDatabase } from '../db/sqlite-types.js'
import { HttpError } from '../errors/http-error.js'
import type { SubjectRow } from '../schema/types.js'
import {
  assertClassExists,
  createSubject,
  deleteSubject,
  listSubjects,
  normalizeSubjectShortCode,
  resolveSubjectIdForRegistration,
  updateSubject,
} from './subject.service.js'

const db = {
  transaction: (fn: (...args: unknown[]) => unknown) => (...args: unknown[]) => fn(...args),
} as unknown as SqliteDatabase

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function subject(partial: Partial<SubjectRow> & Pick<SubjectRow, 'id' | 'name'>): SubjectRow {
  return { createdAt: 1, ...partial }
}

function usage(schoolYearSubjects: number, classSubjects: number, scoreEvents: number) {
  return { schoolYearSubjects, classSubjects, scoreEvents }
}

function expectHttpError(run: () => void, statusCode: number, message: string): void {
  let caught: unknown
  try {
    run()
  } catch (err) {
    caught = err
  }
  expect(caught).toBeInstanceOf(HttpError)
  const error = caught as HttpError
  expect(error.statusCode).toBe(statusCode)
  expect(error.message).toBe(message)
}

describe('subject.service', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    updateSubjectDao.mockReturnValue(1)
    deleteSubjectById.mockReturnValue(1)
    getSubjectDeleteUsage.mockReturnValue(usage(0, 0, 0))
  })

  describe('normalizeSubjectShortCode', () => {
    it('returns undefined for non-strings', () => {
      expect(normalizeSubjectShortCode(undefined)).toBeUndefined()
      expect(normalizeSubjectShortCode(null)).toBeUndefined()
      expect(normalizeSubjectShortCode(12)).toBeUndefined()
      expect(normalizeSubjectShortCode({ code: 'MTH' })).toBeUndefined()
    })

    it('returns undefined for blank strings', () => {
      expect(normalizeSubjectShortCode('')).toBeUndefined()
      expect(normalizeSubjectShortCode('   ')).toBeUndefined()
      expect(normalizeSubjectShortCode('\t\n')).toBeUndefined()
    })

    it('trims a real code and keeps its case', () => {
      expect(normalizeSubjectShortCode('  MaTh  ')).toBe('MaTh')
    })
  })

  describe('listSubjects', () => {
    it('returns rows from the dao', () => {
      const rows = [subject({ id: 'sub-1', name: 'Math', shortCode: 'MTH' })]
      listSubjectsDao.mockReturnValue(rows)

      expect(listSubjects(db)).toBe(rows)
      expect(listSubjectsDao).toHaveBeenCalledWith(db)
    })
  })

  describe('createSubject', () => {
    it('rejects a blank name', () => {
      expectHttpError(() => createSubject(db, { name: '   ' }), 400, 'name is required')
      expect(findSubjectByNameInsensitive).not.toHaveBeenCalled()
      expect(insertSubject).not.toHaveBeenCalled()
    })

    it('rejects a duplicate name', () => {
      findSubjectByNameInsensitive.mockReturnValue(
        subject({ id: 'other', name: 'Math' }),
      )

      expectHttpError(
        () => createSubject(db, { name: '  math  ' }),
        409,
        'a subject named "Math" already exists',
      )
      expect(findSubjectByNameInsensitive).toHaveBeenCalledWith(db, 'math')
      expect(insertSubject).not.toHaveBeenCalled()
    })

    it('rejects a duplicate short code and falls back when the stored code is missing', () => {
      findSubjectByShortCodeInsensitive.mockReturnValue(
        subject({ id: 'other', name: 'Science' }),
      )

      expectHttpError(
        () => createSubject(db, { name: 'Math', shortCode: '  sci  ' }),
        409,
        'short code "sci" is already used by "Science"',
      )
      expect(findSubjectByShortCodeInsensitive).toHaveBeenCalledWith(db, 'sci')
      expect(insertSubject).not.toHaveBeenCalled()
    })

    it('inserts a subject without a short code', () => {
      const row = createSubject(db, { name: '  Math  ' })

      expect(row).toMatchObject({ name: 'Math', shortCode: undefined })
      expect(row.id).toMatch(UUID_RE)
      expect(row.createdAt).toEqual(expect.any(Number))
      expect(findSubjectByNameInsensitive).toHaveBeenCalledWith(db, 'Math')
      expect(findSubjectByShortCodeInsensitive).not.toHaveBeenCalled()
      expect(insertSubject).toHaveBeenCalledWith(db, row)
    })

    it('inserts a subject with a trimmed short code', () => {
      const row = createSubject(db, { name: ' Science ', shortCode: '  Sci  ' })

      expect(row).toMatchObject({ name: 'Science', shortCode: 'Sci' })
      expect(row.id).toMatch(UUID_RE)
      expect(findSubjectByNameInsensitive).toHaveBeenCalledWith(db, 'Science')
      expect(findSubjectByShortCodeInsensitive).toHaveBeenCalledWith(db, 'Sci')
      expect(insertSubject).toHaveBeenCalledWith(db, row)
    })
  })

  describe('resolveSubjectIdForRegistration', () => {
    it('rejects a blank name', () => {
      expectHttpError(
        () => resolveSubjectIdForRegistration(db, { name: '  \t ' }),
        400,
        'name is required',
      )
      expect(findSubjectByNameInsensitive).not.toHaveBeenCalled()
    })

    it('returns the existing id when the name matches', () => {
      findSubjectByNameInsensitive.mockReturnValue(
        subject({ id: 'sub-math', name: 'Math' }),
      )

      expect(resolveSubjectIdForRegistration(db, { name: '  math  ' })).toBe('sub-math')
      expect(findSubjectByNameInsensitive).toHaveBeenCalledWith(db, 'math')
      expect(findSubjectByShortCodeInsensitive).not.toHaveBeenCalled()
      expect(insertSubject).not.toHaveBeenCalled()
    })

    it('keeps the existing id when the short code already belongs to that subject', () => {
      findSubjectByNameInsensitive.mockReturnValue(
        subject({ id: 'sub-math', name: 'Math', shortCode: 'MTH' }),
      )
      findSubjectByShortCodeInsensitive.mockReturnValue(
        subject({ id: 'sub-math', name: 'Math', shortCode: 'MTH' }),
      )

      expect(
        resolveSubjectIdForRegistration(db, { name: 'Math', shortCode: '  MTH  ' }),
      ).toBe('sub-math')
      expect(findSubjectByShortCodeInsensitive).toHaveBeenCalledWith(db, 'MTH')
      expect(insertSubject).not.toHaveBeenCalled()
    })

    it('rejects a short code that belongs to a different subject than the name', () => {
      findSubjectByNameInsensitive.mockReturnValue(
        subject({ id: 'sub-math', name: 'Math' }),
      )
      findSubjectByShortCodeInsensitive.mockReturnValue(
        subject({ id: 'sub-sci', name: 'Science', shortCode: 'SCI' }),
      )

      expectHttpError(
        () => resolveSubjectIdForRegistration(db, { name: 'Math', shortCode: 'SCI' }),
        409,
        'short code "SCI" is already used by "Science"',
      )
      expect(insertSubject).not.toHaveBeenCalled()
    })

    it('rejects when the name is new but the short code belongs to another subject', () => {
      findSubjectByShortCodeInsensitive.mockReturnValue(
        subject({ id: 'sub-chem', name: 'Chemistry', shortCode: 'CHEM' }),
      )

      expectHttpError(
        () =>
          resolveSubjectIdForRegistration(db, {
            name: '  Organic Chemistry  ',
            shortCode: ' chem ',
          }),
        409,
        'short code "CHEM" is already used by "Chemistry"',
      )
      expect(findSubjectByNameInsensitive).toHaveBeenCalledWith(db, 'Organic Chemistry')
      expect(findSubjectByShortCodeInsensitive).toHaveBeenCalledWith(db, 'chem')
      expect(insertSubject).not.toHaveBeenCalled()
    })

    it('creates a subject when the short code is free', () => {
      const id = resolveSubjectIdForRegistration(db, {
        name: '  Art  ',
        shortCode: '  AR  ',
      })

      expect(insertSubject).toHaveBeenCalledTimes(1)
      const stored = insertSubject.mock.calls[0]?.[1] as SubjectRow
      expect(stored).toMatchObject({ id, name: 'Art', shortCode: 'AR' })
      expect(id).toMatch(UUID_RE)
      expect(findSubjectByNameInsensitive).toHaveBeenCalledWith(db, 'Art')
      expect(findSubjectByShortCodeInsensitive).toHaveBeenCalledWith(db, 'AR')
    })

    it('creates a subject when no short code is given', () => {
      const id = resolveSubjectIdForRegistration(db, { name: '  Music  ' })

      const stored = insertSubject.mock.calls[0]?.[1] as SubjectRow
      expect(stored).toMatchObject({ id, name: 'Music', shortCode: undefined })
      expect(findSubjectByNameInsensitive).toHaveBeenCalledWith(db, 'Music')
      expect(findSubjectByShortCodeInsensitive).not.toHaveBeenCalled()
    })
  })

  describe('assertClassExists', () => {
    it('rejects a missing class', () => {
      classExists.mockReturnValue(false)

      expectHttpError(() => assertClassExists(db, 'class-missing'), 404, 'class not found')
      expect(classExists).toHaveBeenCalledWith(db, 'class-missing')
    })

    it('allows an existing class', () => {
      classExists.mockReturnValue(true)

      expect(() => assertClassExists(db, 'class-1')).not.toThrow()
      expect(classExists).toHaveBeenCalledWith(db, 'class-1')
    })
  })

  describe('updateSubject', () => {
    const existing = subject({
      id: 'sub-1',
      name: 'Old Name',
      shortCode: 'OLD',
      createdAt: 10,
      updatedAt: 11,
    })

    it('rejects a blank id', () => {
      expectHttpError(
        () => updateSubject(db, '   ', { name: 'Math' }),
        400,
        'subjectId is required',
      )
      expect(getSubjectById).not.toHaveBeenCalled()
    })

    it('rejects a missing subject', () => {
      getSubjectById.mockReturnValue(undefined)

      expectHttpError(
        () => updateSubject(db, 'missing', { name: 'Math' }),
        404,
        'subject not found',
      )
      expect(updateSubjectDao).not.toHaveBeenCalled()
      expect(insertActivityLog).not.toHaveBeenCalled()
    })

    it('rejects a blank name', () => {
      getSubjectById.mockReturnValue(existing)

      expectHttpError(
        () => updateSubject(db, 'sub-1', { name: '   ' }),
        400,
        'name is required',
      )
      expect(findSubjectByNameInsensitive).not.toHaveBeenCalled()
    })

    it('rejects a name that belongs to another subject', () => {
      getSubjectById.mockReturnValue(existing)
      findSubjectByNameInsensitive.mockReturnValue(
        subject({ id: 'other', name: 'Algebra' }),
      )

      expectHttpError(
        () => updateSubject(db, ' sub-1 ', { name: '  algebra  ', shortCode: 'ALG' }),
        409,
        'a subject named "Algebra" already exists',
      )
      expect(findSubjectByNameInsensitive).toHaveBeenCalledWith(db, 'algebra')
      expect(updateSubjectDao).not.toHaveBeenCalled()
      expect(insertActivityLog).not.toHaveBeenCalled()
    })

    it('rejects a short code that belongs to another subject', () => {
      getSubjectById.mockReturnValue(existing)
      findSubjectByShortCodeInsensitive.mockReturnValue(
        subject({ id: 'other', name: 'Physics', shortCode: 'PHY' }),
      )

      expectHttpError(
        () => updateSubject(db, 'sub-1', { name: 'Mathematics', shortCode: ' phy ' }),
        409,
        'short code "PHY" is already used by "Physics"',
      )
      expect(findSubjectByShortCodeInsensitive).toHaveBeenCalledWith(db, 'phy')
      expect(updateSubjectDao).not.toHaveBeenCalled()
    })

    it('rejects when the update changes no rows', () => {
      getSubjectById.mockReturnValue(existing)
      updateSubjectDao.mockReturnValue(0)

      expectHttpError(
        () => updateSubject(db, 'sub-1', { name: 'Algebra' }),
        404,
        'subject not found',
      )
      expect(updateSubjectDao).toHaveBeenCalled()
      expect(insertActivityLog).not.toHaveBeenCalled()
    })

    it('saves the trimmed name and short code and records the update', () => {
      getSubjectById.mockReturnValue(existing)
      findSubjectByNameInsensitive.mockReturnValue(
        subject({ id: 'sub-1', name: 'Algebra', createdAt: 10 }),
      )
      findSubjectByShortCodeInsensitive.mockReturnValue(
        subject({ id: 'sub-1', name: 'Algebra', shortCode: 'ALG', createdAt: 10 }),
      )
      updateSubjectDao.mockReturnValue(1)

      const updated = updateSubject(db, '  sub-1  ', {
        name: '  Algebra  ',
        shortCode: '  ALG  ',
      })

      expect(getSubjectById).toHaveBeenCalledWith(db, 'sub-1')
      expect(findSubjectByNameInsensitive).toHaveBeenCalledWith(db, 'Algebra')
      expect(findSubjectByShortCodeInsensitive).toHaveBeenCalledWith(db, 'ALG')
      expect(updated).toMatchObject({
        id: 'sub-1',
        name: 'Algebra',
        shortCode: 'ALG',
        createdAt: 10,
      })
      expect(updated.updatedAt).toEqual(expect.any(Number))
      expect(updated.updatedAt).not.toBe(11)
      expect(updateSubjectDao).toHaveBeenCalledWith(db, updated)
      expect(insertActivityLog).toHaveBeenCalledWith(
        db,
        expect.objectContaining({
          action: ACTIVITY_ACTION.SUBJECT_UPDATED,
          summary: 'Updated subject Algebra',
        }),
      )
    })
  })

  describe('deleteSubject', () => {
    const existing = subject({ id: 'sub-1', name: 'Math', shortCode: 'MTH', createdAt: 10 })

    it('rejects a blank id', () => {
      expectHttpError(() => deleteSubject(db, '   '), 400, 'subjectId is required')
      expect(getSubjectById).not.toHaveBeenCalled()
    })

    it('rejects a missing subject', () => {
      getSubjectById.mockReturnValue(undefined)

      expectHttpError(() => deleteSubject(db, 'missing'), 404, 'subject not found')
      expect(getSubjectDeleteUsage).not.toHaveBeenCalled()
      expect(insertActivityLog).not.toHaveBeenCalled()
    })

    it('rejects when one school-year registration still uses the subject', () => {
      getSubjectById.mockReturnValue(existing)
      getSubjectDeleteUsage.mockReturnValue(usage(1, 0, 0))

      expectHttpError(
        () => deleteSubject(db, 'sub-1'),
        409,
        'cannot delete subject: it still has 1 school-year registration',
      )
      expect(deleteSubjectById).not.toHaveBeenCalled()
      expect(insertActivityLog).not.toHaveBeenCalled()
    })

    it('uses an empty label when the first usage part is missing', () => {
      getSubjectById.mockReturnValue(existing)
      getSubjectDeleteUsage.mockReturnValue(usage(1, 0, 0))
      // Real usage counts never produce a nullish label; swap that one list so parts[0] ?? '' runs.
      const originalFilter = Array.prototype.filter
      Array.prototype.filter = function (
        this: unknown[],
        predicate: (value: unknown, index: number, array: unknown[]) => unknown,
      ) {
        const result = originalFilter.call(this, predicate as never)
        if (
          this.length === 3 &&
          this[0] === '1 school-year registration' &&
          this[1] === null &&
          this[2] === null
        ) {
          return [undefined]
        }
        return result
      } as typeof Array.prototype.filter

      try {
        expectHttpError(
          () => deleteSubject(db, 'sub-1'),
          409,
          'cannot delete subject: it still has ',
        )
      } finally {
        Array.prototype.filter = originalFilter
      }
      expect(deleteSubjectById).not.toHaveBeenCalled()
    })

    it('rejects when school-year and class usage both remain', () => {
      getSubjectById.mockReturnValue(existing)
      getSubjectDeleteUsage.mockReturnValue(usage(1, 2, 0))

      expectHttpError(
        () => deleteSubject(db, 'sub-1'),
        409,
        'cannot delete subject: it still has 1 school-year registration and 2 class assignments',
      )
      expect(deleteSubjectById).not.toHaveBeenCalled()
    })

    it('rejects when school-year, class, and score usage all remain', () => {
      getSubjectById.mockReturnValue(existing)
      getSubjectDeleteUsage.mockReturnValue(usage(2, 1, 3))

      expectHttpError(
        () => deleteSubject(db, 'sub-1'),
        409,
        'cannot delete subject: it still has 2 school-year registrations, 1 class assignment, and 3 score events',
      )
      expect(deleteSubjectById).not.toHaveBeenCalled()
    })

    it('deletes a subject that has no usage and records the deletion', () => {
      getSubjectById.mockReturnValue(existing)
      getSubjectDeleteUsage.mockReturnValue(usage(0, 0, 0))
      deleteSubjectById.mockReturnValue(1)

      deleteSubject(db, '  sub-1  ')

      expect(getSubjectById).toHaveBeenCalledWith(db, 'sub-1')
      expect(getSubjectDeleteUsage).toHaveBeenCalledWith(db, 'sub-1')
      expect(deleteSubjectById).toHaveBeenCalledWith(db, 'sub-1')
      expect(insertActivityLog).toHaveBeenCalledWith(
        db,
        expect.objectContaining({
          action: ACTIVITY_ACTION.SUBJECT_DELETED,
          summary: 'Deleted subject Math',
        }),
      )
    })

    it('rejects when the subject is found and then no row is deleted', () => {
      getSubjectById.mockReturnValue(existing)
      getSubjectDeleteUsage.mockReturnValue(usage(0, 0, 0))
      deleteSubjectById.mockReturnValue(0)

      expectHttpError(() => deleteSubject(db, 'sub-1'), 404, 'subject not found')
      expect(deleteSubjectById).toHaveBeenCalledWith(db, 'sub-1')
      expect(insertActivityLog).not.toHaveBeenCalled()
    })
  })
})
