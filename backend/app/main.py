from __future__ import annotations

import os
import hashlib
import hmac
import secrets
import smtplib
import ssl
from email.message import EmailMessage
from datetime import date, datetime, time, timedelta, timezone
from enum import Enum
from typing import Annotated, Literal

from fastapi import Depends, FastAPI, HTTPException, Query, status
from fastapi.middleware.cors import CORSMiddleware
from google.auth.exceptions import GoogleAuthError
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from jose import JWTError, jwt
from pydantic import BaseModel, ConfigDict, EmailStr, Field
from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, String, Time, create_engine, inspect, or_, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker


DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./hospital.db")
SECRET_KEY = os.getenv("SECRET_KEY", "development-only-change-me")
GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID", "")
FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:5173").rstrip("/")
SMTP_HOST = os.getenv("SMTP_HOST", "")
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USERNAME = os.getenv("SMTP_USERNAME", "")
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "")
SMTP_FROM = os.getenv("SMTP_FROM", SMTP_USERNAME)
SMTP_USE_TLS = os.getenv("SMTP_USE_TLS", "true").lower() == "true"
ALGORITHM = "HS256"
ACCESS_TOKEN_MINUTES = 60 * 12
engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {})
SessionLocal = sessionmaker(bind=engine, expire_on_commit=False)
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/token")
PASSWORD_HASH_ROUNDS = 600_000


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    derived = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, PASSWORD_HASH_ROUNDS)
    return f"pbkdf2_sha256${PASSWORD_HASH_ROUNDS}${salt.hex()}${derived.hex()}"


def verify_password(password: str, encoded: str) -> bool:
    try:
        scheme, rounds_text, salt_text, expected = encoded.split("$", 3)
        rounds = int(rounds_text)
        if scheme != "pbkdf2_sha256" or not 100_000 <= rounds <= 2_000_000:
            return False
        actual = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt_text), rounds).hex()
        return hmac.compare_digest(actual, expected)
    except (ValueError, TypeError):
        return False


class Base(DeclarativeBase):
    pass


class Role(str, Enum):
    patient = "patient"
    doctor = "doctor"
    admin = "admin"


