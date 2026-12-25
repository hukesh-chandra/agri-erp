# Vercel and Firebase setup

The Vercel deployment uses Firestore as the persistent database and Firebase Storage for uploaded invoices and purchase documents. The existing SQLite database remains for local desktop use. The live Firestore database starts fresh with the app's default two shops and scheme rates; local files under `data/` are ignored by Git and are not uploaded.

## Rotate the service account key first

The service account private key shared in chat must be treated as compromised. In Google Cloud Console, open **IAM & Admin → Service Accounts**, select `firebase-adminsdk-fbsvc@agri-erp-1bd28.iam.gserviceaccount.com`, revoke/delete the exposed key, then create a replacement JSON key. Do not commit the new key or put it in a project file.

## Firebase project

In project `agri-erp-1bd28`:

1. Create a Firestore database in Native mode.
2. Enable Firebase Storage and confirm the bucket name. The default configured here is `agri-erp-1bd28.firebasestorage.app`.
3. Publish `firestore.rules` and `storage.rules`. The API uses the Admin SDK, which bypasses client rules; browser access to the database and storage stays denied.
4. Configure the bucket to delete generated `erp-exports/` files after one day with `gcloud storage buckets update gs://agri-erp-1bd28.firebasestorage.app --lifecycle-file=storage-lifecycle.json`. Cloud Storage lifecycle updates replace the bucket's lifecycle configuration, so include any rules you already need before applying this file.

## Vercel environment variables

Add these as **Production** environment variables in Vercel. Add Preview and Development only if those deployments should use the same live database.

| Variable | Value |
| --- | --- |
| `ERP_ADMIN_USER` | `admin` |
| `ERP_ADMIN_PASSWORD` | Set a long, unique password. It is never stored in this repository. |
| `ERP_SESSION_SECRET` | A different random value with at least 32 characters. |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | The complete replacement service account JSON, entered as a secret environment value. |
| `FIREBASE_STORAGE_BUCKET` | `agri-erp-1bd28.firebasestorage.app` (change this if Firebase shows a different bucket). |

Use a single-line JSON value for `FIREBASE_SERVICE_ACCOUNT_JSON` if the Vercel dashboard does not preserve newlines. The service account JSON must belong to project `agri-erp-1bd28`. Never put the private key in `vercel.json`, `.env.example`, source code, or GitHub.

The one account signs in with the ID from `ERP_ADMIN_USER` and the password from `ERP_ADMIN_PASSWORD`. The app stores an HTTP-only, secure, 12-hour session cookie. Changing either the password or session secret invalidates existing sessions.

## Deploy

Import the repository into Vercel and set the project root to this `agri erp` directory. Vercel serves `public/` and routes `/api/*`, `/files/*`, and `/export/*` through the single Node function in `api/index.js`. The project requires Node.js 22 or later for the built-in SQLite engine used as a short-lived transaction workspace; persistent state is stored in Firestore, never on Vercel's temporary disk.

The API serializes requests through a Firestore lock and writes each complete SQL state as a new Firestore snapshot before switching the active snapshot. If Firestore or Storage is unavailable, a write reports an error rather than claiming it was saved. Keep Firestore usage and document counts in mind as the shop grows because this snapshot adapter reads and rewrites the app's full relational state for each write.

Vercel's function request limit caps hosted bill attachments and portal PDF imports at 4 MB. The local desktop app keeps its existing 20 MB limit. Excel downloads and stored file downloads are streamed from Firebase Storage using short-lived signed URLs where needed.

## Local data

The Vercel deployment intentionally does not import `data/shop.db` or its backups. Keep that local folder as your desktop copy. The first successful live API request initializes Firestore with the default app data. The deployment does not merge local and cloud records.
