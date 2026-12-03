"""Create the first administrator from a trusted local shell."""

import getpass

from sqlalchemy import select

from .main import Role, SessionLocal, User, hash_password


def main():
    name = input("Admin name: ").strip()
    email = input("Admin email: ").strip().lower()
    password = getpass.getpass("Password (8+ characters): ")
    if len(name) < 2 or len(password) < 8:
        raise SystemExit("Name must be at least 2 characters and password at least 8 characters.")
    with SessionLocal() as db:
        if db.scalar(select(User).where(User.email == email)):
            raise SystemExit("That email already belongs to an account.")
        db.add(User(name=name, email=email, password_hash=hash_password(password), role=Role.admin.value))
        db.commit()
    print(f"Administrator created for {email}.")


if __name__ == "__main__":
    main()