BloodGroup = Literal["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]


class AppointmentStatus(str, Enum):
    requested = "requested"
    accepted = "accepted"
    rejected = "rejected"
    cancelled = "cancelled"


class User(Base):
    __tablename__ = "users"
    __table_args__ = (Index("uq_users_google_sub", "google_sub", unique=True),)
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    google_sub: Mapped[str | None] = mapped_column(String(255), nullable=True)
    role: Mapped[str] = mapped_column(String(20), default=Role.patient.value)
    specialty: Mapped[str | None] = mapped_column(String(120), nullable=True)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    verified: Mapped[bool] = mapped_column(Boolean, default=False)
    age: Mapped[int | None] = mapped_column(Integer, nullable=True)
    phone: Mapped[str | None] = mapped_column(String(32), nullable=True)
    address: Mapped[str | None] = mapped_column(String(500), nullable=True)
    blood_group: Mapped[str | None] = mapped_column(String(3), nullable=True)


class PasswordResetToken(Base):
    __tablename__ = "password_reset_tokens"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class Availability(Base):
    __tablename__ = "availability"
    id: Mapped[int] = mapped_column(primary_key=True)
    doctor_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    weekday: Mapped[int] = mapped_column(Integer)  # Monday = 0
    start_time: Mapped[time] = mapped_column(Time)
    end_time: Mapped[time] = mapped_column(Time)


class Appointment(Base):
    __tablename__ = "appointments"
    __table_args__ = (Index("uq_booked_doctor_slot", "doctor_id", "starts_at", unique=True, sqlite_where=text("status NOT IN ('cancelled','rejected')"), postgresql_where=text("status NOT IN ('cancelled','rejected')")),)
    id: Mapped[int] = mapped_column(primary_key=True)
    doctor_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    status: Mapped[str] = mapped_column(String(20), default=AppointmentStatus.requested.value)
    reason: Mapped[str | None] = mapped_column(String(500), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


Base.metadata.create_all(engine)
with engine.begin() as connection:
    user_columns = {column["name"] for column in inspect(connection).get_columns("users")}
    if "verified" not in user_columns:
        connection.execute(text("ALTER TABLE users ADD COLUMN verified BOOLEAN NOT NULL DEFAULT FALSE"))
        connection.execute(text("UPDATE users SET verified = TRUE WHERE role = 'doctor'"))
    if "age" not in user_columns:
        connection.execute(text("ALTER TABLE users ADD COLUMN age INTEGER"))
    if "phone" not in user_columns:
        connection.execute(text("ALTER TABLE users ADD COLUMN phone VARCHAR(32)"))
    if "address" not in user_columns:
        connection.execute(text("ALTER TABLE users ADD COLUMN address VARCHAR(500)"))
    if "blood_group" not in user_columns:
        connection.execute(text("ALTER TABLE users ADD COLUMN blood_group VARCHAR(3)"))
    if "google_sub" not in user_columns:
        connection.execute(text("ALTER TABLE users ADD COLUMN google_sub VARCHAR(255)"))
    appointment_indexes = {index["name"] for index in inspect(connection).get_indexes("appointments")}
    if "uq_booked_doctor_slot" in appointment_indexes:
        connection.execute(text("DROP INDEX uq_booked_doctor_slot"))
    connection.execute(text("UPDATE appointments SET status = 'accepted' WHERE status = 'booked'"))
Index("uq_users_google_sub", User.google_sub, unique=True).create(engine, checkfirst=True)
Index("uq_booked_doctor_slot", Appointment.doctor_id, Appointment.starts_at, unique=True, sqlite_where=text("status NOT IN ('cancelled','rejected')"), postgresql_where=text("status NOT IN ('cancelled','rejected')")).create(engine, checkfirst=True)


def get_db():
    with SessionLocal() as db:
        yield db


Db = Annotated[Session, Depends(get_db)]


class UserCreate(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)


class RegisterCreate(UserCreate):
    role: Literal["patient", "doctor"] = "patient"
    specialty: str | None = Field(default=None, min_length=2, max_length=120)
    age: int | None = Field(default=None, ge=0, le=120)
    phone: str | None = Field(default=None, min_length=7, max_length=32)
    address: str | None = Field(default=None, min_length=5, max_length=500)
    blood_group: BloodGroup | None = None


class GoogleSignInCreate(BaseModel):
    credential: str = Field(min_length=20, max_length=10000)


class ForgotPasswordCreate(BaseModel):
    email: EmailStr


class ResetPasswordCreate(BaseModel):
    token: str = Field(min_length=32, max_length=200)
    password: str = Field(min_length=8, max_length=128)


class PatientProfileUpdate(BaseModel):
    age: int = Field(ge=0, le=120)
    phone: str = Field(min_length=7, max_length=32)
    address: str = Field(min_length=5, max_length=500)
    blood_group: BloodGroup


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    email: EmailStr
    role: str
    specialty: str | None = None
    age: int | None = None
    phone: str | None = None
    address: str | None = None
    blood_group: str | None = None


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class AvailabilityCreate(BaseModel):
    weekday: int = Field(ge=0, le=6)
    start_time: time
    end_time: time


class AvailabilityOut(AvailabilityCreate):
    model_config = ConfigDict(from_attributes=True)
    id: int


class AppointmentCreate(BaseModel):
    doctor_id: int
    starts_at: datetime
    reason: str | None = Field(default=None, max_length=500)


class AppointmentOut(BaseModel):
    id: int
    doctor: UserOut
    patient: UserOut
    starts_at: datetime
    status: str
    reason: str | None


app = FastAPI(title="CarePoint Hospital Appointments", version="1.0.0")
app.add_middleware(CORSMiddleware, allow_origins=os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(","), allow_credentials=True, allow_methods=["*"], allow_headers=["*"])


def make_token(user: User) -> str:
    expiry = datetime.now(timezone.utc) + timedelta(minutes=ACCESS_TOKEN_MINUTES)
    return jwt.encode({"sub": str(user.id), "exp": expiry}, SECRET_KEY, algorithm=ALGORITHM)


def current_user(token: Annotated[str, Depends(oauth2_scheme)], db: Db) -> User:
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        user_id = int(payload["sub"])
    except (JWTError, KeyError, TypeError, ValueError):
        raise HTTPException(status_code=401, detail="Invalid or expired sign-in", headers={"WWW-Authenticate": "Bearer"})
    user = db.get(User, user_id)
    if not user or not user.active:
        raise HTTPException(status_code=401, detail="Account is unavailable")
    return user


CurrentUser = Annotated[User, Depends(current_user)]


def require_role(*roles: Role):
    def check(user: CurrentUser) -> User:
        if user.role not in {role.value for role in roles}:
            raise HTTPException(status_code=403, detail="You do not have permission to do this")
        return user
    return check


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.post("/api/auth/register", response_model=UserOut, status_code=201)
def register(payload: RegisterCreate, db: Db):
    email = payload.email.lower()
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(status_code=409, detail="An account with this email already exists")
    if payload.role == Role.doctor.value and not payload.specialty:
        raise HTTPException(status_code=422, detail="Please provide your medical specialty")
    if payload.role == Role.patient.value and not all((payload.age is not None, payload.phone and payload.phone.strip(), payload.address and payload.address.strip(), payload.blood_group)):
        raise HTTPException(status_code=422, detail="Age, phone number, address, and blood group are required for patient registration")
    user = User(name=payload.name.strip(), email=email, password_hash=hash_password(payload.password), role=payload.role, specialty=payload.specialty.strip() if payload.specialty else None, age=payload.age if payload.role == Role.patient.value else None, phone=payload.phone.strip() if payload.phone and payload.role == Role.patient.value else None, address=payload.address.strip() if payload.address and payload.role == Role.patient.value else None, blood_group=payload.blood_group if payload.role == Role.patient.value else None)
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="An account with this email already exists")
    db.refresh(user)
    return user


@app.post("/api/auth/token", response_model=TokenOut)
def login(form: Annotated[OAuth2PasswordRequestForm, Depends()], db: Db):
    user = db.scalar(select(User).where(User.email == form.username.lower()))
    if not user or not verify_password(form.password, user.password_hash) or not user.active:
        raise HTTPException(status_code=401, detail="Email or password is incorrect", headers={"WWW-Authenticate": "Bearer"})
    return {"access_token": make_token(user), "user": user}


@app.post("/api/auth/google", response_model=TokenOut)
def google_sign_in(payload: GoogleSignInCreate, db: Db):
    if not GOOGLE_CLIENT_ID:
        raise HTTPException(status_code=503, detail="Google sign-in is not configured")
    try:
        claims = google_id_token.verify_oauth2_token(payload.credential, google_requests.Request(), GOOGLE_CLIENT_ID)
    except (ValueError, GoogleAuthError):
        raise HTTPException(status_code=401, detail="Google sign-in could not be verified")
    email = str(claims.get("email", "")).lower()
    subject = claims.get("sub")
    name = str(claims.get("name", "")).strip()
    if not email or not subject or claims.get("email_verified") is not True or not name:
        raise HTTPException(status_code=401, detail="Google did not provide a verified account")

    user = db.scalar(select(User).where(User.email == email))
    if user:
        if user.role == Role.admin.value:
            raise HTTPException(status_code=403, detail="Administrator accounts must use password sign-in")
        if user.google_sub and user.google_sub != subject:
            raise HTTPException(status_code=409, detail="This email is linked to a different Google account")
        if not user.google_sub:
            user.google_sub = subject
    else:
        user = User(name=name[:120], email=email, password_hash=hash_password(secrets.token_urlsafe(48)), role=Role.patient.value, google_sub=subject, verified=True)
        db.add(user)

    if not user.active:
        raise HTTPException(status_code=403, detail="This account is inactive")
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="This Google account is already linked")
    db.refresh(user)
    return {"access_token": make_token(user), "user": user}


