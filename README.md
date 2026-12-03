# CarePoint Hospital Appointment System

Full-stack appointment booking app based on `spec.md`.

## Start the API

```sh
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload
```

The API runs at `http://localhost:8000`; API documentation is at `/docs`. It defaults to SQLite for a quick local start. Configure PostgreSQL and a strong `SECRET_KEY` using `backend/.env.example` values in your environment for a shared or deployed setup.

## Start the web app

In another terminal:

```sh
cd frontend
npm install
npm run dev
```

The web app runs at `http://localhost:5173`. Set `VITE_API_URL` if the API is hosted elsewhere. See `backend/README.md` for doctor schedule setup.

To show the embedded nearby hospitals and clinics map with traffic-aware drive estimates, set `VITE_GOOGLE_MAPS_API_KEY` in `frontend/.env` and enable Maps JavaScript API, Places API (New), and Routes API for that key. Restrict the key to your app's HTTP referrers. Without a key, patients can still open a nearby hospitals and clinics search in Google Maps.

## Features

- Patient registration, sign-in, doctor search, appointment requests, doctor accept or decline, cancellation, and rescheduling.
- Patient and doctor sign-up; active doctor profiles appear in patient search.
- Patient profiles store age, phone number, address, and blood group, with profile editing available after sign-in.
- Nearby hospital search with the patient's permission, Google Maps markers, and directions links.
- Doctor schedule management and role-scoped appointment views.
- Admin endpoints for doctor creation, user listing, and account deactivation.
- JWT authentication, password hashing, API validation, and duplicate-slot checks.
- Google sign-in with server-side token verification and emailed, expiring password-reset links (requires Google OAuth and SMTP configuration; see `backend/README.md`).
