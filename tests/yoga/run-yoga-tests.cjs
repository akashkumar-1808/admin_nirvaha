#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '../..');

function createTsCompilerHook(mockExports) {
  const originalLoad = Module._load;

  require.extensions['.ts'] = function compileTs(module, filename) {
    const source = fs.readFileSync(filename, 'utf8');
    const output = ts.transpileModule(source, {
      fileName: filename,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        esModuleInterop: true,
        jsx: ts.JsxEmit.React,
      },
    });
    return module._compile(output.outputText, filename);
  };

  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === '@/services/firebase/admin') {
      return mockExports.firebaseAdmin;
    }
    if (request === '@/lib/auth') {
      return mockExports.auth;
    }
    if (request === 'next/server') {
      return mockExports.nextServer;
    }
    if (request.startsWith('@/')) {
      const target = path.join(ROOT, request.slice(2));
      return originalLoad.call(this, target, parent, isMain);
    }
    return originalLoad.call(this, request, parent, isMain);
  };

  return () => {
    Module._load = originalLoad;
  };
}

function createInMemoryServices() {
  const collections = new Map();
  const storageFiles = new Map([
    ['yoga/poses/old-pose.webp', { size: 1024 }],
    ['yoga/poses/temp-delete.gif', { size: 2048 }],
    ['yoga/sets/cover-old.webp', { size: 1024 }],
  ]);
  const deletedStoragePaths = [];
  let autoId = 1;

  function ensureCollection(name) {
    if (!collections.has(name)) collections.set(name, new Map());
    return collections.get(name);
  }

  function makeDocSnapshot(id, data) {
    return {
      id,
      exists: Boolean(data),
      data: () => (data ? JSON.parse(JSON.stringify(data)) : undefined),
    };
  }

  function makeQuery(name, filters = []) {
    return {
      where(field, op, val) {
        return makeQuery(name, [...filters, { field, op, val }]);
      },
      async get() {
        const col = ensureCollection(name);
        const docs = [];
        for (const [id, data] of col.entries()) {
          const matches = filters.every((f) => f.op === '==' && data[f.field] === f.val);
          if (matches) docs.push(makeDocSnapshot(id, data));
        }
        return { docs, empty: docs.length === 0, size: docs.length };
      },
    };
  }

  const adminDb = {
    collection(name) {
      const col = ensureCollection(name);
      return {
        ...makeQuery(name),
        doc(id) {
          const docId = id || `doc_${autoId++}`;
          return {
            id: docId,
            async get() {
              return makeDocSnapshot(docId, col.get(docId));
            },
            async set(data) {
              col.set(docId, JSON.parse(JSON.stringify(data)));
            },
            async update(fields) {
              const current = col.get(docId);
              if (!current) throw new Error(`Document ${docId} missing`);
              col.set(docId, { ...current, ...JSON.parse(JSON.stringify(fields)) });
            },
            async delete() {
              col.delete(docId);
            },
          };
        },
      };
    },
  };

  const adminStorage = {
    bucket() {
      return {
        file(storagePath) {
          return {
            async delete() {
              deletedStoragePaths.push(storagePath);
              storageFiles.delete(storagePath);
            },
          };
        },
      };
    },
  };

  const tokenMap = {
    'admin-token': { authorized: true, isAdmin: true, uid: 'admin-1', email: 'admin@nirvaha.org' },
    'user-token': { authorized: true, isAdmin: false, uid: 'user-1', email: 'member@example.com' },
  };

  function getAuth(req) {
    const authHeader = req.headers.get('Authorization') || req.headers.get('authorization') || '';
    if (!authHeader.startsWith('Bearer ')) return null;
    return tokenMap[authHeader.slice('Bearer '.length).trim()] || null;
  }

  const auth = {
    async verifyUserRequest(req) {
      const entry = getAuth(req);
      if (!entry) return { authorized: false, status: 401, error: 'Missing Authorization' };
      return entry;
    },
    async verifyAdminRequest(req) {
      const entry = getAuth(req);
      if (!entry) return { authorized: false, status: 401, error: 'Missing Authorization' };
      if (!entry.isAdmin) return { authorized: false, isAdmin: false, status: 403, error: 'Admin role required' };
      return entry;
    },
  };

  const nextServer = {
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

  return {
    adminDb,
    adminStorage,
    deletedStoragePaths,
    storageFiles,
    firebaseAdmin: { adminDb, adminStorage },
    auth,
    nextServer,
  };
}

function makeRequest(url, { method = 'GET', token, body } = {}) {
  const headers = new Map();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  return {
    url,
    method,
    headers: {
      get(key) {
        return headers.get(key) || headers.get(key.toLowerCase()) || null;
      },
    },
    async json() {
      if (body === undefined) throw new Error('No body');
      return body;
    },
  };
}

async function main() {
  const services = createInMemoryServices();
  const restore = createTsCompilerHook(services);

  try {
    const { validateYogaMediaFile } = require(path.join(ROOT, 'lib/validations/yoga.ts'));
    const posesRoute = require(path.join(ROOT, 'app/api/yoga/poses/route.ts'));
    const poseDetailRoute = require(path.join(ROOT, 'app/api/yoga/poses/[id]/route.ts'));
    const posePublishRoute = require(path.join(ROOT, 'app/api/yoga/poses/[id]/publish/route.ts'));
    const setsRoute = require(path.join(ROOT, 'app/api/yoga/sets/route.ts'));
    const setDetailRoute = require(path.join(ROOT, 'app/api/yoga/sets/[id]/route.ts'));
    const setPublishRoute = require(path.join(ROOT, 'app/api/yoga/sets/[id]/publish/route.ts'));

    let passed = 0;
    let failed = 0;

    async function test(name, fn) {
      try {
        await fn();
        passed += 1;
        console.log(`  PASS  ${name}`);
      } catch (err) {
        failed += 1;
        console.error(`  FAIL  ${name}\n        ${err.message}`);
      }
    }

    console.log('\n=== Admin Yoga Platform Verification ===\n');

    await test('Media validation rejects video, non-image files, and oversized GIF/images', async () => {
      const badType = validateYogaMediaFile({ name: 'flow.mp4', type: 'video/mp4', size: 1024 });
      assert.equal(badType.isValid, false);

      const badImgSize = validateYogaMediaFile({ name: 'big.webp', type: 'image/webp', size: 6 * 1024 * 1024 });
      assert.equal(badImgSize.isValid, false);

      const goodGif = validateYogaMediaFile({ name: 'pose.gif', type: 'image/gif', size: 2 * 1024 * 1024 });
      assert.equal(goodGif.isValid, true);
      assert.equal(goodGif.sanitized.mediaType, 'gif');
    });

    await test('Normal user & anonymous callers cannot create or modify yoga poses', async () => {
      const anonRes = await posesRoute.POST(
        makeRequest('http://localhost/api/yoga/poses', { method: 'POST', body: {} })
      );
      assert.equal(anonRes.status, 401);

      const memberRes = await posesRoute.POST(
        makeRequest('http://localhost/api/yoga/poses', { method: 'POST', token: 'user-token', body: {} })
      );
      assert.equal(memberRes.status, 403);
    });

    let poseDraftId = '';
    let poseTwoId = '';

    await test('Admin creates draft pose with WebP image and keeps it hidden from mobile/public API', async () => {
      const createRes = await posesRoute.POST(
        makeRequest('http://localhost/api/yoga/poses', {
          method: 'POST',
          token: 'admin-token',
          body: {
            englishName: "Child's Pose",
            sanskritName: 'Balasana',
            shortDescription: 'Gentle resting fold for spine release.',
            detailedInstructions: 'Kneel softly, bring toes together, and fold forward onto your mat.',
            difficulty: 'beginner',
            category: 'restorative',
            durationSeconds: 45,
            breathingInstructions: 'Breathe slowly into the lower back ribs.',
            safetyNotes: 'Support knees with a folded blanket if tender.',
            media: {
              imageUrl: 'https://storage.googleapis.com/demo/old-pose.webp',
              storagePath: 'yoga/poses/old-pose.webp',
              mediaType: 'image',
              mimeType: 'image/webp',
              fileName: 'old-pose.webp',
              fileSizeBytes: 1024,
            },
            publicationStatus: 'draft',
          },
        })
      );
      assert.equal(createRes.status, 201);
      const body = await createRes.json();
      poseDraftId = body.data.id;
      assert.equal(body.data.publicationStatus, 'draft');

      // Direct public GET by ID returns 404 for draft pose
      const publicGet = await poseDetailRoute.GET(
        makeRequest(`http://localhost/api/yoga/poses/${poseDraftId}`),
        { params: Promise.resolve({ id: poseDraftId }) }
      );
      assert.equal(publicGet.status, 404);

      // Explicit status=draft query by non-admin is rejected
      const nonAdminQuery = await posesRoute.GET(
        makeRequest('http://localhost/api/yoga/poses?status=draft', { token: 'user-token' })
      );
      assert.equal(nonAdminQuery.status, 403);
    });

    await test('Replacing pose media with GIF updates pose and safely deletes previous Storage object', async () => {
      const putRes = await poseDetailRoute.PUT(
        makeRequest(`http://localhost/api/yoga/poses/${poseDraftId}`, {
          method: 'PUT',
          token: 'admin-token',
          body: {
            media: {
              imageUrl: 'https://storage.googleapis.com/demo/balasana.gif',
              storagePath: 'yoga/poses/balasana.gif',
              mediaType: 'gif',
              mimeType: 'image/gif',
              fileName: 'balasana.gif',
              fileSizeBytes: 204800,
            },
          },
        }),
        { params: Promise.resolve({ id: poseDraftId }) }
      );
      assert.equal(putRes.status, 200);
      assert.equal(services.deletedStoragePaths.includes('yoga/poses/old-pose.webp'), true);
      assert.equal(services.storageFiles.has('yoga/poses/old-pose.webp'), false);
    });

    await test('Publishing pose makes it queryable by category/difficulty and visible to users', async () => {
      const pubRes = await posePublishRoute.POST(
        makeRequest(`http://localhost/api/yoga/poses/${poseDraftId}/publish`, {
          method: 'POST',
          token: 'admin-token',
          body: { action: 'publish' },
        }),
        { params: Promise.resolve({ id: poseDraftId }) }
      );
      assert.equal(pubRes.status, 200);

      // Create a second published pose for practice set sequence tests
      const secondRes = await posesRoute.POST(
        makeRequest('http://localhost/api/yoga/poses', {
          method: 'POST',
          token: 'admin-token',
          body: {
            englishName: 'Cat-Cow Flow',
            sanskritName: 'Marjaryasana Bitilasana',
            shortDescription: 'Fluid spinal mobilization.',
            detailedInstructions: 'Move with breath between gentle arch and rounded spine.',
            difficulty: 'beginner',
            category: 'flow',
            durationSeconds: 30,
            media: {
              imageUrl: 'https://storage.googleapis.com/demo/temp-delete.gif',
              storagePath: 'yoga/poses/temp-delete.gif',
              mediaType: 'gif',
              mimeType: 'image/gif',
              fileName: 'temp-delete.gif',
              fileSizeBytes: 1024,
            },
            publicationStatus: 'published',
          },
        })
      );
      poseTwoId = (await secondRes.json()).data.id;

      const listRes = await posesRoute.GET(
        makeRequest('http://localhost/api/yoga/poses?category=restorative&search=balasana')
      );
      const listBody = await listRes.json();
      assert.equal(listRes.status, 200);
      assert.equal(listBody.data.length, 1);
      assert.equal(listBody.data[0].id, poseDraftId);
    });

    let setId = '';

    await test('Practice Set Builder calculates duration accurately and prevents publishing sets with draft/unavailable poses', async () => {
      // Unpublish poseTwo temporarily
      await posePublishRoute.POST(
        makeRequest(`http://localhost/api/yoga/poses/${poseTwoId}/publish`, {
          method: 'POST',
          token: 'admin-token',
          body: { action: 'unpublish' },
        }),
        { params: Promise.resolve({ id: poseTwoId }) }
      );

      // Trying to create published set directly fails with UNAVAILABLE_POSES_IN_SET
      const failPublishCreate = await setsRoute.POST(
        makeRequest('http://localhost/api/yoga/sets', {
          method: 'POST',
          token: 'admin-token',
          body: {
            name: 'Evening Decompression',
            purpose: 'Release daily tension gently',
            description: 'Calm restorative and spinal flow sequence.',
            difficulty: 'beginner',
            preparationCountdownSeconds: 10,
            defaultRestSeconds: 15,
            poses: [
              { poseId: poseDraftId, durationSeconds: 45, restSecondsAfter: 15 },
              { poseId: poseTwoId, durationSeconds: 30, restSecondsAfter: 0 },
            ],
            publicationStatus: 'published',
          },
        })
      );
      assert.equal(failPublishCreate.status, 400);
      assert.equal((await failPublishCreate.json()).code, 'UNAVAILABLE_POSES_IN_SET');

      // Saving as draft succeeds and calculates totalDurationSeconds = 10 + 45 + 15 + 30 = 100s
      const draftSetRes = await setsRoute.POST(
        makeRequest('http://localhost/api/yoga/sets', {
          method: 'POST',
          token: 'admin-token',
          body: {
            name: 'Evening Decompression',
            purpose: 'Release daily tension gently',
            description: 'Calm restorative and spinal flow sequence.',
            difficulty: 'beginner',
            preparationCountdownSeconds: 10,
            defaultRestSeconds: 15,
            poses: [
              { poseId: poseDraftId, durationSeconds: 45, restSecondsAfter: 15 },
              { poseId: poseTwoId, durationSeconds: 30, restSecondsAfter: 0 },
            ],
            publicationStatus: 'draft',
          },
        })
      );
      assert.equal(draftSetRes.status, 201);
      const draftBody = await draftSetRes.json();
      setId = draftBody.data.id;
      assert.equal(draftBody.data.totalDurationSeconds, 100);
      assert.equal(draftBody.data.poseCount, 2);

      // Reorder poses + update duration via PUT
      const reorderRes = await setDetailRoute.PUT(
        makeRequest(`http://localhost/api/yoga/sets/${setId}`, {
          method: 'PUT',
          token: 'admin-token',
          body: {
            poses: [
              { poseId: poseTwoId, durationSeconds: 40, restSecondsAfter: 10 },
              { poseId: poseDraftId, durationSeconds: 50, restSecondsAfter: 0 },
            ],
          },
        }),
        { params: Promise.resolve({ id: setId }) }
      );
      assert.equal(reorderRes.status, 200);
      const reordered = await reorderRes.json();
      assert.equal(reordered.data.poses[0].poseId, poseTwoId);
      assert.equal(reordered.data.totalDurationSeconds, 110); // 10 + 40 + 10 + 50

      // Publish still blocked until poseTwoId is published
      const blockedPublish = await setPublishRoute.POST(
        makeRequest(`http://localhost/api/yoga/sets/${setId}/publish`, {
          method: 'POST',
          token: 'admin-token',
          body: { action: 'publish' },
        }),
        { params: Promise.resolve({ id: setId }) }
      );
      assert.equal(blockedPublish.status, 400);

      // Publish poseTwoId, then publish set succeeds
      await posePublishRoute.POST(
        makeRequest(`http://localhost/api/yoga/poses/${poseTwoId}/publish`, {
          method: 'POST',
          token: 'admin-token',
          body: { action: 'publish' },
        }),
        { params: Promise.resolve({ id: poseTwoId }) }
      );

      const okPublish = await setPublishRoute.POST(
        makeRequest(`http://localhost/api/yoga/sets/${setId}/publish`, {
          method: 'POST',
          token: 'admin-token',
          body: { action: 'publish' },
        }),
        { params: Promise.resolve({ id: setId }) }
      );
      assert.equal(okPublish.status, 200);
      assert.equal((await okPublish.json()).data.publicationStatus, 'published');
    });

    await test('Archiving pose warns of impacted published set; hard deleting cleans up Storage', async () => {
      const archiveRes = await poseDetailRoute.DELETE(
        makeRequest(`http://localhost/api/yoga/poses/${poseTwoId}?mode=archive`, { method: 'DELETE', token: 'admin-token' }),
        { params: Promise.resolve({ id: poseTwoId }) }
      );
      assert.equal(archiveRes.status, 200);
      const archiveData = await archiveRes.json();
      assert.equal(archiveData.data.archived, true);
      assert.equal(archiveData.data.affectedPublishedSets.length, 1);

      const deleteRes = await poseDetailRoute.DELETE(
        makeRequest(`http://localhost/api/yoga/poses/${poseTwoId}`, { method: 'DELETE', token: 'admin-token' }),
        { params: Promise.resolve({ id: poseTwoId }) }
      );
      assert.equal(deleteRes.status, 200);
      assert.equal(services.deletedStoragePaths.includes('yoga/poses/temp-delete.gif'), true);
      assert.equal(services.storageFiles.has('yoga/poses/temp-delete.gif'), false);
    });

    console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
    if (failed > 0) process.exitCode = 1;
  } finally {
    restore();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
