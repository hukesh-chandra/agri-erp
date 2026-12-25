import { randomUUID } from 'node:crypto';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { db, q, run, insert } from './db.js';

const TABLES = ['shops', 'products', 'batches', 'moves', 'parties', 'schemes', 'invoices', 'invoice_items', 'payments', 'purchases', 'purchase_items', 'files', 'revisions', 'applications', 'settings'];
const CLEAR_ORDER = [...TABLES].reverse();
let services;

function firebase() {
  if (services) return services;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is missing');
  let account;
  try { account = JSON.parse(raw); } catch { throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON must contain valid service account JSON'); }
  if (account.project_id !== 'agri-erp-1bd28' || !account.client_email || !account.private_key) throw new Error('Firebase service account is incomplete or belongs to another project');
  const app = getApps()[0] || initializeApp({ credential: cert(account), projectId: account.project_id, storageBucket: process.env.FIREBASE_STORAGE_BUCKET || 'agri-erp-1bd28.firebasestorage.app' });
  services = { firestore: getFirestore(app), bucket: getStorage(app).bucket() };
  return services;
}

const meta = () => firebase().firestore.collection('_erp').doc('state');
const lockRef = () => firebase().firestore.collection('_erp').doc('lock');
const collectionName = (generation, table) => `erp_${generation}_${table}`;
const docId = row => String(row.id ?? row.k);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function acquire(owner) {
  const ref = lockRef(), db = firebase().firestore, deadline = Date.now() + 25000;
  while (Date.now() < deadline) {
    const got = await db.runTransaction(async tx => {
      const snap = await tx.get(ref), expires = Number(snap.data()?.expires || 0);
      if (snap.exists && expires > Date.now() && snap.data()?.owner !== owner) return false;
      tx.set(ref, { owner, expires: Date.now() + 110000 }); return true;
    });
    if (got) return;
    await sleep(250 + Math.floor(Math.random() * 150));
  }
  throw new Error('The shared database is busy. Please retry this request.');
}

async function release(owner) {
  const ref = lockRef();
  await firebase().firestore.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (snap.data()?.owner === owner) tx.delete(ref);
  });
}

async function readGeneration(generation) {
  const fdb = firebase().firestore;
  const groups = await Promise.all(TABLES.map(table => fdb.collection(collectionName(generation, table)).get()));
  return Object.fromEntries(TABLES.map((table, i) => [table, groups[i].docs.map(d => d.data())]));
}

function restore(data) {
  db.exec('PRAGMA foreign_keys=OFF');
  try {
    for (const table of CLEAR_ORDER) run(`DELETE FROM ${table}`);
    for (const table of TABLES) {
      for (const row of data[table] || []) insert(table, row);
    }
  } finally { db.exec('PRAGMA foreign_keys=ON'); }
}

async function persist({ keepPrevious = false } = {}) {
  const fdb = firebase().firestore, stateRef = meta(), previous = (await stateRef.get()).data()?.generation;
  const generation = randomUUID().replaceAll('-', ''), maxOps = 400;
  for (const table of TABLES) {
    const rows = q(`SELECT * FROM ${table}`), col = fdb.collection(collectionName(generation, table));
    for (let start = 0; start < rows.length; start += maxOps) {
      const batch = fdb.batch();
      for (const row of rows.slice(start, start + maxOps)) batch.set(col.doc(docId(row)), row);
      await batch.commit();
    }
  }
  if (keepPrevious && previous) await fdb.collection('_erp_backups').add({ generation: previous, createdAt: Date.now() });
  await fdb.runTransaction(async tx => tx.set(stateRef, { generation, updatedAt: Date.now() }));
  if (keepPrevious && previous) {
    try {
      const backups = await fdb.collection('_erp_backups').orderBy('createdAt', 'desc').get();
      for (const old of backups.docs.slice(10)) {
        const oldGeneration = old.data().generation; await old.ref.delete();
        if (oldGeneration !== generation) void removeGeneration(oldGeneration).catch(e => console.error('Old Firestore backup cleanup failed:', e));
      }
    } catch (e) { console.error('Firestore backup retention cleanup failed:', e); }
  }
  if (previous && !keepPrevious) void removeGeneration(previous).catch(e => console.error('Old Firestore snapshot cleanup failed:', e));
}

async function removeGeneration(generation) {
  const fdb = firebase().firestore;
  for (const table of TABLES) {
    const col = fdb.collection(collectionName(generation, table));
    while (true) {
      const docs = await col.limit(400).get();
      if (docs.empty) break;
      const batch = fdb.batch(); docs.docs.forEach(d => batch.delete(d.ref)); await batch.commit();
    }
  }
}

export async function withCloudDatabase(work, { write = false, backup = false } = {}) {
  const owner = randomUUID();
  await acquire(owner);
  try {
    const state = (await meta().get()).data(), generation = state?.generation;
    if (generation) restore(await readGeneration(generation));
    else await persist();
    const result = await work();
    if (write) await persist({ keepPrevious: backup });
    return result;
  } finally { await release(owner); }
}

export function storageBucket() { return firebase().bucket; }
