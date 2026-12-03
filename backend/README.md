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

Public registration supports patient and doctor accounts. Patient registration requires age, phone number, address, and blood group; doctor registration requires a specialty. Active doctor accounts appear in patient search. Patients can view a doctor's available 30-minute slots at `GET /api/doctors/{doctor_id}/slots?date=YYYY-MM-DD`, then create an appointment request; the requested slot is held while the doctor reviews it. Doctors can accept or reject their own requests at `PATCH /api/appointments/{id}/accept` or `/reject`. Create the first administrator through a trusted local shell with `python -m app.create_admin`. Admins can also create doctor accounts at `POST /api/admin/doctors?specialty=Cardiology` with a JSON body containing `name`, `email`, and `password`, and deactivate accounts. Doctor schedules are set using `PUT /api/doctors/me/availability` with a doctor bearer token, for example `[{"weekday":1,"start_time":"09:00:00","end_time":"12:00:00"}]` (weekday 1 is Tuesday). For consistency across patients and doctors, schedule weekdays and times are interpreted in UTC.
