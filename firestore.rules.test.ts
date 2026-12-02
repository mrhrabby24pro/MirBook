/**
 * Payload-First Security TDD Suite for firestore.rules
 * Covers the 12 adversarial payloads ("Dirty Dozen") defined in security_spec.md.
 * Run with Firebase Emulator Suite and @firebase/rules-unit-testing when testing locally.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  actorUid: string | null;
  emailVerified: boolean;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Profile Create',
    actorUid: null,
    emailVerified: false,
    operation: 'create',
    path: '/users/userA',
    payload: {
      uid: 'userA',
      email: 'a@example.com',
      displayName: 'User A',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Identity Spoofing on Profile Create',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'create',
    path: '/users/userB',
    payload: {
      uid: 'userB',
      email: 'a@example.com',
      displayName: 'Spoof',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Shadow Field Injection on Profile',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'create',
    path: '/users/userA',
    payload: {
      uid: 'userA',
      email: 'a@example.com',
      displayName: 'User A',
      isAdmin: true,
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Unverified Email Spoof',
    actorUid: 'userA',
    emailVerified: false,
    operation: 'create',
    path: '/users/userA',
    payload: {
      uid: 'userA',
      email: 'a@example.com',
      displayName: 'User A',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Client-Forged Timestamp',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'create',
    path: '/users/userA',
    payload: {
      uid: 'userA',
      email: 'a@example.com',
      displayName: 'User A',
      createdAt: '2020-01-01T00:00:00Z',
      updatedAt: '2020-01-01T00:00:00Z',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Cross-User Profile Enumeration',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'list',
    path: '/users',
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Orphaned Record Write (Missing Parent Profile)',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'create',
    path: '/users/userA/records/rec1',
    payload: {
      ownerId: 'userA',
      title: 'Orphan',
      notes: '',
      status: 'active',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Cross-User Record Read',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'get',
    path: '/users/userB/records/rec1',
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Path Variable Poisoning',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'create',
    path: `/users/userA/records/${'x'.repeat(200)}`,
    payload: {
      ownerId: 'userA',
      title: 'Bad ID',
      notes: '',
      status: 'active',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Payload Size Exhaustion',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'create',
    path: '/users/userA/records/rec1',
    payload: {
      ownerId: 'userA',
      title: 'Valid Title',
      notes: 'n'.repeat(5000),
      status: 'active',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Owner Mutation on Update',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'update',
    path: '/users/userA/records/rec1',
    payload: {
      ownerId: 'userB',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Terminal State Bypass (Updating Archived Record)',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'update',
    path: '/users/userA/records/rec1',
    payload: {
      title: 'Reopened',
      status: 'active',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
];
