# SIMS Budget Bank

A budgeting web app for the Society Simulations class. Students log in with the class code **SIMS** and their student ID, build a monthly budget step by step, and see a bank-style dashboard. The teacher back end manages the roster, prices, rates and paydays.

- Student site: `https://YOUR-SITE.pages.dev/`
- Teacher site: `https://YOUR-SITE.pages.dev/teacher`

## What's inside

```
public/            the website (Cloudflare serves this folder)
  index.html       student login, dashboard, budget builder, bank account
  teacher.html     teacher back end
  calc.js          all of the budget math (shared by the pages and the server)
  ui.js, app.js, teacher.js, styles.css
functions/api/     the server (Cloudflare Pages Function) that talks to the D1 database
schema.sql         database tables (optional; the app creates them automatically)
sample-students.csv  example roster file
```

## Set it up (about 10 minutes)

### 1. Put it on GitHub
1. Create a new repository on GitHub (for example `sims-budget`).
2. Upload everything in this folder, keeping the folders as they are: `public`, `functions`, `README.md`, etc. (On GitHub: **Add file → Upload files** and drag the whole contents in.)

### 2. Create the database in Cloudflare
1. In the Cloudflare dashboard go to **Storage & Databases → D1 SQL Database → Create**.
2. Name it `sims-budget-db` and create it. You don't need to make any tables, because the app creates them the first time someone logs in.

### 3. Create the Pages site
1. Go to **Workers & Pages → Create → Pages → Connect to Git** and choose your repository.
2. Build settings:
   - Framework preset: **None**
   - Build command: *(leave empty)*
   - Build output directory: **public**
3. Click **Save and Deploy**.

### 4. Connect the database and set your password
In your Pages project go to **Settings**:
1. **Bindings → Add → D1 database**. Variable name: `DB` (in capital letters). Database: `sims-budget-db`.
2. **Variables and Secrets → Add**. Type: Secret. Name: `TEACHER_PASSWORD`. Value: the password you'll use for the teacher back end.
3. Go to **Deployments** and click **Retry deployment** on the latest one so the new settings take effect.

### 5. First use
1. Open `/teacher`, log in with your password, and go to **Upload Roster**.
2. Upload a CSV with your students. Columns can be in any order. The app finds headers like `Student ID`, `First Name`, `Last Name` (or a single `Name` column such as "Lopez, Maria"), and `Period`. See `sample-students.csv`.
3. Students go to the main site, type `SIMS` and their student ID.

## How the teacher back end works

| Tab | What it does |
|---|---|
| **Students** | Class table with each student's revenue, expenses, net, bank balance and net worth. Filter by period. Click a student to see their full dashboard, deposit or charge their bank account (bonuses, surprise expenses), clear their budget, reset their bank, or remove them. **Download class report** gives you a CSV for grading. |
| **Upload Roster** | Import a CSV. Check "Replace the whole roster" for a new semester; leave it unchecked to just add or update students. You can also add a student one at a time from the Students tab. |
| **Prices & Rates** | Gas price, MPG, car loan interest and length, auto insurance (minimum and full), health insurance tiers, grocery tiers, utilities per sq ft, meal and movie prices, vet and pet food, savings interest rate, income tax, starting bank balance, and the class code. Changes apply to every student right away. |
| **Payday** | Closes out one month. For each student it adds savings interest, deposits the paycheck, pays the month's bills, and counts one car loan payment. Run it for everyone or one period. |

## How the math works (from the SIMS budget spreadsheet)

- **Income**: yearly salary and 2nd job ÷ 12, minus income tax if you set one (0% by default, like the spreadsheet).
- **Utilities**: square feet × $0.214.
- **Groceries**: per-person rate (Budget $180 / Mid $300 / Expensive $450) × family size.
- **Meals out**: times per week × $20 × family × 4 weeks + 20% tip.
- **Car payment**: a real loan payment on the car price (60 months at 4.85% by default).
- **Auto insurance**: flat monthly rate for Minimum or Full, only if you own a car.
- **Fuel**: miles per week ÷ MPG × gas price × 4.
- **Repairs**: flat monthly amount if you own a car.
- **Health insurance**: per-person tier (Low Cost $39 / Mid $120 / The Best $220) × family.
- **Movies**: trips × $25 × family. **Sports / parks**: ticket price × family.
- **Pets**: $40 vet per pet + pet food cost × 7 × pets.
- **Net worth** = money in the bank + car value (loses 15% per year) − car loan still owed.
- **Projected wealth** in 5, 10, 15 and 20 years: the current bank balance plus each month's leftover money, with savings interest added monthly. The car payment drops off once the loan is paid.

Every number above can be changed under **Prices & Rates**.
