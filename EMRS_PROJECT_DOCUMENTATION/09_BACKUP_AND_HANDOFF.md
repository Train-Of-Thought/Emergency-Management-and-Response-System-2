
# 9. BACKUP AND PROJECT HANDOFF

## 9.1 Backup Strategy

EMRS uses separate storage for source code, database backups, and sensitive configuration.

### GitHub

Store:

- Frontend source code.
- Backend source code.
- Documentation.
- Database migrations.
- Non-secret configuration examples.

### Secure Private Storage

Store:

- PostgreSQL database backups.
- Encrypted environment configuration backups.
- Necessary recovery information.
- Protected demonstration data, when required.

## 9.2 Recommended Google Drive Structure

EMRS - Project Backup/

    01 - Database Backups/

        EMRS_Database_Backup_YYYY-MM-DD.backup.enc

        RESTORE_NOTES.md

    02 - Environment Configuration/

        ENVIRONMENT_SETUP_GUIDE.md

        Encrypted Secrets Backup

    03 - Project Documentation/

        README.md

        01_PROJECT_OVERVIEW.md

        02_SYSTEM_ARCHITECTURE.md

        03_ROLES_AND_ACCESS.md

        04_CORE_WORKFLOWS.md

        05_DATABASE_OVERVIEW.md

        06_SECURITY_AND_CONFIGURATION.md

        07_INSTALLATION_AND_RECOVERY.md

        08_TESTING_AND_DEMONSTRATION.md

        09_BACKUP_AND_HANDOFF.md

    04 - Demonstration Materials/

        Screenshots

        Presentation

        Demonstration Checklist

    05 - Project Releases/

        Stable Project ZIP Files

        Release Notes

## 9.3 Database Backup Procedure

1. Open pgAdmin.
2. Select emrs_db.
3. Select Backup.
4. Choose Custom format.
5. Save the backup with a dated filename.
6. Verify that the file exists.
7. Encrypt the backup before uploading it to cloud storage.
8. Keep another copy on a separate secure drive.

## 9.4 GitHub Protection

The current .gitignore protects:

- .env files.
- node_modules.
- Log files.
- PostgreSQL backup files.
- Private identity documents.
- Local operating-system files.

Important:

.gitignore does not remove files that were already committed.

Check Git history if a sensitive file may have been committed before being ignored.

## 9.5 Recovery Principle

Maintain at least three copies of important project data:

1. GitHub source-code repository.
2. Encrypted database backup in restricted cloud storage.
3. Separate encrypted backup on an external drive.

Test database restoration periodically.

## 9.6 Project Handoff

Before transferring EMRS to another computer:

- [ ] Confirm the latest GitHub commit.
- [ ] Confirm the database backup exists.
- [ ] Confirm the backup is encrypted.
- [ ] Preserve environment secrets securely.
- [ ] Include the project documentation.
- [ ] Include installation instructions.
- [ ] Verify that the database can be restored.
- [ ] Verify that the backend can connect.
- [ ] Verify that the frontend loads.
- [ ] Test the main emergency response workflow.

## 9.7 Final Reminder

GitHub contains the committed source code.

It does not automatically contain:

- .env files.
- node_modules.
- Ignored PostgreSQL backups.
- The running PostgreSQL database.
- Private identity documents.

These must be prepared and transferred separately.
