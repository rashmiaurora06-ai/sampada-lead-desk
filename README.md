# Sampada Sales CRM Agent

Prototype for the Codebasics AI PM Cohort 3 capstone, Real Estate Lead Filtering.
Sampada Developers is fictional and all data here is synthetic.

## Status
- Built: import of the five channel files, phone cleaning, merging, rules, the four screens and AI sorting.
- Real: import, merging, rules and model calls. Claude Haiku 5.5 reads each lead; low confidence goes to Claude Sonnet 5.6.
- The seven test cases from PRD 17.5 run on the /tests.html page.
- Last live run, 1 January 2027: 7 of 7 passed, AI cost $0.033. This checks the seven scenarios only, not accuracy.
- Accuracy check (PRD 17.6): run on 1 January 2027. Results below: six targets met, junk caught and model cost missed.
- Simulated: login (role switch) and sending. Nothing is sent to anyone.
- Changes such as overrides and outcomes are kept in your browser only.

## Scope

Sampada's projects on sale are all in Ahmedabad, so enquiries about another city are Likely junk. Lease and rental enquiries, including office leases at Sampada Square, are out of scope for this version: they are meant to be marked Likely junk and stay in the review pile, where the sales head can restore them. In the accuracy run, one English office lease message (M53) was not marked junk.

## For reviewers
Step by step instructions and the data files are on the `/guide.html` page of the deployed link.

## Run the app
    python3 -m http.server 8000
Open http://localhost:8000 and choose the files from sample-data.

## Demo
Click **Load demo** to load the fictional course dataset without choosing files. Saved AI answers are read from `demo-scores.json` when present.

## AI sorting
Set two environment variables in Vercel, then redeploy: `ANTHROPIC_API_KEY` and `APP_PASSCODE` (any long phrase you choose).
Sign in as Sales head, enter the passcode and read 5 leads first. It works only on the deployed link.
The model is never sent the name, phone, email or handle. Answers are cached in the browser.

## Test cases
Open `/tests.html` on the deployed link, enter the passcode and click **Run the seven tests**. Six use live AI calls, and the model failure case runs with the AI off.
`node scripts/tests.js` checks the code around the AI with a stand-in answer, so it does not measure the AI.

## Accuracy check
Open `/eval.html` on the deployed link, enter the passcode and click **Run the accuracy check**. It scores 100 leads and 60 messages against `evals/labels.json` and reports merge precision from 25 checked joins.
The labels were set by one person acting as sales head. An AI (Claude) reviewed them afterwards and 30 lead answers and 1 message answer changed on its advice, so they are not fully independent of AI as PRD section 11 asks. The page also scores against the answers from before that review.
`node scripts/eval-check.js` checks the scoring arithmetic with a stand-in answer.

## Accuracy results, 1 January 2027

| Measure | Target | Result | Against labels before AI review |
|---|---|---|---|
| Genuine recall | 98% or more | 100% (71 of 71) | 94.0% (47 of 50) |
| Genuine placed in Not now | 5% or less | 0% (0 of 71) | 0% (0 of 50) |
| Junk precision | 90% or more | 100% (15 of 15) | 80.0% (12 of 15) |
| Junk caught | 70% or more | **65.2% (15 of 23), missed** | 28.6% (12 of 42) |
| Language set, correct group | 90% or more | 95.0% (57 of 60) | 93.3% (56 of 60) |
| Merge precision | 99% or more | 100% (25 of 25) | 100% (25 of 25) |
| Instagram without phone, genuine recall | 98% or more | 100% (19 of 19) | 100% (13 of 13) |
| Model cost at 2,400 leads a month | $15 or less | **about $16.62, missed** | |

- Leads in the same group as the label: 91 of 100 (63 of 100 before review).
- Junk not caught: T008, T018, T032, T038, T040, T055, T066, T070. In most of these the sign is in a sales note or a short word such as broker or vendor, and the AI is told that such a word alone never makes a lead junk.
- Cost: $1.06 for 153 records read by the AI. The other 7 were decided by rules. This is well above the PRD estimate of $0.0013 per call.
- Limits: one labeller with AI review, a test set chosen to include hard cases, 40 of the 60 messages written by hand, and a merge check that does not test missed duplicates or shared family phones. The prompt was not changed after this run.

## Run the check
    npm install
    node scripts/check.js

## Folders
- lib: import, merge and rules
- scripts: checks
- sample-data: the course dataset, unchanged apart from renaming its README to DATA_DICTIONARY.md
