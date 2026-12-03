# CarePoint Hospital Appointment System — Software Test Cases

## 1. Document information

| Field | Value |
|---|---|
| Project | CarePoint Hospital Appointment System |
| Version | 1.0 |
| Prepared | 3 December 2026 |
| Test level | API, integration, user interface, end-to-end, security, and non-functional |
| Status | Test design; execute cases in a controlled test environment and record actual results |

This document describes manual and automation-ready test cases based on the project specification and implemented API/UI. It is a test plan, not a claim that the cases have been executed. The application uses SQLite by default in local development; use isolated test data and a non-production database.

## 2. Test setup and data

- Start the API using `cd backend` then `python -m uvicorn app.main:app --reload` (default `http://localhost:8000`).
- Start the UI using `cd frontend` then `npm run dev` (default `http://localhost:5173`).
- Confirm API health at `GET /api/health` and use `/docs` or an HTTP client for API cases.
- Create test accounts through registration: a patient with required profile fields, two doctors, and an administrator through the trusted local admin setup. Use unique email addresses for each run.
- Configure doctor A with a weekday schedule and doctor B with a separate schedule. Choose future dates and UTC times. Create a second patient for authorization checks.
- Keep credentials and patient information synthetic. Reset or isolate the database between runs where test cases depend on an unused time slot.

### Result recording

For each case, record **Pass**, **Fail**, or **Blocked**, the execution date, tester, actual result, and defect reference. A case passes only when the observed behavior matches its expected result. For negative cases, verify both the response and that no unauthorized or invalid state change occurred.

## 3. Functional test cases

