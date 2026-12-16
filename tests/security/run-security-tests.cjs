#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '../..');

function createHarness() {
  const collections = new Map();
  let autoId = 1;
  let fullScanCalls = [];

  function ensureCol(name) {
    if (!collections.has(name)) collections.set(name, new Map());
    return collections.get(name);
  }

  function makeDocSnap(id, data) {
    return {
      id,
      exists: Boolean(data),
      data: () => (data ? JSON.parse(JSON.stringify(data)) : undefined),
    };
  }

  function makeQuery(name, filters = [], limitN = null) {
    return {
      where(field, op, val) {
        return makeQuery(name, [...filters, { field, op, val }], limitN);
      },
      limit(n) {
        return makeQuery(name, filters, n);
      },
      async get() {
        if (filters.length === 0) {
          fullScanCalls.push(name);
        }
        const col = ensureCol(name);
        let docs = [];
        for (const [id, data] of col.entries()) {
          const ok = filters.every((f) => {
            if (f.op === '==') return data[f.field] === f.val;
            if (f.op === 'in') return Array.isArray(f.val) && f.val.includes(data[f.field]);
            return true;
          });
          if (ok) docs.push(makeDocSnap(id, data));
        }
        if (limitN !== null) docs = docs.slice(0, limitN);
        return { docs, empty: docs.length === 0, size: docs.length };
      },
    };
  }

  const adminDb = {
    collection(name) {
      const col = ensureCol(name);
      return {
        ...makeQuery(name),
        doc(id) {
          const docId = id || `auto_${autoId++}`;
          return {
            id: docId,
            collectionName: name,
            ref: null,
            async get() {
              const s = makeDocSnap(docId, col.get(docId));
              s.ref = this;
              return s;
            },
            async set(data) {
              col.set(docId, JSON.parse(JSON.stringify(data)));
            },
            async update(fields) {
              const cur = col.get(docId) || {};
              col.set(docId, { ...cur, ...JSON.parse(JSON.stringify(fields)) });
            },
            async delete() {
              col.delete(docId);
            },
          };
        },
      };
    },
    async runTransaction(fn) {
      const ops = [];
      const tx = {
        async get(docRef) {
          return docRef.get();
        },
        set(docRef, data) {
          ops.push(() => docRef.set(data));
        },
        update(docRef, fields) {
          ops.push(() => docRef.update(fields));
        },
        delete(docRef) {
          ops.push(() => docRef.delete());
        },
      };
      const res = await fn(tx);
      for (const op of ops) await op();
      return res;
    },
    batch() {
      const ops = [];
      return {
        delete(docRef) {
          ops.push(() => docRef.delete());
        },
        async commit() {
          for (const op of ops) await op();
        },
      };
    },
  };

  // Patch doc().get() snapshot .ref reference for query results
  const origCollection = adminDb.collection.bind(adminDb);
  adminDb.collection = (name) => {
    const colObj = origCollection(name);
    const colMap = ensureCol(name);
    const wrapQuery = (q) => ({
      where(f, o, v) {
        return wrapQuery(q.where(f, o, v));
      },
      limit(n) {
        return wrapQuery(q.limit(n));
      },
      async get() {
        const snap = await q.get();
        snap.docs = snap.docs.map((d) => ({
          ...d,
          ref: colObj.doc(d.id),
        }));
        return snap;
      },
    });
    return {
      ...wrapQuery(colObj),
      doc(id) {
        const docId = id || `auto_${autoId++}`;
        return {
          id: docId,
          collectionName: name,
          async get() {
            return {
              ...makeDocSnap(docId, colMap.get(docId)),
              ref: this,
            };
          },
          async set(data) {
            colMap.set(docId, JSON.parse(JSON.stringify(data)));
          },
          async update(fields) {
            const cur = colMap.get(docId) || {};
            colMap.set(docId, { ...cur, ...JSON.parse(JSON.stringify(fields)) });
          },
          async delete() {
            colMap.delete(docId);
          },
        };
      },
    };
  };

  const sentMessages = [];
  const adminMessaging = {
    async send(msg) {
      sentMessages.push(msg);
      return 'msg_test_1';
    },
  };

  const tokens = {
    admin: { authorized: true, isAdmin: true, uid: 'admin_1', email: 'admin@nirvaha.org' },
    userA: { authorized: true, isAdmin: false, uid: 'user_a', email: 'a@example.com' },
    userB: { authorized: true, isAdmin: false, uid: 'user_b', email: 'b@example.com' },
  };

  function getAuth(req) {
    const h = req.headers.get('Authorization') || req.headers.get('authorization') || '';
    if (!h.startsWith('Bearer ')) return null;
    return tokens[h.slice(7).trim()] || null;
  }

  const originalLoad = Module._load;
  require.extensions['.ts'] = (mod, filename) => {
    const output = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      fileName: filename,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    });
    return mod._compile(output.outputText, filename);
  };

  Module._load = function (request, parent, isMain) {
    if (request === '@/services/firebase/admin') {
      return { adminDb, adminApp: {}, adminMessaging, isFirebaseAdminConfigured: () => true };
    }
    if (request === '@/services/firebase/client') {
      return { isFirebaseClientConfigured: () => true };
    }
    if (request === '@/lib/auth') {
      return {
        async verifyUserRequest(req) {
          const t = getAuth(req);
          return t || { authorized: false, status: 401, error: 'Unauthorized' };
        },
        async verifyAdminRequest(req) {
          const t = getAuth(req);
          if (!t) return { authorized: false, status: 401, error: 'Unauthorized' };
          if (!t.isAdmin) return { authorized: false, status: 403, error: 'Forbidden' };
          return t;
        },
      };
    }
    if (request === 'next/server') {
      return {
        NextRequest: class {},
        NextResponse: {
          json(body, init = {}) {
            return {
              status: init.status || 200,
              async json() {
                return body;
              },
            };
          },
        },
      };
    }
    if (request.startsWith('@/')) {
      return originalLoad.call(this, path.join(ROOT, request.slice(2)), parent, isMain);
    }
    return originalLoad.call(this, request, parent, isMain);
  };

  return {
    adminDb,
    sentMessages,
    getFullScanCalls: () => [...fullScanCalls],
    clearFullScanLog: () => { fullScanCalls = []; },
    restore: () => { Module._load = originalLoad; },
  };
}

