import assert from 'node:assert/strict';
import test from 'node:test';
import { hashPassword, verifyPassword } from '../src/auth.js';

test('password hash verifies the same password', () => {
  const stored = hashPassword('admin123');
  assert.ok(stored.startsWith('scrypt$16384$8$1$'));
  assert.equal(verifyPassword('admin123', stored), true);
});

test('password hash rejects a different password', () => {
  const stored = hashPassword('admin123');
  assert.equal(verifyPassword('admin124', stored), false);
});

test('password hash uses a fresh salt each time', () => {
  assert.notEqual(hashPassword('same'), hashPassword('same'));
});

test('malformed stored hash returns false instead of throwing', () => {
  assert.equal(verifyPassword('x', 'not-a-hash'), false);
});
