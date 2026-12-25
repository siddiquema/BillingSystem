# Universal Exports – Billing (prototype)

A simple, responsive billing web app for small businesses in India. Works on phones, tablets and computers from a browser. Data is stored in Google Firebase (Firestore).

## What it does

| Module | What you can do |
|---|---|
| **Dashboard** | Billed and received this month, outstanding and overdue amounts, last 6 months chart, recent documents. |
| **Estimates** | Create an estimate, generate its number (EST/26-27/0001), share it, convert it to a bill in one click. |
| **Bills / invoices** | Line items with a **Type** dropdown: *Sale, Extra charge, Discount, Buyback (old item), Refund*. Mix them in one bill. Generate the bill number (INV/26-27/0001), record payments, see balance due. |
| **Tax (GST)** | GST rate per item and per line (0, 0.25, 3, 5, 12, 18, 28%). Auto CGST + SGST inside the state, IGST across states, or *No GST* for unregistered sellers. Prices can be GST-inclusive. Round-off to ₹1. Tax summary by rate printed on the bill. |
| **Share** | Bill preview, **Download PDF**, **Download image (PNG)**, **Share file** (phone share sheet), **WhatsApp** and **Email** links, **Print**. Amount in words (Indian style). |
| **Clients** | Name, phone, email, GSTIN, state, address. Total billed per client. |
| **Products & services** | Name, HSN/SAC code, unit, price, GST rate, active / inactive. |
| **Reports** | Pick a period (this month, last month, this / last financial year, custom). Adjustments by type, GST summary by rate, top items, sales by client, money to collect. Download bills as CSV (opens in Excel). |
| **Settings** | Business profile on every bill (name, address, GSTIN, UPI, bank details, footer note), tax defaults, number prefixes. |

Universal Exports is pre-filled as the business name. Change it in **Settings**.

---

## Setup, step by step

You only do Part 1 and Part 2 once. Part 3 is for putting the app online.

### Part 1 – Open the folder on your computer

The app is plain HTML, CSS and JavaScript. There is nothing to install to *run* it.

1. Open the folder `H:\Project\Billing system`.
2. Double-clicking `index.html` will show the screen, but Firebase needs to be set up first (Part 2) before you can sign in.

### Part 2 – Create your Firebase database (free)

1. Go to <https://console.firebase.google.com> and sign in with your Google account.
2. Click **Add project**. Name it (for example `universal-exports-billing`). Google Analytics is not needed. Click **Create project**.
3. In the left menu click **Build → Firestore Database → Create database**. Choose **Production mode** and pick the region **asia-south1 (Mumbai)**. Click **Create**.
4. In the left menu click **Build → Authentication → Get started**. Under **Sign-in method**, enable **Email/Password**.
5. Still in Authentication, open the **Users** tab → **Add user**. Enter your email and a strong password. This is the login for the billing app. Repeat for any other staff.
6. Click the **gear icon ⚙ → Project settings → Your apps → Add app → Web (`</>`)**. Give it a name and click **Register app**. You will see a block of code with `apiKey`, `projectId` and so on.
7. Copy the values into `js/firebase-config.js`, replacing the `YOUR_...` text. Keep the quotes.
8. Set the owner. In **Firestore Database → Data**, create a collection `settings`, then a document `access` with one field: `ownerUid` (string) = the **User UID** of your account (copy it from **Authentication → Users**). Only this account can read or change data.
9. Publish the security rules: in **Firestore Database → Rules**, replace the text with the contents of `firestore.rules` and click **Publish**. Do step 8 before this step, or the app cannot open your data.

### Several businesses on one login

- The sidebar's **Business** box lists every business on this login. **+ Add business** creates a new one with its own empty clients, products, bills, estimates, bill numbers, logo, banner and backup.
- Each business's data is stored separately (`businesses/{id}/...`), so one business never shows another's bills or numbers.
- The business you last opened is remembered on that device.
- On first sign-in after this update, your existing single-business data is copied into one business named by your profile. The old top-level data is left in place; check the copy, then delete the old collections in the console if you no longer need them.
- **Logo and banner:** in **Business settings → Logo and banner**. The logo appears beside the business name, the banner across the top of every bill and estimate. Pictures are shrunk to about 150 KB each.
- Businesses cannot be deleted from the app. Delete one in the Firebase console if needed.

### Part 3 – Run it

**On your own computer (quick test):**

```powershell
cd "H:\Project\Billing system"
npx --yes serve .
```

Open the address it prints (usually `http://localhost:3000`). Sign in with the Firebase user from step 5.

Without Node.js you can also use the VS Code "Live Server" extension, or Python: `python -m http.server 8080` from that folder.

**Online (so any phone can use it):** use **Firebase Hosting**, which is free and works with the same project.

```powershell
npm install -g firebase-tools
firebase login
cd "H:\Project\Billing system"
firebase init hosting     # choose "Use an existing project", public directory: .  (dot), single-page app: No
firebase deploy --only hosting
```

Firebase will print a web address such as `https://universal-exports-billing.web.app`. Open it on any phone and choose **Add to Home screen** to use it like an app.

### Part 4 – Tests (developers)

```powershell
npm test
```

This checks the GST, discount, round-off and amount-in-words logic in `tests/tax.test.mjs`.

---

## How the numbers work

- **Line amount** = quantity × rate, with a minus sign for *Discount*, *Buyback* and *Refund*.
- **Tax** is worked out on each line's taxable amount at that line's GST rate.
- **Intra-state** (seller and buyer in the same state): CGST and SGST, each half of the tax.
- **Inter-state**: IGST, the full tax.
- **Round off** (optional) brings the total to the nearest rupee and shows the difference on the bill.
- **Amount received** is recorded on the bill. Status becomes *Part paid* or *Paid* automatically.

Each bill stores the business details and the totals that were calculated when it was generated.

## Files

| Path | Purpose |
|---|---|
| `index.html` | Entry page |
| `css/styles.css` | Responsive layout, bill design, print rules |
| `js/firebase-config.js` | **Your Firebase keys (edit this)** |
| `js/app.js` | Sign-in, business switcher, menu, routing |
| `js/business.js` | Choosing and adding businesses |
| `js/lib/image.js` | Shrinks logo and banner pictures before saving |
| `js/views/*.js` | Dashboard, clients, products, documents (estimates and bills), reports, settings |
| `js/lib/tax.js` | GST and discount calculations (no browser code, tested) |
| `js/lib/format.js` | Money, dates, financial year, amount in words |
| `js/share.js` | Bill layout, PDF / PNG, WhatsApp and email links |
| `js/db.js` | Firestore reads and writes, bill numbering |
| `firestore.rules` | Who can read and write the database |

## Known limits of this prototype

- **One business, one team.** Every signed-in user sees all data. Multi-business use needs a design change.
- **Files are not attached by links.** WhatsApp and email links carry the text only. Download the PDF or image, then attach it, or use **Share file** on a phone.
- **Dates and numbers** use the Indian financial year (April to March) and Indian number formatting (₹1,23,456.00).
- **Not GST-filing software.** It does not produce GSTR-1 or e-invoices (IRN). Use the CSV and GST summary with your accountant.
- **Languages.** English only for now. The text is in the view files and can be moved to a strings file later.
- **Payments** are recorded by hand. There is no payment gateway. A clean place to add one is `js/views/documents.js` (the *Amount received* field).
- **Backups.** Firestore keeps data safely in Google's cloud. Use **Reports → Download bills (CSV)** for an extra copy.