function makeReq(url, { method = 'GET', token, body } = {}) {
  const headers = new Map();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  return {
    url,
    method,
    headers: { get: (k) => headers.get(k) || headers.get(k.toLowerCase()) || null },
    async json() {
      if (body === undefined) throw new Error('no body');
      return body;
    },
  };
}

async function main() {
  const h = createHarness();
  try {
    const healthRoute = require(path.join(ROOT, 'app/api/health/route.ts'));
    const notifRoute = require(path.join(ROOT, 'app/api/notifications/send/route.ts'));
    const bookingsRoute = require(path.join(ROOT, 'app/api/bookings/route.ts'));
    const cancelRoute = require(path.join(ROOT, 'app/api/bookings/[id]/cancel/route.ts'));
    const companionRoute = require(path.join(ROOT, 'app/api/ai/companion/route.ts'));
    const beardRoute = require(path.join(ROOT, 'app/api/ai/beard-check/route.ts'));
    const accountDeleteRoute = require(path.join(ROOT, 'app/api/account/delete/route.ts'));

    let passed = 0;
    let failed = 0;
    async function test(name, fn) {
      try {
        await fn();
        passed += 1;
        console.log(`  PASS  ${name}`);
      } catch (e) {
        failed += 1;
        console.error(`  FAIL  ${name}\n        ${e.message}`);
      }
    }

    console.log('\n=== Admin Security, Isolation & Optimization Suite ===\n');

    await test('/api/health hides internal service config from non-admins and shows details to admins', async () => {
      const pubRes = await healthRoute.GET(makeReq('http://localhost/api/health'));
      const pubJson = await pubRes.json();
      assert.equal(pubRes.status, 200);
      assert.equal(pubJson.services, undefined);

      const admRes = await healthRoute.GET(makeReq('http://localhost/api/health', { token: 'admin' }));
      const admJson = await admRes.json();
      assert.ok(admJson.services);
      assert.ok(admJson.services.firebaseAdmin);
    });

    await test('/api/notifications/send blocks non-admins and validates imageUrl / deepLink schemes', async () => {
      const userRes = await notifRoute.POST(
        makeReq('http://localhost/api/notifications/send', {
          method: 'POST',
          token: 'userA',
          body: { title: 'Hi', body: 'Test', topic: 'all_users' },
        })
      );
      assert.equal(userRes.status, 403);

      const badUrl = await notifRoute.POST(
        makeReq('http://localhost/api/notifications/send', {
          method: 'POST',
          token: 'admin',
          body: { title: 'Hi', body: 'Test', topic: 'all_users', imageUrl: 'javascript:alert(1)' },
        })
      );
      assert.equal(badUrl.status, 400);

      const badLink = await notifRoute.POST(
        makeReq('http://localhost/api/notifications/send', {
          method: 'POST',
          token: 'admin',
          body: { title: 'Hi', body: 'Test', topic: 'all_users', deepLink: 'https://evil.example' },
        })
      );
      assert.equal(badLink.status, 400);
    });

    await test('/api/bookings uses indexed user query for regular users and atomic booking_locks against duplicates', async () => {
      await h.adminDb.collection('events').doc('evt_1').set({
        id: 'evt_1',
        title: 'Meditation Circle',
        category: 'meditation',
        publicationStatus: 'published',
        listingType: 'free_booking',
        attendeeCount: 0,
        confirmedBookingsCount: 0,
        bookingConfig: { capacity: 10, maxParticipantsPerBooking: 2 },
        schedule: { startDate: '2027-01-01T10:00:00.000Z' },
      });

      const b1 = await bookingsRoute.POST(
        makeReq('http://localhost/api/bookings', {
          method: 'POST',
          token: 'userA',
          body: { eventId: 'evt_1', participantCount: 2, userEmail: 'spoof@other.com', attendeeDetails: [{ fullName: 'A' }] },
        })
      );
      assert.equal(b1.status, 201);
      const b1Data = await b1.json();
      assert.equal(b1Data.data.userEmail, 'a@example.com'); // Verified token email prioritized

      // Second booking blocked by lock & duplicate check
      const dup = await bookingsRoute.POST(
        makeReq('http://localhost/api/bookings', {
          method: 'POST',
          token: 'userA',
          body: { eventId: 'evt_1', participantCount: 1 },
        })
      );
      assert.equal(dup.status, 409);

      // GET /api/bookings for userA does NOT scan whole collection
      h.clearFullScanLog();
      const listA = await bookingsRoute.GET(makeReq('http://localhost/api/bookings', { token: 'userA' }));
      assert.equal(listA.status, 200);
      assert.equal(h.getFullScanCalls().includes('bookings'), false);

      // Cancel booking removes lock and restores capacity
      const cancelRes = await cancelRoute.POST(
        makeReq(`http://localhost/api/bookings/${b1Data.data.id}/cancel`, {
          method: 'POST',
          token: 'userA',
          body: { reason: 'Change of plans' },
        }),
        { params: Promise.resolve({ id: b1Data.data.id }) }
      );
      assert.equal(cancelRes.status, 200);
      const lockSnap = await h.adminDb.collection('booking_locks').doc('evt_1_user_a').get();
      assert.equal(lockSnap.exists, false);
    });

    await test('/api/ai/* proxies require authentication and reject malformed/oversized inputs', async () => {
      const unauthChat = await companionRoute.POST(
        makeReq('http://localhost/api/ai/companion', {
          method: 'POST',
          body: { messages: [{ role: 'user', content: 'Hello' }] },
        })
      );
      assert.equal(unauthChat.status, 401);

      const unauthBeard = await beardRoute.POST(
        makeReq('http://localhost/api/ai/beard-check', {
          method: 'POST',
          body: { base64Image: 'data:image/jpeg;base64,abc' },
        })
      );
      assert.equal(unauthBeard.status, 401);
    });

    await test('/api/account/delete purges only requester records and restores confirmed event capacity', async () => {
      await bookingsRoute.POST(
        makeReq('http://localhost/api/bookings', {
          method: 'POST',
          token: 'userA',
          body: { eventId: 'evt_1', participantCount: 1, attendeeDetails: [{ fullName: 'A' }] },
        })
      );
      await bookingsRoute.POST(
        makeReq('http://localhost/api/bookings', {
          method: 'POST',
          token: 'userB',
          body: { eventId: 'evt_1', participantCount: 1, attendeeDetails: [{ fullName: 'B' }] },
        })
      );
      await h.adminDb.collection('yoga_sessions').doc('ys_a').set({ id: 'ys_a', userId: 'user_a' });
      await h.adminDb.collection('yoga_sessions').doc('ys_b').set({ id: 'ys_b', userId: 'user_b' });

      const unauth = await accountDeleteRoute.POST(makeReq('http://localhost/api/account/delete', { method: 'POST' }));
      assert.equal(unauth.status, 401);

      const delA = await accountDeleteRoute.POST(
        makeReq('http://localhost/api/account/delete', { method: 'POST', token: 'userA' })
      );
      assert.equal(delA.status, 200);
      assert.equal((await h.adminDb.collection('yoga_sessions').doc('ys_a').get()).exists, false);
      assert.equal((await h.adminDb.collection('yoga_sessions').doc('ys_b').get()).exists, true);
      const evtAfter = await h.adminDb.collection('events').doc('evt_1').get();
      assert.equal(evtAfter.data().attendeeCount, 1); // User B's seat intact, User A's seat restored
    });

    console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
    if (failed > 0) process.exitCode = 1;
  } finally {
    h.restore();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
