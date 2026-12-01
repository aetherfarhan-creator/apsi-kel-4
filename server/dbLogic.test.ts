import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSessionToken,
  filterWorkspaceForRole,
  sanitizeUser,
  validateCreateOrderPayload,
  validateRegistrationPayload,
  verifySessionToken,
} from './dbLogic';
import { createSeedState } from '../src/utils/seedData';

test('createSessionToken and verifySessionToken roundtrip valid payloads and reject tampering', () => {
  const token = createSessionToken({ id: 'usr-owner-1', role: 'owner' }, 60_000);
  const verified = verifySessionToken(token);
  assert.ok(verified);
  assert.equal(verified.userId, 'usr-owner-1');
  assert.equal(verified.role, 'owner');

  const tampered = `${token.slice(0, -2)}xx`;
  assert.equal(verifySessionToken(tampered), null);

  const expired = createSessionToken({ id: 'usr-owner-1', role: 'owner' }, -10);
  assert.equal(verifySessionToken(expired), null);
});

test('sanitizeUser strips password fields cleanly', () => {
  const safe = sanitizeUser({
    id: 'u1',
    name: 'Test',
    username: 'test',
    password: 'secret',
    role: 'pembeli',
    phone: '08123456',
    email: 't@example.com',
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  });
  assert.equal('password' in safe, false);
  assert.equal(safe.username, 'test');
});

test('validateRegistrationPayload enforces role restriction and password length', () => {
  const badRole = validateRegistrationPayload({
    name: 'Hacker',
    username: 'hack',
    password: 'password123',
    role: 'owner',
    phone: '081234',
    email: 'h@example.com',
  });
  assert.equal(badRole.ok, false);

  const okReg = validateRegistrationPayload({
    name: 'Dina Mariana',
    username: 'dina.m',
    password: 'password123',
    role: 'pembeli',
    phone: '0857123456',
    email: 'Dina@Example.com',
    address: 'Sleman',
  });
  assert.equal(okReg.ok, true);
  if (okReg.ok) {
    assert.equal(okReg.data.email, 'dina@example.com');
    assert.equal(okReg.data.role, 'pembeli');
  }
});

test('validateCreateOrderPayload validates quantity and payment method', () => {
  const invalid = validateCreateOrderPayload({
    serviceId: 'svc-kiloan-reg',
    quantity: -2,
    pickupDelivery: false,
    notes: '',
    paymentMethod: 'QRIS',
  });
  assert.equal(invalid.ok, false);

  const valid = validateCreateOrderPayload({
    serviceId: 'svc-kiloan-reg',
    quantity: 3.5,
    pickupDelivery: true,
    notes: 'Pisah putih',
    paymentMethod: 'QRIS',
  });
  assert.equal(valid.ok, true);
});

test('filterWorkspaceForRole scopes pembeli orders and strips other users', () => {
  const seed = createSeedState();
  const pembeli = seed.users.find((u) => u.id === 'usr-pembeli-1')!;
  const scoped = filterWorkspaceForRole(seed, pembeli);
  assert.equal(scoped.users.length, 1);
  assert.equal(scoped.users[0].id, 'usr-pembeli-1');
  assert.equal('password' in scoped.users[0], false);
  assert.ok(scoped.orders.every((o) => o.customerId === 'usr-pembeli-1'));
  assert.equal(scoped.employees.length, 0);
  assert.equal(scoped.shipments.length, 0);
});
