# CarePoint API

## Run locally

Python 3.11+ is recommended. From this directory:

```sh
python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload
```

The API uses local SQLite by default to make first run easy. Set `DATABASE_URL` to a PostgreSQL connection string for PostgreSQL. Set a private, random `SECRET_KEY` before deploying. Interactive API docs are at `/docs`.

### Google sign-in and password reset

Google sign-in verifies Google Identity Services ID tokens on the API. Create an OAuth 2.0 **Web application** client in Google Cloud Console. Add the deployed frontend origin (for example `https://hospital-mangement.shrinivasmattur2005.workers.dev`) and local development origin (`http://localhost:5173`) as authorized JavaScript origins. Set the same client ID as `GOOGLE_CLIENT_ID` in the backend service and `VITE_GOOGLE_CLIENT_ID` in Cloudflare Workers Builds **build variables**. Rebuild the frontend after setting its variable. New Google sign-ins create patient accounts; patients are asked to complete their profile before booking. Administrator accounts must continue to use password sign-in.

Password reset sends a single-use link that expires after 30 minutes. Configure SMTP on the backend service using `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, and `SMTP_FROM`. Set `FRONTEND_URL` to the deployed frontend origin so reset emails link back to the app. For local development, use a mail provider's test SMTP credentials. Keep SMTP credentials private and use a provider-specific app password or transactional email credential. Reset requests are throttled per account to one email per minute.

After configuring these values, redeploy the backend and rebuild/redeploy the frontend. The API routes are `POST /api/auth/google`, `POST /api/auth/forgot-password`, and `POST /api/auth/reset-password`.

Public registration supports patient and doctor accounts. Patient registration requires age, phone number, address, and blood group; doctor registration requires a specialty. Active doctor accounts appear in patient search. Patients can view a doctor's available 30-minute slots at `GET /api/doctors/{doctor_id}/slots?date=YYYY-MM-DD`, then create an appointment request; the requested slot is held while the doctor reviews it. Doctors can accept or reject their own requests at `PATCH /api/appointments/{id}/accept` or `/reject`. Create the first administrator through a trusted local shell with `python -m app.create_admin`. Admins can also create doctor accounts at `POST /api/admin/doctors?specialty=Cardiology` with a JSON body containing `name`, `email`, and `password`, and deactivate accounts. Doctor schedules are set using `PUT /api/doctors/me/availability` with a doctor bearer token, for example `[{"weekday":1,"start_time":"09:00:00","end_time":"12:00:00"}]` (weekday 1 is Tuesday). For consistency across patients and doctors, schedule weekdays and times are interpreted in UTC.
