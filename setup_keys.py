import secrets, os

with open(os.open(".env", os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "w") as f:
    for key in ["APP_PASSWORD", "DB_PASSWORD", "VIEW_KEY", "INGEST_KEY"]:
        print(key, secrets.token_hex(32), sep="=", file=f)
