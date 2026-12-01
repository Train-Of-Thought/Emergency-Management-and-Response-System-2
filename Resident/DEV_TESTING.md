# EMRS Resident Feature Testing (Local Development Only)

This guide uses a clearly marked development Resident account and reversible sample records. **Do not run these scripts on a deployed/production database.** The scripts refuse to run unless `DB_NAME=emrs_db` and `DB_HOST` is `localhost`, `127.0.0.1`, or `::1`.

## Create the test account and sample records

1. Start the backend in `EMRS/backend` with `npm start`.
2. In a separate terminal, change to `EMRS/backend` and run:

   ```cmd
   npm run dev:seed-resident
   ```
3. The script prints a generated test mobile number and the temporary MPIN (`2468`). Use only those credentials for the test account. The mobile is generated and checked for uniqueness against `users`.
4. Use Live Server to open the EMRS login page and log in with the printed credentials.
5. Open Resident Services and test the feature tiles. The separate service page is expected to use the backend APIs.


## What the sample data includes

- A resident profile explicitly marked as development test data.
- Resident-only test announcement (not exposed through the public-only announcements endpoint).
- Household with two sample members and one emergency contact.
- Two saved preparedness items.
- One clearly marked fake evacuation-center directory entry.
- One clearly marked fake assistance program and sample request.
- One Unverified hazard observation, clearly labeled as fake.


## Remove the test account and test records

When testing is finished, from `EMRS/backend` run:


```cmd
npm run dev:cleanup-resident -- --confirm
```

The cleanup is transaction-based and targets only the marked development account and records with the `[EMRS TEST DATA]` prefix. It deletes the development resident and that resident's related records; it also removes the marked fake centers/programs/announcement. If the command is not supplied with `--confirm`, it refuses to delete anything. It does not reset or recreate the database.


## Important

All records created by this script are fake and temporary. The demo center, assistance program, announcement, household, request, and hazard must never be presented as real EMRS information. The test account is local development-only and does not perform mobile SMS verification.
