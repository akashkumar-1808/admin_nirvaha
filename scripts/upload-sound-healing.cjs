/**
 * Repeatable migration & verification script for Nirvaha Sound Healing (7 curated playlists).
 *
 * Usage:
 *   node scripts/upload-sound-healing.cjs --seed-playlists-only
 *   node scripts/upload-sound-healing.cjs --manifest <path-to-sound-healing-manifest.json>
 *
 * Requirements:
 *   - admin_nirvaha/.env with FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY
 *   - For audio upload: Firebase Storage MUST be activated in the Firebase Console first.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const args = process.argv.slice(2);
const seedPlaylistsOnly = args.includes('--seed-playlists-only');
const manifestIdx = args.indexOf('--manifest');
const manifestPath = manifestIdx !== -1 ? args[manifestIdx + 1] : null;

const ADMIN_DIR = path.resolve(__dirname, '..');
const ENV_PATH = path.join(ADMIN_DIR, '.env');

if (!fs.existsSync(ENV_PATH)) {
  console.error('Missing admin_nirvaha/.env');
  process.exit(1);
}

const env = {};
for (const rawLine of fs.readFileSync(ENV_PATH, 'utf8').split(/\r?\n/)) {
  const line = rawLine.trim();
  if (!line || line.startsWith('#')) continue;
  const eq = line.indexOf('=');
  if (eq === -1) continue;
  let val = line.slice(eq + 1).trim();
  if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
    val = val.slice(1, -1);
  }
  env[line.slice(0, eq).trim()] = val;
}

const projectId = env.FIREBASE_PROJECT_ID || env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const clientEmail = env.FIREBASE_CLIENT_EMAIL;
const privateKey = (env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n');
const storageBucket = env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || `${projectId}.appspot.com`;

const { initializeApp, getApps, cert } = require(path.join(ADMIN_DIR, 'node_modules/firebase-admin/lib/app/index.js'));
const { getFirestore } = require(path.join(ADMIN_DIR, 'node_modules/firebase-admin/lib/firestore/index.js'));
const { getStorage } = require(path.join(ADMIN_DIR, 'node_modules/firebase-admin/lib/storage/index.js'));

if (!getApps().length) {
  initializeApp({
    credential: cert({ projectId, clientEmail, privateKey }),
    storageBucket,
  });
}

const PLAYLISTS = [
  {
    id: 'chittodvega',
    sanskritTitle: 'Chittodvega',
    subtitle: 'Calm & Stillness',
    description: 'Gentle ambient textures, soft rain, and flowing water curated for a calmer listening experience during busy moments.',
    themeNote: 'For restlessness, racing thoughts, and overstimulation',
    icon: '🌊',
    colors: ['#183A33', '#0D1E1A'],
    artworkKey: 'nature-therapy',
    coverImageUrl: null,
    order: 1,
    publicationStatus: 'published',
  },
  {
    id: 'vishada',
    sanskritTitle: 'Vishada',
    subtitle: 'Warmth & Renewal',
    description: 'Warm acoustic melodies, gentle flute, and morning sounds designed for quiet reflection and gentle renewal.',
    themeNote: 'For emotional heaviness and low-energy periods',
    icon: '🌅',
    colors: ['#4A3520', '#1E150C'],
    artworkKey: 'ancient-music',
    coverImageUrl: null,
    order: 2,
    publicationStatus: 'published',
  },
  {
    id: 'anavasthitatva',
    sanskritTitle: 'Anavasthitatva',
    subtitle: 'Grounding & Stability',
    description: 'Earthy percussion, deep ambient drones, and steady rhythms intended to support a grounded, present mood.',
    themeNote: 'For feeling distracted, disconnected, or unsettled',
    icon: '🌿',
    colors: ['#2E3B25', '#151B11'],
    artworkKey: 'ancient-music',
    coverImageUrl: null,
    order: 3,
    publicationStatus: 'published',
  },
  {
    id: 'ati_jagaran',
    sanskritTitle: 'Ati-Jagaran',
    subtitle: 'Deep Rest',
    description: 'Soft ocean waves, brown noise, and gentle nighttime ambience curated for winding down and evening relaxation.',
    themeNote: 'For evening wind-down and nighttime relaxation',
    icon: '🌙',
    colors: ['#1A233A', '#0C101C'],
    artworkKey: 'healing-vibes',
    coverImageUrl: null,
    order: 4,
    publicationStatus: 'published',
  },
  {
    id: 'krodha_prakopa',
    sanskritTitle: 'Krodha Prakopa',
    subtitle: 'Cooling & Release',
    description: 'Soft streams, acoustic santoor, and gentle cooling soundscapes designed for slowing down and releasing tension.',
    themeNote: 'For frustration, irritability, and intense moments',
    icon: '🍃',
    colors: ['#1C3B3D', '#0D1C1E'],
    artworkKey: 'nature-therapy',
    coverImageUrl: null,
    order: 5,
    publicationStatus: 'published',
  },
  {
    id: 'samskara_udbodhana',
    sanskritTitle: 'Samskara Udbodhana',
    subtitle: 'Comfort & Compassion',
    description: 'Soft singing bowls, warm ambient pads, and slow comforting instrumentals crafted for quiet moments of care.',
    themeNote: 'For emotional overwhelm and seeking gentle comfort',
    icon: '🪷',
    colors: ['#3F263A', '#1B1019'],
    artworkKey: 'healing-vibes',
    coverImageUrl: null,
    order: 6,
    publicationStatus: 'published',
  },
  {
    id: 'indriya_pratighata',
    sanskritTitle: 'Indriya Pratighata',
    subtitle: 'Clarity & Focus',
    description: 'Spacious chimes, pink noise, and minimalist instrumentals intended to support mindfulness and clear focus.',
    themeNote: 'For sensory overload, mental fatigue, and quiet focus',
    icon: '🔔',
    colors: ['#263A42', '#101A1F'],
    artworkKey: 'healing-vibes',
    coverImageUrl: null,
    order: 7,
    publicationStatus: 'published',
  },
];

async function findActiveBucket() {
  const candidates = [storageBucket, `${projectId}.firebasestorage.app`, `${projectId}.appspot.com`]
    .filter((v, i, a) => v && a.indexOf(v) === i);
  for (const name of candidates) {
    try {
      const bucket = getStorage().bucket(name);
      const [exists] = await bucket.exists();
      if (exists) return { name, bucket };
    } catch {
      // continue
    }
  }
  return null;
}

(async () => {
  const db = getFirestore();
  const now = new Date().toISOString();

  if (seedPlaylistsOnly) {
    console.log('Seeding 7 Sound Healing playlist documents in Firestore (no track URLs yet)...');
    for (const pl of PLAYLISTS) {
      await db.collection('sound_healing_playlists').doc(pl.id).set(
        { ...pl, trackIds: [], updatedAt: now },
        { merge: true }
      );
      console.log(`  SEEDED playlist: ${pl.id}`);
    }
    console.log('Done seeding 7 playlists.');
    return;
  }

  if (!manifestPath || !fs.existsSync(manifestPath)) {
    console.error('Provide --manifest <sound-healing-manifest.json> or --seed-playlists-only');
    process.exit(1);
  }

  const found = await findActiveBucket();
  if (!found) {
    console.error(
      `BLOCKED: No Firebase Storage bucket exists for project "${projectId}".\n` +
      'Activate Storage in Firebase Console -> Storage -> Get Started, then re-run this script.'
    );
    process.exit(2);
  }

  console.log(`Using Firebase Storage bucket: ${found.name}`);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const tracksByPlaylist = Object.fromEntries(PLAYLISTS.map((p) => [p.id, []]));

  for (const t of manifest.tracks || []) {
    if (!t.commercialRedistributionVerified || !fs.existsSync(t.localMp3Path)) {
      console.warn(`  SKIP ${t.id}: missing local file or unverified license`);
      continue;
    }

    const token = crypto.randomUUID();
    await found.bucket.upload(t.localMp3Path, {
      destination: t.storagePath,
      metadata: {
        contentType: t.format || 'audio/mpeg',
        cacheControl: 'public, max-age=31536000',
        metadata: {
          firebaseStorageDownloadTokens: token,
          licenseType: t.licenseType,
          artist: t.artist,
        },
      },
    });

    const encodedPath = encodeURIComponent(t.storagePath);
    const downloadUrl = `https://firebasestorage.googleapis.com/v0/b/${found.name}/o/${encodedPath}?alt=media&token=${token}`;

    // Verify uploaded file is actually downloadable via HTTPS
    const res = await fetch(downloadUrl, { method: 'HEAD' });
    if (!res.ok) {
      throw new Error(`Upload verification failed for ${t.id}: HTTP ${res.status}`);
    }

    const trackDoc = {
      id: t.id,
      title: t.title,
      artist: t.artist,
      description: t.description,
      playlistId: t.playlistId,
      storagePath: t.storagePath,
      audioUrl: downloadUrl,
      durationSeconds: t.durationSeconds,
      durationLabel: t.durationLabel,
      format: t.format || 'audio/mpeg',
      fileSizeBytes: t.fileSizeBytes,
      trackOrder: t.trackOrder,
      moodTag: t.moodTag,
      icon: t.icon,
      sourceUrl: t.sourceUrl,
      licenseType: t.licenseType,
      attribution: t.attribution,
      commercialRedistributionVerified: true,
      publicationStatus: 'published',
      updatedAt: now,
    };

    await db.collection('sound_healing_tracks').doc(t.id).set(trackDoc, { merge: true });
    if (tracksByPlaylist[t.playlistId]) {
      tracksByPlaylist[t.playlistId].push(t.id);
    }
    console.log(`  UPLOADED & VERIFIED (HTTP ${res.status}): ${t.storagePath}`);
  }

  for (const pl of PLAYLISTS) {
    await db.collection('sound_healing_playlists').doc(pl.id).set(
      { ...pl, trackIds: tracksByPlaylist[pl.id] || [], updatedAt: now },
      { merge: true }
    );
    console.log(`  UPDATED playlist: ${pl.id} (${(tracksByPlaylist[pl.id] || []).length} tracks)`);
  }

  console.log('Migration complete!');
})();
