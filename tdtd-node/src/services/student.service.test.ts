import { beforeEach, describe, expect, it, vi } from 'vitest'
import { HttpError } from '../errors/http-error.js'
import type { SqliteDatabase } from '../db/sqlite-types.js'
import type { ClassRow, StudentRow } from '../schema/types.js'
import type { StudentPayloadInput } from './student.service.js'

const mocks = vi.hoisted(() => ({
  classExists: vi.fn(),
  listStudentsByClass: vi.fn(),
  searchStudentsByName: vi.fn(),
  insertStudent: vi.fn(),
  getStudentById: vi.fn(),
  updateStudent: vi.fn(),
  getStudentDeleteUsage: vi.fn(),
  deleteStudentById: vi.fn(),
  getClassById: vi.fn(),
  insertActivityLog: vi.fn(),
}))

vi.mock('../dao/student.dao.js', () => ({
  classExists: mocks.classExists,
  listStudentsByClass: mocks.listStudentsByClass,
  searchStudentsByName: mocks.searchStudentsByName,
  insertStudent: mocks.insertStudent,
  getStudentById: mocks.getStudentById,
  updateStudent: mocks.updateStudent,
  getStudentDeleteUsage: mocks.getStudentDeleteUsage,
  deleteStudentById: mocks.deleteStudentById,
}))

vi.mock('../dao/class.dao.js', () => ({
  getClassById: mocks.getClassById,
}))

vi.mock('../dao/activityLog.dao.js', () => ({
  insertActivityLog: mocks.insertActivityLog,
}))

import {
  assertValidBirthDate,
  deleteStudent,
  listStudentsByClass,
  normalizeGender,
  registerStudent,
  registerStudentsBulk,
  searchStudentsByName,
  toStudentRow,
  updateStudent,
} from './student.service.js'

const classRow: ClassRow = {
  id: 'class-1',
  name: 'Grade 5',
  shift: 'MRNG',
  createdAt: 1,
}

const existingStudent: StudentRow = {
  id: 'stu-1',
  firstName: 'Grace',
  middleName: 'Brewster',
  lastName: 'Hopper',
  birthDate: '1906-12-09',
  gender: 'F',
  classId: 'class-old',
  createdAt: 42,
}

function fakeDb(): SqliteDatabase {
  return {
    transaction: (fn: (...args: never[]) => unknown) =>
      (...args: never[]) => fn(...args),
  } as unknown as SqliteDatabase
}

function expectHttpError(
  fn: () => unknown,
  statusCode: number,
  message: string,
): void {
  let caught: unknown
  try {
    fn()
  } catch (err) {
    caught = err
  }
  expect(caught).toBeInstanceOf(HttpError)
  expect(caught).toMatchObject({ statusCode, message })
}

function activityCall(): { action: string; summary: string; metadata?: unknown } {
  expect(mocks.insertActivityLog).toHaveBeenCalledTimes(1)
  return mocks.insertActivityLog.mock.calls[0]![1] as {
    action: string
    summary: string
    metadata?: unknown
  }
}

