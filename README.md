# 再配達受付 (Redelivery Notice) — Test Page

A fake, JP-Post-styled redelivery notification page used to test a redelivery
automation tool. It mirrors the real two-step flow of Japan Post's actual
online redelivery form (`https://www.post.japanpost.jp/receive/redelivery_form/`):

1. **STEP1** — visitor enters a tracking/notice number into a field named
   `request_number` (the real site's exact field name), with a hidden `token`
   field and a "次に進む" submit button, matching the real page.
2. **STEP2** — a fake recipient name/address is shown alongside the entered
   number, and the visitor picks a delivery date/time slot and optionally a
   phone number, then submits.

Any tracking number is accepted — there's no real lookup, just a randomly
generated fake name/address paired with whatever number was typed. On final
submit, the entry is appended as a row to a CSV file in Google Cloud Storage.

This is **not** affiliated with Japan Post, and the visual styling/copy beyond
the STEP1 field names and button text is my own approximation, not scraped
markup — it exists only to give an automation script something realistic to
interact with.

## What gets logged

On every `/submit`, one row is appended to `gs://kurasu-ai-shelter/delivery_data.csv`:

| column | meaning |
|---|---|
| `timestamp` | UTC ISO-8601 timestamp, set by the server |
| `date` | the delivery date the visitor picked |
| `time` | the delivery time slot label the visitor picked |
| `phone_number` | optional phone number field, blank if not entered |

## Project layout

```
server.js          Express app: GET / (step1), POST /confirm (step1->step2), POST /submit (log + complete)
views/              EJS templates (step1 / step2 / complete / error), all in Japanese
public/style.css    JP-Post-ish red/white styling (#cc0000 accent, matches the real site's tooltip color)
Dockerfile          Cloud Run container build
```

## Environment variables

| var | default | purpose |
|---|---|---|
| `PORT` | `8080` | set automatically by Cloud Run |
| `BUCKET_NAME` | `kurasu-ai-shelter` | GCS bucket to log to |
| `CSV_BLOB_NAME` | `delivery_data.csv` | object name inside the bucket |

## Run locally

```bash
npm install
# Needed so the app can write to the real bucket from your machine:
gcloud auth application-default login
npm start
# open http://localhost:8080
```

## One-time GCP setup

1. Make sure the bucket exists:
   ```bash
   gsutil ls -b gs://kurasu-ai-shelter || gsutil mb gs://kurasu-ai-shelter
   ```
2. Cloud Run runs as a service account (by default the Compute Engine default
   service account, or a custom one you assign). Grant it write access to the
   bucket:
   ```bash
   gsutil iam ch serviceAccount:YOUR_RUNTIME_SA@PROJECT_ID.iam.gserviceaccount.com:roles/storage.objectAdmin gs://kurasu-ai-shelter
   ```

## Deploy to Cloud Run from Git

This repo has a `Dockerfile`, so Cloud Run's "continuously deploy from a
repository" flow will build and deploy it automatically on every push,
without a separate `cloudbuild.yaml`.

1. Push this project to a GitHub repo:
   ```bash
   git init
   git add .
   git commit -m "Fake JP Post redelivery test page"
   git branch -M main
   git remote add origin https://github.com/<you>/<repo>.git
   git push -u origin main
   ```
2. In the [Cloud Run console](https://console.cloud.google.com/run), click
   **Create service** → **Continuously deploy from a repository** →
   **Set up with Cloud Build**.
3. Connect your GitHub account/repo, pick the `main` branch, and choose
   **Dockerfile** as the build type (Cloud Build will find it automatically).
4. Under **Variables & Secrets**, set `BUCKET_NAME` (and `CSV_BLOB_NAME` if you
   want a different file name) if you don't want the defaults.
5. Allow unauthenticated invocations if you want to open the page directly in
   a browser / from your automation without an auth token.
6. Deploy. Every subsequent `git push` to `main` triggers a new build and
   revision automatically.

After deploying, grant the Cloud Run service's runtime service account
`roles/storage.objectAdmin` on `kurasu-ai-shelter` (see above) — otherwise
submissions will fail with a permissions error when trying to write the CSV.