def send_password_reset_email(email: str, token: str):
    if not SMTP_HOST or not SMTP_FROM:
        raise HTTPException(status_code=503, detail="Password reset email is not configured yet")
    reset_url = f"{FRONTEND_URL}/?token={token}"
    message = EmailMessage()
    message["Subject"] = "Reset your CarePoint password"
    message["From"] = SMTP_FROM
    message["To"] = email
    message.set_content(f"Use this link to choose a new CarePoint password. It expires in 30 minutes.\n\n{reset_url}\n\nIf you did not request a reset, you can ignore this email.")
    context = ssl.create_default_context()
    if SMTP_PORT == 465:
        with smtplib.SMTP_SSL(SMTP_HOST, SMTP_PORT, context=context, timeout=15) as server:
            if SMTP_USERNAME:
                server.login(SMTP_USERNAME, SMTP_PASSWORD)
            server.send_message(message)
    else:
        with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=15) as server:
            if SMTP_USE_TLS:
                server.starttls(context=context)
            if SMTP_USERNAME:
                server.login(SMTP_USERNAME, SMTP_PASSWORD)
            server.send_message(message)


@app.post("/api/auth/forgot-password")
def forgot_password(payload: ForgotPasswordCreate, db: Db):
    email = payload.email.lower()
    user = db.scalar(select(User).where(User.email == email, User.active.is_(True)))
    if not user:
        return {"message": "If an active account uses that email, a reset link will be sent."}
    if not SMTP_HOST or not SMTP_FROM:
        raise HTTPException(status_code=503, detail="Password reset email is not configured yet")

    now = datetime.now(timezone.utc)
    recent = db.scalar(select(PasswordResetToken).where(PasswordResetToken.user_id == user.id).order_by(PasswordResetToken.created_at.desc()))
    if recent:
        last_created = recent.created_at.replace(tzinfo=timezone.utc) if recent.created_at.tzinfo is None else recent.created_at.astimezone(timezone.utc)
        if now - last_created < timedelta(minutes=1):
            return {"message": "If an active account uses that email, a reset link will be sent."}

    raw_token = secrets.token_urlsafe(40)
    token_hash = hashlib.sha256(raw_token.encode()).hexdigest()
    db.query(PasswordResetToken).filter(PasswordResetToken.user_id == user.id).delete()
    db.add(PasswordResetToken(user_id=user.id, token_hash=token_hash, expires_at=now + timedelta(minutes=30)))
    db.commit()
    try:
        send_password_reset_email(email, raw_token)
    except (OSError, smtplib.SMTPException):
        db.query(PasswordResetToken).filter(PasswordResetToken.user_id == user.id).delete()
        db.commit()
        raise HTTPException(status_code=502, detail="Could not send the reset email. Please try again later.")
    return {"message": "If an active account uses that email, a reset link will be sent."}


