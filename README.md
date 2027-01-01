# Sampada Lead Desk AI

Prototype for the Codebasics AI PM Cohort 3 capstone, Real Estate Lead Filtering.
Sampada Developers is fictional and all data here is synthetic.

## Status
- Built: import of the five channel files, phone cleaning, merging, rules, the four screens and AI sorting.
- Real: import, merging, rules and model calls. Claude Haiku 5.5 reads each lead; low confidence goes to Claude Sonnet 5.6.
- The seven test cases from PRD 17.5 run on the /tests.html page.
- Last live run, 1 January 2027: 7 of 7 passed, AI cost $0.033. This checks the seven scenarios only, not accuracy.
- Accuracy check (PRD 17.6): built, on the /eval.html page. Results not recorded yet.
- Simulated: login (role switch) and sending. Nothing is sent to anyone.
- Changes such as overrides and outcomes are kept in your browser only.

## Scope

Sampada's projects on sale are all in Ahmedabad, so enquiries about another city are Likely junk. Lease and rental enquiries, including office leases at Sampada Square, are out of scope for this version: they are marked Likely junk and stay in the review pile, where the sales head can restore them.

## For reviewers
Step by step instructions and the data files are on the `/guide.html` page of the deployed link.

## Run the app
    python3 -m http.server 8000
Open http://localhost:8000 and choose the files from sample-data.

## Demo
Click **Load demo** to load the fictional course dataset without choosing files. Saved AI answers are read from `demo-scores.json` when present.

## AI sorting
Set two environment variables in Vercel, then redeploy: `ANTHROPIC_API_KEY` and `APP_PASSCODE` (any long phrase you choose).
Sign in as Sales head, enter the passcode and read 25 leads first. It works only on the deployed link.
The model is never sent the name, phone, email or handle. Answers are cached in the browser.

## Test cases
Open `/tests.html` on the deployed link, enter the passcode and click **Run the seven tests**. Six use live AI calls, and the model failure case runs with the AI off.
`node scripts/tests.js` checks the code around the AI with a stand-in answer, so it does not measure the AI.

## Accuracy check
Open `/eval.html` on the deployed link, enter the passcode and click **Run the accuracy check**. It scores 100 leads and 60 messages against `evals/labels.json` and reports merge precision from 25 checked joins.
The labels were set by one person acting as sales head. An AI (Claude) reviewed them afterwards and 30 lead answers and 1 message answer changed on its advice, so they are not fully independent of AI as PRD section 11 asks. The page also scores against the answers from before that review.
`node scripts/eval-check.js` checks the scoring arithmetic with a stand-in answer.

## Run the check
    npm install
    node scripts/check.js

## Folders
- lib: import, merge and rules
- scripts: checks
- sample-data: the course dataset, unchanged apart from renaming its README to DATA_DICTIONARY.md
