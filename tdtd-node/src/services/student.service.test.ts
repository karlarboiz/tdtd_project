import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SqliteDatabase } from '../db/sqlite-types.js'
import { HttpError } from '../errors/http-error.js'
import type { StudentRow } from '../schema/types.js'
import {
  assertValidBirthDate,
  listStudentsByClass,
  normalizeGender,
  registerStudent,
  registerStudentsBulk,
  searchStudentsByName,
  toStudentRow,
  updateStudentProfile,
  type StudentPayloadInput,
} from './student.service.js'

const mocks = vi.hoisted(() => ({
  insertStudent: vi.fn(),
  listStudentsByClass: vi.fn(),
  searchStudentsByName: vi.fn(),
  updateStudentProfile: vi.fn(),
  getClassById: vi.fn(),
  insertActivityLog: vi.fn(),
  assertClassOwned: vi.fn(),
  assertStudentOwned: vi.fn(),
}))

vi.mock('../dao/student.dao.js', () => ({
  insertStudent: mocks.insertStudent,
  listStudentsByClass: mocks.listStudentsByClass,
  searchStudentsByName: mocks.searchStudentsByName,
  updateStudentProfile: mocks.updateStudentProfile,
}))

vi.mock('../dao/class.dao.js', () => ({
  getClassById: mocks.getClassById,
}))

vi.mock('../dao/activityLog.dao.js', () => ({
  insertActivityLog: mocks.insertActivityLog,
}))

vi.mock('../lib/ownership.js', () => ({
  assertClassOwned: mocks.assertClassOwned,
  assertStudentOwned: mocks.assertStudentOwned,
}))

const db = {
  transaction: (fn: (students: StudentPayloadInput[]) => void) =>
    (students: StudentPayloadInput[]) => fn(students),
} as unknown as SqliteDatabase

const userId = 'teacher-1'

const required = {
  firstName: 'Ana',
  lastName: 'Cruz',
  birthDate: '2012-05-04',
  gender: 'F',
}

function student(overrides: Partial<StudentRow> = {}): StudentRow {
  return {
    id: 'stu-1',
    classId: 'class-1',
    firstName: 'Ana',
    lastName: 'Cruz',
    birthDate: '2012-05-04',
    gender: 'F',
    createdAt: 10,
    ...overrides,
  }
}

const optionalKeys = [
  'lrn',
  'houseNo',
  'street',
  'barangay',
  'cityMunicipality',
  'province',
  'fatherName',
  'motherName',
  'guardianName',
  'parentContact',
  'motherTongue',
  'religion',
  'dateEnrolled',
  'previousSchool',
  'lastGradeCompleted',
] as const