@app.post("/api/auth/reset-password")
def reset_password(payload: ResetPasswordCreate, db: Db):
    token_hash = hashlib.sha256(payload.token.encode()).hexdigest()
    reset = db.scalar(select(PasswordResetToken).where(PasswordResetToken.token_hash == token_hash))
    if not reset:
        raise HTTPException(status_code=400, detail="This password reset link is invalid or expired")
    expiry = reset.expires_at.replace(tzinfo=timezone.utc) if reset.expires_at.tzinfo is None else reset.expires_at.astimezone(timezone.utc)
    if expiry <= datetime.now(timezone.utc):
        db.delete(reset)
        db.commit()
        raise HTTPException(status_code=400, detail="This password reset link is invalid or expired")
    user = db.get(User, reset.user_id)
    if not user or not user.active:
        raise HTTPException(status_code=400, detail="This password reset link is invalid or expired")
    user.password_hash = hash_password(payload.password)
    db.query(PasswordResetToken).filter(PasswordResetToken.user_id == user.id).delete()
    db.commit()
    return {"message": "Password updated. You can now sign in with your new password."}


@app.get("/api/auth/me", response_model=UserOut)
def me(user: CurrentUser):
    return user


@app.put("/api/auth/me/profile", response_model=UserOut)
def update_patient_profile(payload: PatientProfileUpdate, user: CurrentUser, db: Db):
    if user.role != Role.patient.value:
        raise HTTPException(status_code=403, detail="Only patient accounts have patient contact details")
    if not payload.phone.strip() or not payload.address.strip():
        raise HTTPException(status_code=422, detail="Phone number and address cannot be blank")
    user.age = payload.age
    user.phone = payload.phone.strip()
    user.address = payload.address.strip()
    user.blood_group = payload.blood_group
    db.commit()
    db.refresh(user)
    return user


