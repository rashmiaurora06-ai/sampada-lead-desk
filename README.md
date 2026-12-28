# Sampada Lead Desk AI

Prototype for the Codebasics AI PM Cohort 3 capstone, Real Estate Lead Filtering.
Sampada Developers is fictional and all data here is synthetic.

## Status
- Built: import of the five channel files, phone cleaning, merging, rules, the four screens and AI sorting.
- Real: import, merging, rules and model calls. Claude Haiku 5.5 reads each lead; low confidence goes to Claude Sonnet 5.6.
- Not built yet: the seven test cases and the accuracy script.
- Simulated: login (role switch) and sending. Nothing is sent to anyone.
- Changes such as overrides and outcomes are kept in your browser only.

## Run the app
    python3 -m http.server 8000
Open http://localhost:8000 and choose the files from sample-data.

## Demo
Click **Load demo** to load the fictional course dataset without choosing files. Saved AI answers are read from `demo-scores.json` when present.

## AI sorting
Set two environment variables in Vercel, then redeploy: `ANTHROPIC_API_KEY` and `APP_PASSCODE` (any long phrase you choose).
Sign in as Sales head, enter the passcode and read 25 leads first. It works only on the deployed link.
The model is never sent the name, phone, email or handle. Answers are cached in the browser.

## Run the check
    npm install
    node scripts/check.js

## Folders
- lib: import, merge and rules
- scripts: checks
- sample-data: the course dataset, unchanged apart from renaming its README to DATA_DICTIONARY.md
