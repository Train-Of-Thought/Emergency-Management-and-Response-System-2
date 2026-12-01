
# 7. INSTALLATION AND RECOVERY GUIDE

## 7.1 Required Software

Install the following on a new Windows computer:

1. Node.js
2. PostgreSQL
3. pgAdmin 4
4. Git
5. Visual Studio Code
6. Google Chrome or another modern browser
7. VS Code Live Server, if required by the current frontend setup

The original development computer used Node.js v24.21.0.

Use a compatible version.

## 7.2 Clone the Repository

Open Command Prompt or Git Bash.

Run:

git clone https://github.com/Train-Of-Thought/Emergency-Management-and-Response-System-2.git

Open the downloaded folder in Visual Studio Code.

## 7.3 Install Backend Dependencies

Open a terminal in the backend directory.

Run:

cd backend

npm install

This installs dependencies defined in package.json and the project's lockfile.

## 7.4 Configure Environment Variables

The .env file is excluded from GitHub.

Create a new .env using the original secure configuration or the project's .env.example.

Preserve required:

- Database connection settings.
- Encryption keys.
- Session secrets.
- CSRF configuration.
- Frontend origin.
- Authentication and MFA configuration.

Do not invent replacement encryption keys when restoring existing encrypted database records.

## 7.5 Restore PostgreSQL Database

1. Open pgAdmin.
2. Connect to the PostgreSQL server.
3. Create a database named emrs_db.
4. Right-click the new database.
5. Select Restore.
6. Select the protected .backup file.
7. Confirm Custom format.
8. Review ownership and role settings.
9. Start the restoration.
10. Review the restoration messages for errors.

Do not overwrite the original database.

## 7.6 Start the Backend

Open a terminal in the backend folder.

Inspect available scripts:

npm run

Use the appropriate script defined in package.json.

For example:

npm start

Or, if available:

npm run dev

Previously used backend address:

http://127.0.0.1:3000

## 7.7 Start the Frontend

Open the frontend folder in Visual Studio Code.

Use the current frontend startup method.

Previously used frontend origin:

http://127.0.0.1:5501

Make sure the backend allows the actual frontend origin.

## 7.8 Verification

Check:

- Backend starts successfully.
- Database connection succeeds.
- Frontend loads.
- Login works.
- Role-based routing works.
- Maps load.
- GPS permissions work.
- SOS reporting works.
- Dispatcher assignments work.
- Responder status updates work.

## 7.9 Multiple Computer Setup

For a shared local network deployment:

- Designate one computer as the server.
- Host PostgreSQL and the backend on that computer.
- Configure frontend API URLs to use the server's LAN IP.
- Configure CORS and firewall rules.
- Configure secure session cookies and CSRF protection.
- Use HTTPS where required for browser geolocation and secure cookies.

Do not expose PostgreSQL directly to the public internet.
