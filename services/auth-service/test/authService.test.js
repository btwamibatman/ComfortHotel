const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

function loadAuthService({ user, passwordMatches }) {
  const comparedHashes = [];
  const originalLoad = Module._load;
  const servicePath = require.resolve('../services/authService');

  Module._load = function loadWithFakes(request, parent, isMain) {
    if (request === 'bcrypt') {
      return {
        compare: async (_password, hash) => {
          comparedHashes.push(hash);
          return passwordMatches;
        },
        hash: async () => 'unused-hash',
      };
    }
    if (request === '../repositories/userRepository') {
      return {
        findByUsername: async () => user,
        upsertUser: async () => user,
      };
    }
    if (request === '../config/env') {
      return { admin: {}, manager: {} };
    }
    return originalLoad(request, parent, isMain);
  };

  delete require.cache[servicePath];
  try {
    return {
      service: require(servicePath),
      comparedHashes,
    };
  } finally {
    Module._load = originalLoad;
  }
}

const manager = {
  _id: 7,
  username: 'manager',
  password: 'stored-password-hash',
  role: 'manager',
  email: 'manager@example.com',
  fullName: 'Hotel Manager',
};

test('unknown users still run a password comparison before returning 401', async () => {
  const { service, comparedHashes } = loadAuthService({
    user: null,
    passwordMatches: false,
  });

  const result = await service.login({
    username: 'missing',
    password: 'wrong password',
    roleRule: 'admin-only',
  });

  assert.equal(result.error.status, 401);
  assert.equal(result.error.body.error, 'Invalid credentials');
  assert.equal(comparedHashes.length, 1);
  assert.notEqual(comparedHashes[0], undefined);
});

test('wrong passwords do not reveal a valid user role', async () => {
  const { service, comparedHashes } = loadAuthService({
    user: manager,
    passwordMatches: false,
  });

  const result = await service.login({
    username: manager.username,
    password: 'wrong password',
    roleRule: 'admin-only',
  });

  assert.equal(result.error.status, 401);
  assert.equal(result.error.body.error, 'Invalid credentials');
  assert.deepEqual(comparedHashes, [manager.password]);
});

test('authenticated users still receive the role-specific response', async () => {
  const { service } = loadAuthService({
    user: manager,
    passwordMatches: true,
  });

  const result = await service.login({
    username: manager.username,
    password: 'correct password',
    roleRule: 'admin-only',
  });

  assert.equal(result.error.status, 403);
  assert.match(result.error.body.error, /Admin privileges required/);
});