describe('student.service', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getClassById.mockReturnValue({ id: 'class-1', name: 'Grade 1' })
  })

  describe('assertValidBirthDate', () => {
    it('rejects a bad format and an impossible date', () => {
      expect(() => assertValidBirthDate('05-04-2012')).toThrow('birthDate must be YYYY-MM-DD')
      expect(() => assertValidBirthDate('2012-02-31')).toThrow(
        'birthDate is not a valid calendar date',
      )
    })

    it('accepts a real date', () => {
      expect(assertValidBirthDate(' 2012-05-04 ')).toBe('2012-05-04')
    })
  })

  describe('normalizeGender', () => {
    it('accepts codes and words', () => {
      expect(normalizeGender(' m ')).toBe('M')
      expect(normalizeGender('male')).toBe('M')
      expect(normalizeGender('f')).toBe('F')
      expect(normalizeGender('Female')).toBe('F')
      expect(normalizeGender('o')).toBe('O')
      expect(normalizeGender('other')).toBe('O')
    })

    it('rejects anything else', () => {
      expect(() => normalizeGender('x')).toThrow(/gender must be/)
    })
  })

  describe('toStudentRow', () => {
    it('rejects a missing first or last name', () => {
      expect(() =>
        toStudentRow('class-1', { ...required, firstName: ' ' }, 'id', 1),
      ).toThrow('firstName is required')
      expect(() =>
        toStudentRow('class-1', { ...required, lastName: ' ' }, 'id', 1),
      ).toThrow('lastName is required')
    })

    it('stores required fields and drops blank optional strings', () => {
      const blank = Object.fromEntries(optionalKeys.map((key) => [key, '   ']))
      const row = toStudentRow(
        'class-1',
        { ...required, middleName: '   ', ...blank, is4ps: false, isIp: true },
        'id-1',
        5,
      )
      expect(row.middleName).toBeUndefined()
      expect(row.lrn).toBeUndefined()
      expect(row.fatherName).toBeUndefined()
      expect(row.is4ps).toBe(false)
      expect(row.isIp).toBe(true)
    })

    it('keeps trimmed optional strings and a middle name', () => {
      const filled = Object.fromEntries(
        optionalKeys.map((key) => [key, ` ${key} `]),
      ) as Pick<StudentPayloadInput, (typeof optionalKeys)[number]>
      const row = toStudentRow(
        'class-1',
        {
          ...required,
          middleName: '  Marie  ',
          learnerStatus: 'enrolled',
          ...filled,
        },
        'id-2',
        6,
      )
      expect(row.middleName).toBe('Marie')
      expect(row.lrn).toBe('lrn')
      expect(row.learnerStatus).toBe('enrolled')
      expect(row.lastGradeCompleted).toBe('lastGradeCompleted')
    })

    it('leaves optional strings unset when they are omitted', () => {
      const row = toStudentRow('class-1', required, 'id-3', 7)
      expect(row.middleName).toBeUndefined()
      expect(row.street).toBeUndefined()
      expect(row.is4ps).toBeUndefined()
    })
  })

  describe('updateStudentProfile', () => {
    it('propagates a missing student', () => {
      mocks.assertStudentOwned.mockImplementation(() => {
        throw new HttpError(404, 'student not found')
      })
      expect(() => updateStudentProfile(db, userId, 'missing', {})).toThrow(
        'student not found',
      )
    })

    it('keeps existing fields when the patch is empty', () => {
      const existing = student({
        middleName: 'Marie',
        lrn: '123',
        learnerStatus: 'enrolled',
        houseNo: '1',
        street: 'Rizal',
        barangay: 'Poblacion',
        cityMunicipality: 'Cebu',
        province: 'Cebu',
        fatherName: 'Juan',
        motherName: 'Maria',
        guardianName: 'Jose',
        parentContact: '0917',
        motherTongue: 'Cebuano',
        religion: 'Catholic',
        is4ps: true,
        isIp: false,
        dateEnrolled: '2024-06-01',
        previousSchool: 'West',
        lastGradeCompleted: 'Kinder',
      })
      mocks.assertStudentOwned.mockReturnValue(existing)
      const row = updateStudentProfile(db, userId, ' stu-1 ', {})
      expect(row.firstName).toBe('Ana')
      expect(row.lrn).toBe('123')
      expect(row.is4ps).toBe(true)
      expect(mocks.updateStudentProfile).toHaveBeenCalledWith(db, row)
    })

    it('overrides every patched field', () => {
      mocks.assertStudentOwned.mockReturnValue(student())
      const patch = {
        firstName: 'Bea',
        middleName: 'L',
        lastName: 'Santos',
        birthDate: '2013-01-02',
        gender: 'M',
        lrn: '999',
        learnerStatus: 'transferred',
        houseNo: '9',
        street: 'Mabini',
        barangay: 'San Roque',
        cityMunicipality: 'Manila',
        province: 'NCR',
        fatherName: 'Pedro',
        motherName: 'Rosa',
        guardianName: 'Liza',
        parentContact: '0918',
        motherTongue: 'Tagalog',
        religion: 'Islam',
        is4ps: false,
        isIp: true,
        dateEnrolled: '2025-06-01',
        previousSchool: 'East',
        lastGradeCompleted: 'Grade 1',
      }
      const row = updateStudentProfile(db, userId, 'stu-1', patch)
      expect(row).toMatchObject({
        firstName: 'Bea',
        lastName: 'Santos',
        gender: 'M',
        lrn: '999',
        isIp: true,
        classId: 'class-1',
      })
    })
  })

  describe('listStudentsByClass', () => {
    it('rejects a blank class id', () => {
      expect(() => listStudentsByClass(db, userId, '   ')).toThrow('classId is required')
      expect(mocks.assertClassOwned).not.toHaveBeenCalled()
    })

    it('returns the class roster', () => {
      const rows = [student()]
      mocks.listStudentsByClass.mockReturnValue(rows)
      expect(listStudentsByClass(db, userId, ' class-1 ')).toBe(rows)
      expect(mocks.assertClassOwned).toHaveBeenCalledWith(db, 'class-1', userId)
      expect(mocks.listStudentsByClass).toHaveBeenCalledWith(db, 'class-1')
    })
  })

  describe('searchStudentsByName', () => {
    it('rejects a blank query', () => {
      expect(() => searchStudentsByName(db, userId, '  \t ')).toThrow('q is required')
    })

    it('collapses spaces and searches for this teacher', () => {
      const rows = [student()]
      mocks.searchStudentsByName.mockReturnValue(rows)
      expect(searchStudentsByName(db, userId, '  Ada   Lovelace  ')).toBe(rows)
      expect(mocks.searchStudentsByName).toHaveBeenCalledWith(db, userId, 'Ada Lovelace')
    })
  })

  describe('registerStudent', () => {
    it('rejects a blank class id', () => {
      expect(() =>
        registerStudent(db, userId, { ...required, classId: ' ' }),
      ).toThrow('classId is required')
    })

    it('records the class name', () => {
      const row = registerStudent(db, userId, { ...required, classId: ' class-1 ' })
      expect(row.classId).toBe('class-1')
      expect(mocks.insertStudent).toHaveBeenCalledWith(db, row)
      expect(mocks.insertActivityLog).toHaveBeenCalledWith(
        db,
        expect.objectContaining({
          userId,
          action: 'STUDENT_REGISTERED',
          summary: 'Added student Ana Cruz to Grade 1',
        }),
      )
    })

    it('falls back when the class name is missing', () => {
      mocks.getClassById.mockReturnValue(undefined)
      registerStudent(db, userId, { ...required, classId: 'class-1' })
      expect(mocks.insertActivityLog).toHaveBeenCalledWith(
        db,
        expect.objectContaining({ summary: 'Added student Ana Cruz to class' }),
      )
    })
  })

  describe('registerStudentsBulk', () => {
    it('rejects a blank class or an empty list', () => {
      expect(() =>
        registerStudentsBulk(db, userId, { classId: ' ', students: [required] }),
      ).toThrow('classId is required')
      expect(() =>
        registerStudentsBulk(db, userId, { classId: 'class-1', students: [] }),
      ).toThrow('at least one student is required')
      expect(() =>
        registerStudentsBulk(db, userId, {
          classId: 'class-1',
          students: undefined as unknown as StudentPayloadInput[],
        }),
      ).toThrow('at least one student is required')
    })

    it('imports every student and names the class', () => {
      const rows = registerStudentsBulk(db, userId, {
        classId: ' class-1 ',
        students: [required, { ...required, firstName: 'Ben', gender: 'male' }],
      })
      expect(rows).toHaveLength(2)
      expect(rows[1]?.gender).toBe('M')
      expect(mocks.insertActivityLog).toHaveBeenCalledWith(
        db,
        expect.objectContaining({
          action: 'STUDENTS_IMPORTED',
          summary: 'Imported 2 students into Grade 1',
          metadata: { classId: 'class-1', count: 2 },
        }),
      )
    })

    it('falls back when the class name is missing', () => {
      mocks.getClassById.mockReturnValue(undefined)
      registerStudentsBulk(db, userId, { classId: 'class-1', students: [required] })
      expect(mocks.insertActivityLog).toHaveBeenCalledWith(
        db,
        expect.objectContaining({ summary: 'Imported 1 students into class' }),
      )
    })
  })
})
