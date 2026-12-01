
# 6. SECURITY AND CONFIGURATION

## 6.1 Authentication

Known authentication design:

| Account Type | Authentication |
|---|---|
| Resident | Mobile Number + MPIN |
| Personnel | Password |
| Dispatcher | Password + TOTP MFA |
| Administrator | Password + TOTP MFA |
| Responder | Verify current account configuration |

## 6.2 Account Protection

The recorded account security design includes:

- Failed login attempt tracking.
- Five failed attempts triggering a five-minute lockout.
- Account status validation.
- Mobile verification.
- Session management.

## 6.3 Multi-Factor Authentication

Dispatcher and Administrator accounts use authenticator-app TOTP MFA.

Known dependencies added during development:

- otplib
- qrcode

MFA secrets are stored through the encrypted user MFA configuration.

## 6.4 Session Security

The previously recorded session configuration includes:

- PostgreSQL-backed sessions.
- Session cookie name: emrs.sid
- Session expiration controls.
- Idle and absolute session lifetime limits.
- Session destruction after applicable registration completion.

Verify the latest backend implementation before changing these settings.

## 6.5 CSRF Protection

The backend uses CSRF protection and origin validation.

Frontend and backend origin configuration must match.

Do not disable CSRF protection merely to resolve connection problems.

## 6.6 Encryption

The backend uses an encryption utility for sensitive information.

IMPORTANT:

When restoring an existing database, preserve the original encryption key.

Replacing the encryption key may make previously encrypted information unreadable.

Store encryption keys separately and securely.

## 6.7 Environment Variables

The .env file is excluded from GitHub.

The current .gitignore includes:

.env
.env.*
!.env.example

The actual environment file must be recreated or securely transferred to another computer.

Never commit:

- Database passwords.
- Encryption keys.
- Session secrets.
- MFA secrets.
- API credentials.
- Private identity documents.

## 6.8 Identity Documents

Known private identity document storage path:

backend/storage/identity-documents/

The directory is excluded from Git tracking except for its .gitkeep placeholder.

Protect uploaded identity documents through appropriate access controls and secure backups.