@app.get("/api/doctors", response_model=list[UserOut])
def doctors(db: Db, search: str | None = None):
    query = select(User).where(User.role == Role.doctor.value, User.active.is_(True))
    if search:
        term = f"%{search.strip()}%"
        query = query.where(or_(User.name.ilike(term), User.specialty.ilike(term)))
    return db.scalars(query.order_by(User.name)).all()


@app.get("/api/doctors/{doctor_id}/availability", response_model=list[AvailabilityOut])
def doctor_availability(doctor_id: int, db: Db):
    doctor = db.get(User, doctor_id)
    if not doctor or doctor.role != Role.doctor.value:
        raise HTTPException(status_code=404, detail="Doctor not found")
    return db.scalars(select(Availability).where(Availability.doctor_id == doctor_id).order_by(Availability.weekday, Availability.start_time)).all()


@app.get("/api/doctors/{doctor_id}/slots", response_model=list[str])
def available_slots(doctor_id: int, target_date: Annotated[date, Query(alias="date")], db: Db):
    doctor = db.get(User, doctor_id)
    if not doctor or doctor.role != Role.doctor.value or not doctor.active:
        raise HTTPException(status_code=404, detail="Doctor not found")
    shifts = db.scalars(select(Availability).where(Availability.doctor_id == doctor_id, Availability.weekday == target_date.weekday()).order_by(Availability.start_time)).all()
    day_start = datetime.combine(target_date, time.min, tzinfo=timezone.utc)
    day_end = day_start + timedelta(days=1)
    occupied = db.scalars(select(Appointment.starts_at).where(Appointment.doctor_id == doctor_id, Appointment.starts_at >= day_start, Appointment.starts_at < day_end, Appointment.status.not_in([AppointmentStatus.cancelled.value, AppointmentStatus.rejected.value]))).all()
    occupied_slots = {value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc) for value in occupied}
    now = datetime.now(timezone.utc)
    slots: list[str] = []
    for shift in shifts:
        slot = datetime.combine(target_date, shift.start_time, tzinfo=timezone.utc)
        end = datetime.combine(target_date, shift.end_time, tzinfo=timezone.utc)
        while slot + timedelta(minutes=30) <= end:
            if slot > now and slot not in occupied_slots:
                slots.append(slot.isoformat().replace("+00:00", "Z"))
            slot += timedelta(minutes=30)
    return slots


@app.put("/api/doctors/me/availability", response_model=list[AvailabilityOut])
def set_availability(payload: list[AvailabilityCreate], db: Db, user: Annotated[User, Depends(require_role(Role.doctor))]):
    for item in payload:
        if item.end_time <= item.start_time:
            raise HTTPException(status_code=422, detail="Availability end must be after start")
    db.query(Availability).filter(Availability.doctor_id == user.id).delete()
    db.add_all([Availability(doctor_id=user.id, **item.model_dump()) for item in payload])
    db.commit()
    return db.scalars(select(Availability).where(Availability.doctor_id == user.id).order_by(Availability.weekday, Availability.start_time)).all()