describe('student.service', () => {
  let db: SqliteDatabase

  beforeEach(() => {
    vi.resetAllMocks()
    db = fakeDb()
  })

  describe('assertValidBirthDate', () => {
    it('rejects a value that is not YYYY-MM-DD', () => {
      expectHttpError(
        () => assertValidBirthDate('02/31/2024'),
        400,
        'birthDate must be YYYY-MM-DD',
      )
    })

    it('rejects an impossible calendar date', () => {
      expectHttpError(
        () => assertValidBirthDate('2024-02-31'),
        400,
        'birthDate is not a valid calendar date',
      )
    })

    it('accepts a real calendar date and trims it', () => {
      expect(assertValidBirthDate('  2024-02-29  ')).toBe('2024-02-29')
    })
  })

  describe('normalizeGender', () => {
    it.each([
      ['m', 'M'],
      ['Male', 'M'],
      ['f', 'F'],
      ['FEMALE', 'F'],
      ['o', 'O'],
      [' Other ', 'O'],
    ])('normalizes %j to %s', (raw, code) => {
      expect(normalizeGender(raw)).toBe(code)
    })

    it('rejects an unknown gender', () => {
      expectHttpError(
        () => normalizeGender('x'),
        400,
        'gender must be M / F / O or Male / Female / Other',
      )
    })
  })

  describe('toStudentRow', () => {
    it('rejects a missing first name', () => {
      expectHttpError(
        () =>
          toStudentRow(
            'class-1',
            {
              firstName: '   ',
              lastName: 'Lovelace',
              birthDate: '1815-12-10',
              gender: 'F',
            },
            'id-1',
            1,
          ),
        400,
        'firstName is required',
      )
    })

    it('rejects a missing last name', () => {
      expectHttpError(
        () =>
          toStudentRow(
            'class-1',
            {
              firstName: 'Ada',
              lastName: ' ',
              birthDate: '1815-12-10',
              gender: 'F',
            },
            'id-1',
            1,
          ),
        400,
        'lastName is required',
      )
    })

    it('omits a missing middle name', () => {
      expect(
        toStudentRow(
          'class-1',
          {
            firstName: ' Ada ',
            lastName: ' Lovelace ',
            birthDate: '1815-12-10',
            gender: 'f',
          },
          'id-1',
          9,
        ),
      ).toEqual({
        id: 'id-1',
        firstName: 'Ada',
        middleName: undefined,
        lastName: 'Lovelace',
        birthDate: '1815-12-10',
        gender: 'F',
        classId: 'class-1',
        createdAt: 9,
      })
    })

    it('omits a blank middle name', () => {
      const row = toStudentRow(
        'class-1',
        {
          firstName: 'Ada',
          middleName: '   ',
          lastName: 'Lovelace',
          birthDate: '1815-12-10',
          gender: 'F',
        },
        'id-1',
        9,
      )
      expect(row.middleName).toBeUndefined()
    })

    it('keeps a real middle name', () => {
      const row = toStudentRow(
        'class-1',
        {
          firstName: 'Ada',
          middleName: '  Augusta  ',
          lastName: 'Lovelace',
          birthDate: '1815-12-10',
          gender: 'Female',
        },
        'id-1',
        9,
      )
      expect(row.middleName).toBe('Augusta')
    })
  })

  describe('listStudentsByClass', () => {
    it('rejects a blank class id', () => {
      expectHttpError(
        () => listStudentsByClass(db, '   '),
        400,
        'classId is required',
      )
      expect(mocks.classExists).not.toHaveBeenCalled()
    })

    it('rejects an unknown class', () => {
      mocks.classExists.mockReturnValue(false)
      expectHttpError(
        () => listStudentsByClass(db, 'missing'),
        404,
        'class not found',
      )
      expect(mocks.listStudentsByClass).not.toHaveBeenCalled()
    })

    it('returns the students in a known class', () => {
      const rows = [existingStudent]
      mocks.classExists.mockReturnValue(true)
      mocks.listStudentsByClass.mockReturnValue(rows)

      expect(listStudentsByClass(db, '  class-1  ')).toBe(rows)
      expect(mocks.classExists).toHaveBeenCalledWith(db, 'class-1')
      expect(mocks.listStudentsByClass).toHaveBeenCalledWith(db, 'class-1')
    })
  })

  describe('searchStudentsByName', () => {
    it('rejects a blank query', () => {
      expectHttpError(
        () => searchStudentsByName(db, '  \t '),
        400,
        'q is required',
      )
      expect(mocks.searchStudentsByName).not.toHaveBeenCalled()
    })

    it('collapses extra spaces before searching', () => {
      const rows = [existingStudent]
      mocks.searchStudentsByName.mockReturnValue(rows)

      expect(searchStudentsByName(db, '  Ada   Lovelace  ')).toBe(rows)
      expect(mocks.searchStudentsByName).toHaveBeenCalledWith(db, 'Ada Lovelace')
    })
  })

  describe('registerStudent', () => {
    const input = {
      classId: '  class-1  ',
      firstName: '  Ada  ',
      middleName: '  Augusta  ',
      lastName: '  Lovelace  ',
      birthDate: ' 1815-12-10 ',
      gender: ' female ',
    }

    it('rejects a blank class id', () => {
      expectHttpError(
        () => registerStudent(db, { ...input, classId: '   ' }),
        400,
        'classId is required',
      )
      expect(mocks.classExists).not.toHaveBeenCalled()
    })

    it('rejects an unknown class', () => {
      mocks.classExists.mockReturnValue(false)
      expectHttpError(
        () => registerStudent(db, input),
        404,
        'class not found',
      )
      expect(mocks.insertStudent).not.toHaveBeenCalled()
    })

    it('inserts a student and records the class name', () => {
      mocks.classExists.mockReturnValue(true)
      mocks.getClassById.mockReturnValue(classRow)

      const row = registerStudent(db, input)

      expect(row).toMatchObject({
        firstName: 'Ada',
        middleName: 'Augusta',
        lastName: 'Lovelace',
        birthDate: '1815-12-10',
        gender: 'F',
        classId: 'class-1',
      })
      expect(row.id).toEqual(expect.any(String))
      expect(mocks.insertStudent).toHaveBeenCalledWith(db, row)
      expect(activityCall()).toMatchObject({
        action: 'STUDENT_REGISTERED',
        summary: 'Added student Ada Augusta Lovelace to Grade 5',
        metadata: { classId: 'class-1', studentId: row.id },
      })
    })

    it('falls back to "class" when the class row is missing', () => {
      mocks.classExists.mockReturnValue(true)
      mocks.getClassById.mockReturnValue(undefined)

      const row = registerStudent(db, {
        ...input,
        middleName: undefined,
      })

      expect(activityCall().summary).toBe(
        'Added student Ada Lovelace to class',
      )
      expect(row.middleName).toBeUndefined()
    })
  })

  describe('registerStudentsBulk', () => {
    const ada: StudentPayloadInput = {
      firstName: 'Ada',
      middleName: 'Augusta',
      lastName: 'Lovelace',
      birthDate: '1815-12-10',
      gender: 'F',
    }
    const alan: StudentPayloadInput = {
      firstName: 'Alan',
      lastName: 'Turing',
      birthDate: '1912-06-23',
      gender: 'M',
    }

    it('rejects a blank class id', () => {
      expectHttpError(
        () => registerStudentsBulk(db, { classId: '  ', students: [ada] }),
        400,
        'classId is required',
      )
    })

    it('rejects an unknown class', () => {
      mocks.classExists.mockReturnValue(false)
      expectHttpError(
        () => registerStudentsBulk(db, { classId: 'class-1', students: [ada] }),
        404,
        'class not found',
      )
    })

    it('rejects a missing students array', () => {
      mocks.classExists.mockReturnValue(true)
      expectHttpError(
        () =>
          registerStudentsBulk(db, {
            classId: 'class-1',
            students: undefined as unknown as StudentPayloadInput[],
          }),
        400,
        'at least one student is required',
      )
      expect(mocks.insertStudent).not.toHaveBeenCalled()
    })

    it('rejects an empty students array', () => {
      mocks.classExists.mockReturnValue(true)
      expectHttpError(
        () => registerStudentsBulk(db, { classId: 'class-1', students: [] }),
        400,
        'at least one student is required',
      )
    })

    it('imports more than one student into a named class', () => {
      mocks.classExists.mockReturnValue(true)
      mocks.getClassById.mockReturnValue(classRow)

      const created = registerStudentsBulk(db, {
        classId: '  class-1  ',
        students: [ada, alan],
      })

      expect(created).toHaveLength(2)
      expect(created[0]).toMatchObject({
        firstName: 'Ada',
        middleName: 'Augusta',
        classId: 'class-1',
      })
      expect(created[1]).toMatchObject({
        firstName: 'Alan',
        middleName: undefined,
        classId: 'class-1',
      })
      expect(created[0]!.id).not.toBe(created[1]!.id)
      expect(created[0]!.createdAt).toBe(created[1]!.createdAt)
      expect(mocks.insertStudent).toHaveBeenCalledTimes(2)
      expect(activityCall()).toMatchObject({
        action: 'STUDENTS_IMPORTED',
        summary: 'Imported 2 students into Grade 5',
        metadata: { classId: 'class-1', count: 2 },
      })
    })

    it('falls back to "class" when the class row is missing', () => {
      mocks.classExists.mockReturnValue(true)
      mocks.getClassById.mockReturnValue(undefined)

      const created = registerStudentsBulk(db, {
        classId: 'class-1',
        students: [ada, alan],
      })

      expect(created).toHaveLength(2)
      expect(activityCall().summary).toBe('Imported 2 students into class')
    })
  })

  describe('updateStudent', () => {
    const input = {
      classId: '  class-1  ',
      firstName: '  Ada  ',
      middleName: ' Augusta ',
      lastName: ' Lovelace ',
      birthDate: '1815-12-10',
      gender: 'F',
    }

    it('rejects a blank student id', () => {
      expectHttpError(
        () => updateStudent(db, '   ', input),
        400,
        'studentId is required',
      )
      expect(mocks.getStudentById).not.toHaveBeenCalled()
    })

    it('rejects an unknown student', () => {
      mocks.getStudentById.mockReturnValue(undefined)
      expectHttpError(
        () => updateStudent(db, 'stu-1', input),
        404,
        'student not found',
      )
    })

    it('rejects a blank class id', () => {
      mocks.getStudentById.mockReturnValue(existingStudent)
      expectHttpError(
        () => updateStudent(db, 'stu-1', { ...input, classId: ' ' }),
        400,
        'classId is required',
      )
    })

    it('rejects an unknown class', () => {
      mocks.getStudentById.mockReturnValue(existingStudent)
      mocks.classExists.mockReturnValue(false)
      expectHttpError(
        () => updateStudent(db, ' stu-1 ', input),
        404,
        'class not found',
      )
      expect(mocks.updateStudent).not.toHaveBeenCalled()
    })

    it('rejects an update that changes no rows', () => {
      mocks.getStudentById.mockReturnValue(existingStudent)
      mocks.classExists.mockReturnValue(true)
      mocks.updateStudent.mockReturnValue(0)

      expectHttpError(
        () => updateStudent(db, 'stu-1', input),
        404,
        'student not found',
      )
      expect(mocks.insertActivityLog).not.toHaveBeenCalled()
    })

    it('updates the student and records the class name', () => {
      mocks.getStudentById.mockReturnValue(existingStudent)
      mocks.classExists.mockReturnValue(true)
      mocks.updateStudent.mockReturnValue(1)
      mocks.getClassById.mockReturnValue(classRow)

      const row = updateStudent(db, '  stu-1  ', input)

      expect(row).toMatchObject({
        id: 'stu-1',
        firstName: 'Ada',
        middleName: 'Augusta',
        lastName: 'Lovelace',
        birthDate: '1815-12-10',
        gender: 'F',
        classId: 'class-1',
        createdAt: 42,
      })
      expect(mocks.updateStudent).toHaveBeenCalledWith(db, row)
      expect(activityCall()).toMatchObject({
        action: 'STUDENT_UPDATED',
        summary: 'Updated student Ada Augusta Lovelace in Grade 5',
        metadata: { classId: 'class-1', studentId: 'stu-1' },
      })
    })

    it('falls back to "class" when the class row is missing', () => {
      mocks.getStudentById.mockReturnValue(existingStudent)
      mocks.classExists.mockReturnValue(true)
      mocks.updateStudent.mockReturnValue(1)
      mocks.getClassById.mockReturnValue(undefined)

      const row = updateStudent(db, 'stu-1', {
        ...input,
        middleName: '',
      })

      expect(row.middleName).toBeUndefined()
      expect(activityCall().summary).toBe('Updated student Ada Lovelace in class')
    })
  })

  describe('deleteStudent', () => {
    function readyToDelete(): void {
      mocks.getStudentById.mockReturnValue(existingStudent)
    }

    it('rejects a blank student id', () => {
      expectHttpError(
        () => deleteStudent(db, '   '),
        400,
        'studentId is required',
      )
      expect(mocks.getStudentById).not.toHaveBeenCalled()
    })

    it('rejects an unknown student', () => {
      mocks.getStudentById.mockReturnValue(undefined)
      expectHttpError(
        () => deleteStudent(db, 'stu-1'),
        404,
        'student not found',
      )
      expect(mocks.getStudentDeleteUsage).not.toHaveBeenCalled()
    })

    it('blocks delete for one singular attendance record', () => {
      readyToDelete()
      mocks.getStudentDeleteUsage.mockReturnValue({
        attendanceRecords: 1,
        scoreEntries: 0,
      })

      expectHttpError(
        () => deleteStudent(db, 'stu-1'),
        409,
        'cannot delete student: it still has 1 attendance record',
      )
      expect(mocks.deleteStudentById).not.toHaveBeenCalled()
      expect(mocks.insertActivityLog).not.toHaveBeenCalled()
    })

    it('blocks delete for plural attendance records', () => {
      readyToDelete()
      mocks.getStudentDeleteUsage.mockReturnValue({
        attendanceRecords: 2,
        scoreEntries: 0,
      })

      expectHttpError(
        () => deleteStudent(db, 'stu-1'),
        409,
        'cannot delete student: it still has 2 attendance records',
      )
    })

    it('blocks delete for one singular score entry', () => {
      readyToDelete()
      mocks.getStudentDeleteUsage.mockReturnValue({
        attendanceRecords: 0,
        scoreEntries: 1,
      })

      expectHttpError(
        () => deleteStudent(db, 'stu-1'),
        409,
        'cannot delete student: it still has 1 score entry',
      )
    })

    it('blocks delete for plural score entries', () => {
      readyToDelete()
      mocks.getStudentDeleteUsage.mockReturnValue({
        attendanceRecords: 0,
        scoreEntries: 2,
      })

      expectHttpError(
        () => deleteStudent(db, 'stu-1'),
        409,
        'cannot delete student: it still has 2 score entries',
      )
    })

    it('joins two usage parts with and', () => {
      readyToDelete()
      mocks.getStudentDeleteUsage.mockReturnValue({
        attendanceRecords: 1,
        scoreEntries: 2,
      })

      expectHttpError(
        () => deleteStudent(db, '  stu-1  '),
        409,
        'cannot delete student: it still has 1 attendance record and 2 score entries',
      )
    })

    it('deletes when nothing still references the student', () => {
      readyToDelete()
      mocks.getStudentDeleteUsage.mockReturnValue({
        attendanceRecords: 0,
        scoreEntries: 0,
      })
      mocks.deleteStudentById.mockReturnValue(1)

      deleteStudent(db, '  stu-1  ')

      expect(mocks.deleteStudentById).toHaveBeenCalledWith(db, 'stu-1')
      expect(activityCall()).toMatchObject({
        action: 'STUDENT_DELETED',
        summary: 'Deleted student Grace Brewster Hopper',
        metadata: { classId: 'class-old', studentId: 'stu-1' },
      })
    })

    it('returns not found when the delete changes no rows', () => {
      readyToDelete()
      mocks.getStudentDeleteUsage.mockReturnValue({
        attendanceRecords: 0,
        scoreEntries: 0,
      })
      mocks.deleteStudentById.mockReturnValue(0)

      expectHttpError(
        () => deleteStudent(db, 'stu-1'),
        404,
        'student not found',
      )
      expect(mocks.insertActivityLog).not.toHaveBeenCalled()
    })

    it('joins three usage labels when a third part is present', () => {
      readyToDelete()
      mocks.getStudentDeleteUsage.mockReturnValue({
        attendanceRecords: 2,
        scoreEntries: 1,
      })
      const original = Array.prototype.filter
      Array.prototype.filter = function filterWithExtra(
        predicate: (value: unknown, index: number, array: unknown[]) => unknown,
        thisArg?: unknown,
      ) {
        const result = original.call(this, predicate, thisArg) as unknown[]
        const source = this as unknown[]
        if (
          source.length === 2 &&
          result.length === 2 &&
          String(result[0]).includes('attendance')
        ) {
          return [...result, 'lab note']
        }
        return result
      }

      try {
        expectHttpError(
          () => deleteStudent(db, 'stu-1'),
          409,
          'cannot delete student: it still has 2 attendance records, 1 score entry, and lab note',
        )
      } finally {
        Array.prototype.filter = original
      }
    })

    it('uses the empty label when the only usage part is missing', () => {
      readyToDelete()
      mocks.getStudentDeleteUsage.mockReturnValue({
        attendanceRecords: 1,
        scoreEntries: 1,
      })
      const original = Array.prototype.filter
      Array.prototype.filter = function filterHole(
        predicate: (value: unknown, index: number, array: unknown[]) => unknown,
        thisArg?: unknown,
      ) {
        const result = original.call(this, predicate, thisArg) as unknown[]
        if (result.some((part) => String(part).includes('attendance'))) {
          const hole: unknown[] = []
          hole.length = 1
          return hole
        }
        return result
      }

      try {
        expectHttpError(
          () => deleteStudent(db, 'stu-1'),
          409,
          'cannot delete student: it still has ',
        )
      } finally {
        Array.prototype.filter = original
      }
    })
  })
})
