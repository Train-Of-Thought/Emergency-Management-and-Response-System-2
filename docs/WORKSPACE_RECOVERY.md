# EMRS Working Copy Recovery

- Source archive: `EMRS(8).zip`.
- Extracted working project: `/mnt/data/emrs_build/EMRS` in the current ChatGPT working container.
- Do not restart from the uploaded archive if a newer working checkpoint is available; the extracted working project contains additional guest SOS, guest dashboard, Dispatcher map, Personnel guest-assignment, and MFA changes.
- Never copy the source `.env` into a handoff ZIP. Preserve the user's local `.env` when replacing project files.
- Exclude `node_modules` from deliverable archives.
- Current status: guest SOS and guest tracking backend/UI, Dispatcher/Personnel guest integration, SOS responder map, staff MFA login enforcement, and unit tests are implemented in the working copy. Live PostgreSQL and browser end-to-end verification remain outstanding.
