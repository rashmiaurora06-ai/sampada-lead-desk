# Sampada Developers Lead Dataset: Data Dictionary

**Everything here is fully synthetic.** Sampada Developers, its projects, people, phone numbers, RERA numbers and bookings are all made up. The phone numbers are random and don't belong to anyone, so never call or message them. Treat **"today" as 5 December 2026**. The data covers **5 October to 4 December 2026**.

## The developer
Sampada Developers is a mid-sized, family-run developer in Ahmedabad. It has five active projects (see `projects_and_pricing.xlsx`):
- **Sampada Skyline** (South Bopal): 2 and 3 BHK apartments, under construction. This is the main project being advertised.
- **Sampada Vatika** (Shela): 4 BHK villas, nearly complete, with a sample villa ready to see.
- **Sampada Business Hub** (Gota, SG Highway): offices and shops for sale.
- **Sampada Square** (Prahladnagar): completed offices the developer owns and leases out. It isn't advertised.
- **Sampada Aangan** (Vaishnodevi Circle): affordable 1 and 2 BHK, **launched on 20 November 2026**.
- **Sampada Residency** (Gota): completed, with 3 ready-to-move flats left.

**People:**
- Sales team: Hiral, Kunal, Mehul, Pooja and Arif.
- Sejal, the receptionist at the site office, answers the phone line.
- An outside agency runs the ads and the Instagram page.

**Site office hours** are 10 am to 7 pm, every day. The office was **closed 8 to 11 November for Diwali**.

## How the files connect
There is **no CRM and no shared ID**. The same person can turn up in several files under different spellings of their name, a different phone format, or a different number. The only common thread is the person.
- Phone numbers are written differently in each file: `p:+919825012345` (Meta), `+919825012345` (Google), `09825012345` (call log), and `98250 12345` / `+91-9825012345` / `9825012345` (the Excel sheet).
- Names come from Facebook profiles, Google accounts, typing on a form, or Instagram usernames. They rarely match exactly.
- The booking register lists buyers by their full legal name, in Gujarati style (for example, *Hardikkumar Rameshbhai Patel*). The mobile number is sometimes a family member's.

## The files

### 1. `projects_and_pricing.xlsx`: what the developer sells
- **Projects**: one row per project, with locality, status, launch and possession dates, RERA number (fictional), units, amenities and current offer.
- **Configurations & Pricing**: each configuration with carpet and super built-up area, price range in ₹ lakh (or lease rate for Sampada Square), and units available.
- **Past projects**: older, sold-out projects.

### 2. `meta_lead_ads_export.csv`: Facebook and Instagram lead ads (about 1,240 rows)
This is the raw export from Meta Ads Manager across all lead forms, newest first. The forms are instant forms, so name, phone and email are pre-filled from the person's Facebook or Instagram profile.

| Column | Meaning |
|---|---|
| id, ad_id, adset_id, campaign_id, form_id | Meta IDs (`l:`, `ag:`, `as:`, `c:`, `f:` prefixes) |
| created_time | Submission time (IST) |
| ad_name, adset_name, campaign_name, form_name | Which ad, audience, campaign and form produced the lead |
| is_organic | Always false (paid) |
| platform | `fb` or `ig` |
| which_project_are_you_interested_in? | Only on the retargeting form, which covers all projects |
| what_is_your_budget? / which_configuration_are_you_looking_for? | Multiple-choice answers. The options differ by form |
| full_name, phone_number, email | Pre-filled from the profile, and editable by the person |
| lead_status | Always `CREATED` |

### 3. `google_ads_lead_form_export.csv`: Google Ads lead forms (about 490 rows)
Leads from lead forms on Search, Performance Max and Demand Gen (YouTube, Discover, Gmail) campaigns. Columns: Lead ID, Submission time, Campaign, Campaign type, Ad group, Lead form, Full name, Phone number, Email, Project (only on multi-project forms), Budget, Configuration, Is test lead, and GCLID (Google's click ID).

### 4. `website_and_portal_inquiries.xlsx`: inquiries kept by hand (about 390 rows)
The marketing executive copies these in from website-form emails, the website chat, property portal emails and direct emails. There is one tab per month (Oct, Nov, Dec). The Dec tab has an extra **Visit Date** column that someone added. Expect mixed date formats, messy phone numbers, blank cells and a few rows pasted twice.

**Status** and **Remarks** are filled in by salespeople when they remember to. The remarks are in a mix of English, Hindi and Gujarati. **Yellow rows** were marked "hot" by a salesperson; there is no written rule for what that means.

### 5. `call_log_virtual_numbers.csv`: calls to the advertised numbers (about 480 rows)
This is the cloud-telephony log for three virtual numbers. **One number is printed on all 20 hoardings**, so the log can't tell which hoarding a caller saw. The other two numbers are the Skyline site board and a newspaper ad (October only).

| Column | Meaning |
|---|---|
| call_id | Telephony call ID |
| start_time | DD-MM-YYYY HH:MM:SS (IST) |
| caller_number | Caller's number, 0-prefixed |
| virtual_number / number_label | Which advertised number was dialled |
| status | Answered / Missed / No answer / Busy |
| ring_sec / talk_sec | Ring time and talk time in seconds |
| answered_by | Who picked up |
| ivr_input | Option pressed: 1 = Residential, 2 = Commercial, 3 = Other |
| caller_circle | Telecom circle of the caller's number |
| recording | Whether a recording exists (recordings are not included) |
| agent_notes | Notes, when someone bothered to type one |

Calls outside office hours ring out. **Nobody calls missed callers back**, and the log only records incoming calls.

### 6. `instagram_dms.json`: Instagram direct messages (about 320 conversations)
An export of the Instagram account's inbox. Each conversation has a `title` (the person's display name), `participants` (with Instagram usernames), and `messages`. **Messages are in newest-first order**, as in Instagram's own export, and `timestamp_ms` is Unix time in milliseconds.

The page sends an automatic reply. The agency answers by hand on weekdays during office hours, when it gets to them. Most people never share a phone number.

### 7. `booking_register.xlsx`: bookings (28 rows)
Every booking made in the period, from the accounts team. **Source** is what the customer told the salesperson ("FB", "Hoarding", "Walk-in" and so on), so it isn't reliable. Some buyers never appear in any lead file because they came through referrals, walk-ins or brokers.

## What is *not* here
- **No record of what happened to most leads.** Apart from the hand-kept sheet's Status column, nothing shows whether a lead was called, reached or visited.
- **No ad spend.** Assume the developer spends a few lakh rupees a month across Meta, Google and hoardings. If your analysis needs spend figures, state your assumptions.
- **No call recordings or WhatsApp chats.** Salespeople use WhatsApp on their personal phones, and none of it is captured.

You can extend this data, for example by adding outcomes, more months or other channels. Document anything you add and keep it clearly separate from what was provided.