def validate_slot(db: Session, doctor_id: int, starts_at: datetime, exclude_appointment_id: int | None = None):
    if starts_at.tzinfo is None:
        raise HTTPException(status_code=422, detail="Appointment time must include a timezone")
    starts_at = starts_at.astimezone(timezone.utc)
    local = starts_at  # Weekly availability is stored and evaluated in UTC.
    if starts_at <= datetime.now(timezone.utc) or local.minute not in (0, 30) or local.second or local.microsecond:
        raise HTTPException(status_code=422, detail="Choose a future 30-minute appointment slot")
    doctor = db.get(User, doctor_id)
    if not doctor or doctor.role != Role.doctor.value or not doctor.active:
        raise HTTPException(status_code=404, detail="Doctor not found")
    shift = db.scalar(select(Availability).where(Availability.doctor_id == doctor_id, Availability.weekday == local.weekday(), Availability.start_time <= local.time().replace(tzinfo=None), Availability.end_time >= (local + timedelta(minutes=30)).time().replace(tzinfo=None)))
    if not shift:
        raise HTTPException(status_code=409, detail="This doctor is not available at that time")
    query = select(Appointment).where(Appointment.doctor_id == doctor_id, Appointment.starts_at == starts_at)
    if exclude_appointment_id is not None:
        query = query.where(Appointment.id != exclude_appointment_id)
    query = query.where(Appointment.status.not_in([AppointmentStatus.cancelled.value, AppointmentStatus.rejected.value]))
    conflict = db.scalar(query)
    if conflict:
        raise HTTPException(status_code=409, detail="This appointment slot already has a request")
    return starts_at, doctor


def appointment_view(db: Session, appointment: Appointment):
    return {"id": appointment.id, "doctor": db.get(User, appointment.doctor_id), "patient": db.get(User, appointment.patient_id), "starts_at": appointment.starts_at, "status": appointment.status, "reason": appointment.reason}


@app.get("/api/appointments", response_model=list[AppointmentOut])
def list_appointments(db: Db, user: CurrentUser):
    query = select(Appointment).order_by(Appointment.starts_at)
    if user.role == Role.patient.value:
        query = query.where(Appointment.patient_id == user.id)
    elif user.role == Role.doctor.value:
        query = query.where(Appointment.doctor_id == user.id)
    return [appointment_view(db, appointment) for appointment in db.scalars(query).all()]


@app.post("/api/appointments", response_model=AppointmentOut, status_code=201)
def book_appointment(payload: AppointmentCreate, db: Db, user: Annotated[User, Depends(require_role(Role.patient))]):
    starts_at, _ = validate_slot(db, payload.doctor_id, payload.starts_at)
    appointment = Appointment(doctor_id=payload.doctor_id, patient_id=user.id, starts_at=starts_at, reason=payload.reason, status=AppointmentStatus.requested.value)
    db.add(appointment)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="This appointment slot already has a request")
    db.refresh(appointment)
    return appointment_view(db, appointment)


@app.patch("/api/appointments/{appointment_id}/reschedule", response_model=AppointmentOut)
def reschedule(appointment_id: int, payload: AppointmentCreate, db: Db, user: CurrentUser):
    appointment = db.get(Appointment, appointment_id)
    if not appointment or (user.role != Role.admin.value and user.id not in (appointment.patient_id, appointment.doctor_id)):
        raise HTTPException(status_code=404, detail="Appointment not found")
    if user.role == Role.doctor.value and appointment.doctor_id != user.id:
        raise HTTPException(status_code=403, detail="You can only manage your own appointments")
    if appointment.status not in (AppointmentStatus.requested.value, AppointmentStatus.accepted.value):
        raise HTTPException(status_code=409, detail="This appointment can no longer be rescheduled")
    doctor_id = payload.doctor_id
    if user.role != Role.admin.value and doctor_id != appointment.doctor_id:
        raise HTTPException(status_code=403, detail="Changing the doctor requires an administrator")
    if user.role == Role.doctor.value and doctor_id != user.id:
        raise HTTPException(status_code=403, detail="You can only manage your own appointments")
    starts_at, _ = validate_slot(db, doctor_id, payload.starts_at, exclude_appointment_id=appointment.id)
    appointment.doctor_id, appointment.starts_at = doctor_id, starts_at
    appointment.reason = payload.reason
    if user.role == Role.patient.value:
        appointment.status = AppointmentStatus.requested.value
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="This appointment slot already has a request")
    db.refresh(appointment)
    return appointment_view(db, appointment)


