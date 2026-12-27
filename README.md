# Sampada Lead Desk AI

Prototype for the Codebasics AI PM Cohort 3 capstone, Real Estate Lead Filtering.
Sampada Developers is fictional and all data here is synthetic.

## Status
- Built: import of the five channel files, phone cleaning, merging, rules, and the four screens.
- Not built yet: model sorting, deployment, the seven test cases.
- Simulated: login (role switch) and sending. Nothing is sent to anyone.
- Changes such as overrides and outcomes are kept in your browser only.

## Run the app
    python3 -m http.server 8000
Open http://localhost:8000 and choose the files from sample-data.

## Run the check
    npm install
    node scripts/check.js

## Folders
- lib: import, merge and rules
- scripts: checks
- sample-data: the course dataset, unchanged apart from renaming its README to DATA_DICTIONARY.md