| ID | Priority | Area | Preconditions | Steps | Expected result | Result |
|---|---|---|---|---|---|---|
| TC-001 | P1 | Health check | API is running | Send `GET /api/health` | Successful response indicates the API is healthy | Not run |
| TC-002 | P1 | Patient registration | Email is unused | Register as patient with valid name, email, password (8+ chars), age, phone, address, and blood group | Account is created with patient role; response does not expose password/hash | Not run |
| TC-003 | P1 | Patient registration validation | None | Submit registration omitting each required patient field in turn; submit invalid email and too-short password | Invalid requests are rejected with a validation response; no account is created | Not run |
| TC-004 | P1 | Duplicate registration | Patient account already exists | Register again using the same email | Request is rejected; original account remains intact | Not run |
| TC-005 | P1 | Doctor registration | Email is unused | Register as doctor with valid name, email, password, and specialty | Account is created with doctor role and specialty | Not run |
| TC-006 | P1 | Doctor registration validation | None | Register as doctor with missing or too-short specialty and with invalid credentials | Invalid request is rejected; no partial account is created | Not run |
| TC-007 | P1 | Login | Registered patient and doctor exist | Sign in with valid credentials for each role | Token and user details are returned; correct role is represented | Not run |
| TC-008 | P1 | Login failure | Registered account exists | Submit incorrect password and unknown email | Authentication is rejected without disclosing which credential was incorrect | Not run |
| TC-009 | P1 | Authenticated identity | Valid token is available | Call `GET /api/auth/me` with token, then without token | Valid token returns the signed-in user; missing/invalid token is rejected | Not run |
| TC-010 | P1 | Patient profile | Signed in as patient | Update age, phone, address, and blood group using valid values; fetch identity again | Profile is saved and returned with updated values | Not run |
| TC-011 | P1 | Patient profile validation | Signed in as patient | Submit out-of-range age, invalid blood group, short phone, or short address | Invalid profile is rejected and prior profile data is unchanged | Not run |
| TC-012 | P1 | Doctor directory | At least two active doctors exist | Call `GET /api/doctors`; search by a doctor name and by specialty; repeat in UI | Active doctors are listed; search narrows the results by name or specialty | Not run |
| TC-013 | P2 | Doctor availability view | Doctor has a configured schedule | Call `GET /api/doctors/{id}/availability` | Configured weekday and UTC start/end times are returned | Not run |
| TC-014 | P1 | Set availability | Signed in as doctor | Submit a valid weekly schedule to `PUT /api/doctors/me/availability`; fetch availability | Schedule is saved for the authenticated doctor and displayed in UI | Not run |
| TC-015 | P1 | Availability authorization | Signed in as patient or unauthenticated | Attempt to set a schedule | Request is rejected; no schedule changes | Not run |
| TC-016 | P1 | Availability validation | Signed in as doctor | Submit invalid weekday, start time after end time, duplicate weekday, and malformed time values | Invalid schedule is rejected; persisted schedule remains valid | Not run |
| TC-017 | P1 | Slot listing | Doctor schedule exists; target date is in the future | Request `GET /api/doctors/{id}/slots?date=YYYY-MM-DD` for an enabled weekday, a disabled weekday, and a past date | Enabled future date returns available 30-minute UTC slots; disabled/past date returns no bookable slots | Not run |
| TC-018 | P1 | Patient appointment request | Signed in as patient; doctor has an available slot | Book a listed slot with an optional reason | Appointment request is created in pending state with the selected doctor and time | Not run |
| TC-019 | P1 | Booking validation | Signed in as patient | Attempt booking with an unknown doctor, an unavailable time, a past time, malformed payload, and missing required fields | Each invalid request is rejected; no invalid appointment is created | Not run |
| TC-020 | P1 | Duplicate slot protection | One pending or confirmed appointment occupies a slot | Attempt to book the same doctor/time again from the same or another patient | Conflicting booking is rejected; only the original appointment remains at that slot | Not run |
| TC-021 | P1 | Appointment list scope | Patient and doctor each have appointments | Call `GET /api/appointments` as patient, then as doctor | Patient sees only their appointments; doctor sees only their own appointments | Not run |
| TC-022 | P1 | Appointment access control | Two patients and two doctors exist | Request another user's appointment by changing IDs or attempting an action | Access is rejected; other user's data and appointment state are not exposed or changed | Not run |
| TC-023 | P1 | Doctor accepts request | Pending request belongs to signed-in doctor | Call `PATCH /api/appointments/{id}/accept`; refresh appointment list | Request becomes accepted/confirmed according to API state and remains attached to the same slot | Not run |
| TC-024 | P1 | Doctor rejects request | Pending request belongs to signed-in doctor | Call `PATCH /api/appointments/{id}/reject`; refresh slot list | Request becomes rejected; slot is available again when applicable | Not run |
| TC-025 | P1 | Appointment decision authorization | Pending request belongs to another doctor | Accept or reject it as a different doctor or a patient | Request is rejected; appointment status is unchanged | Not run |
| TC-026 | P1 | Patient cancels appointment | Appointment belongs to signed-in patient and is cancellable | Call `PATCH /api/appointments/{id}/cancel` or use UI cancel action | Appointment becomes cancelled; slot is released when applicable | Not run |
| TC-027 | P1 | Cancellation authorization | Appointment belongs to another patient | Attempt to cancel it | Request is rejected; appointment remains unchanged | Not run |
| TC-028 | P1 | Patient reschedules | Appointment belongs to signed-in patient; new slot is available | Call `PATCH /api/appointments/{id}/reschedule` with new valid time and optional reason | Appointment is moved to the new slot; old slot is released | Not run |
| TC-029 | P1 | Reschedule conflict and ownership | Appointment exists | Reschedule to a taken/unavailable/past slot; repeat as another patient | Invalid or unauthorized request is rejected; original appointment stays intact | Not run |
| TC-030 | P2 | Invalid appointment transitions | Appointment is already accepted, rejected, or cancelled | Repeat an incompatible accept/reject/cancel action | Invalid state transition is rejected or safely handled; no duplicate or inconsistent state results | Not run |
| TC-031 | P1 | Admin create doctor | Signed in as admin | Call `POST /api/admin/doctors` with valid name, email, password, and specialty query | Doctor is created and appears in active doctor search | Not run |
| TC-032 | P1 | Admin list users | Signed in as admin | Call `GET /api/admin/users` | User list is returned without password hashes or other secrets | Not run |
| TC-033 | P1 | Admin deactivate user | Signed in as admin; test account exists | Deactivate the account; verify directory/login behavior | Account is marked inactive and no longer appears as an active doctor or can authenticate, as applicable | Not run |
| TC-034 | P1 | Admin authorization | Signed in as patient, doctor, or unauthenticated | Call each `/api/admin/*` endpoint | Request is rejected; no user or account state is changed | Not run |
| TC-035 | P2 | Sign out | Signed in through UI | Select sign out, then attempt to open appointments | User is signed out; protected content requires authentication | Not run |
| TC-036 | P2 | Booking UI date and slots | UI is running; signed in as patient; doctor has schedule | Open doctor booking dialog, select a future date, select a slot, submit | Available UTC slots render; request is submitted; success or API error is clearly shown | Not run |
| TC-037 | P2 | Empty states and API errors | Use a search with no matches; make API unavailable for a controlled check | Search no-match term; then load a feature while API is unavailable | Empty state is understandable; API failure does not crash the UI and gives useful feedback | Not run |
| TC-038 | P2 | Patient profile UI | Signed in as patient | Open profile, edit valid details, save, reopen | Saved values persist and required-field validation is visible | Not run |
| TC-039 | P2 | Doctor schedule UI | Signed in as doctor | Enable/disable weekdays, edit hours, save, reload | UI reflects saved schedule and prevents malformed/incomplete values | Not run |
| TC-040 | P2 | Nearby locations | UI is running; test with and without Maps API key and with location permission allowed/denied | Open nearby hospitals; grant or deny location; exercise available search/directions action | Permission is handled clearly; map features work when configured; fallback search is available without a key | Not run |