@app.patch("/api/appointments/{appointment_id}/cancel", response_model=AppointmentOut)
def cancel(appointment_id: int, db: Db, user: CurrentUser):
    appointment = db.get(Appointment, appointment_id)
    if not appointment or (user.role != Role.admin.value and user.id not in (appointment.patient_id, appointment.doctor_id)):
        raise HTTPException(status_code=404, detail="Appointment not found")
    if user.role == Role.doctor.value and appointment.doctor_id != user.id:
        raise HTTPException(status_code=403, detail="You can only manage your own appointments")
    if appointment.status not in (AppointmentStatus.requested.value, AppointmentStatus.accepted.value):
        raise HTTPException(status_code=409, detail="This appointment can no longer be cancelled")
    appointment.status = AppointmentStatus.cancelled.value
    db.commit()
    db.refresh(appointment)
    return appointment_view(db, appointment)


@app.patch("/api/appointments/{appointment_id}/accept", response_model=AppointmentOut)
def accept_appointment(appointment_id: int, db: Db, doctor: Annotated[User, Depends(require_role(Role.doctor))]):
    appointment = db.get(Appointment, appointment_id)
    if not appointment or appointment.doctor_id != doctor.id:
        raise HTTPException(status_code=404, detail="Appointment request not found")
    if appointment.status != AppointmentStatus.requested.value:
        raise HTTPException(status_code=409, detail="Only pending requests can be accepted")
    appointment.status = AppointmentStatus.accepted.value
    db.commit()
    db.refresh(appointment)
    return appointment_view(db, appointment)


@app.patch("/api/appointments/{appointment_id}/reject", response_model=AppointmentOut)
def reject_appointment(appointment_id: int, db: Db, doctor: Annotated[User, Depends(require_role(Role.doctor))]):
    appointment = db.get(Appointment, appointment_id)
    if not appointment or appointment.doctor_id != doctor.id:
        raise HTTPException(status_code=404, detail="Appointment request not found")
    if appointment.status != AppointmentStatus.requested.value:
        raise HTTPException(status_code=409, detail="Only pending requests can be rejected")
    appointment.status = AppointmentStatus.rejected.value
    db.commit()
    db.refresh(appointment)
    return appointment_view(db, appointment)


@app.post("/api/admin/doctors", response_model=UserOut, status_code=201)
def create_doctor(payload: UserCreate, specialty: Annotated[str, Query(min_length=2)], db: Db, admin: Annotated[User, Depends(require_role(Role.admin))]):
    user = User(name=payload.name.strip(), email=payload.email.lower(), password_hash=hash_password(payload.password), role=Role.doctor.value, specialty=specialty, verified=True)
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="An account with this email already exists")
    db.refresh(user)
    return user


@app.get("/api/admin/users", response_model=list[UserOut])
def admin_users(db: Db, admin: Annotated[User, Depends(require_role(Role.admin))]):
    return db.scalars(select(User).order_by(User.role, User.name)).all()


@app.patch("/api/admin/users/{user_id}/deactivate", response_model=UserOut)
def deactivate_user(user_id: int, db: Db, admin: Annotated[User, Depends(require_role(Role.admin))]):
    target = db.get(User, user_id)
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    if target.id == admin.id:
        raise HTTPException(status_code=400, detail="You cannot deactivate your own account")
    target.active = False
    db.commit()
    db.refresh(target)
    return target