## 4. Security and data integrity cases

| ID | Priority | Area | Steps | Expected result | Result |
|---|---|---|---|---|---|
| TC-041 | P1 | Password storage | Register a synthetic account; inspect stored user record in isolated test DB | Password is stored as a one-way hash, never as plaintext | Not run |
| TC-042 | P1 | Token enforcement | Call protected patient, doctor, and admin endpoints with no token, malformed token, and expired/invalid token | Requests are rejected with an authentication error; no data changes | Not run |
| TC-043 | P1 | Role enforcement | Use valid tokens for each role against endpoints reserved for other roles | Unauthorized role is rejected consistently | Not run |
| TC-044 | P1 | Sensitive fields | Inspect auth, user-list, appointment, and error responses | Responses exclude password hashes, secret values, and unrelated private user fields | Not run |
| TC-045 | P1 | Input handling | Submit strings containing HTML/script-like text and SQL metacharacters in text inputs | Inputs are validated/stored safely; no script execution, query manipulation, or server error occurs | Not run |
| TC-046 | P1 | Cross-user data isolation | Create appointments for two patients and two doctors; query lists and attempt mutations with each identity | Each role sees and changes only records permitted to that identity | Not run |
| TC-047 | P1 | Concurrent booking integrity | Send two booking requests concurrently for the same doctor and slot | At most one request succeeds; database does not retain duplicate active bookings | Not run |

## 5. Non-functional and compatibility cases

| ID | Priority | Area | Steps | Expected result | Result |
|---|---|---|---|---|---|
| TC-048 | P2 | Basic performance | In a representative local test environment, load doctor search, slot listing, and appointment list repeatedly with a documented dataset | Requests complete within the team’s agreed response-time target; no timeout or runaway resource use | Not run |
| TC-049 | P2 | Responsive usability | Open UI at desktop, tablet, and narrow mobile viewport sizes; navigate core patient flows | Content remains readable and actionable without clipped controls or horizontal overflow | Not run |
| TC-050 | P2 | Keyboard accessibility | Navigate login, registration, search, booking, profile, and schedule controls with keyboard only | Focus order is usable, controls can be activated, and focus remains apparent | Not run |
| TC-051 | P2 | Browser compatibility | Run core UI flows in supported Chromium, Firefox, and WebKit browsers | Layout and core actions behave consistently in the supported browser matrix | Not run |
| TC-052 | P2 | Time-zone consistency | Configure a schedule and book a slot across a date boundary; inspect displayed UTC time and stored time | API schedule and slot values follow documented UTC interpretation without shifting to a wrong day/time | Not run |
| TC-053 | P2 | Persistence after restart | Create a schedule and appointment in isolated local DB; restart API and reload UI | Saved data remains consistent after restart | Not run |
| TC-054 | P2 | CORS configuration | Send browser-origin requests from configured frontend origin and an unconfigured origin | Configured origin can call the API; unconfigured origin is not granted access | Not run |

## 6. Suggested execution order

1. Verify environment and health (TC-001).
2. Create roles and test accounts (TC-002–TC-008, admin setup).
3. Configure schedules and validate slot generation (TC-012–TC-017).
4. Exercise booking lifecycle and role-scoped access (TC-018–TC-030).
5. Exercise admin, profile, UI, and location behaviors (TC-010–TC-011, TC-031–TC-040).
6. Run security, data-integrity, compatibility, and non-functional checks (TC-041–TC-054).

## 7. Coverage notes and limitations

- Endpoint names and role workflows align with the current backend routes and the project README/specification.
- Admin functionality currently covers doctor creation, user listing, and account deactivation; these cases do not assume a separate admin dashboard UI.
- Email/SMS notifications, online payments, video visits, and other items listed as future enhancements are outside current test scope.
- Performance targets and supported browser versions must be agreed by the project team before pass/fail evaluation; this document does not invent numeric service-level objectives.
- After implementation changes, review these cases against the new behavior and retain execution evidence separately (build/version, environment, actual results, and defect IDs).
