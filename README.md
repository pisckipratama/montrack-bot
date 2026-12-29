# Money Tracking BOT (montrack-bot)

A Telegram bot that records income, expenses, and savings to Google Sheets. Detailed requirements are available in [docs/technical-requirements.md](docs/technical-requirements.md) (in Indonesian).

The bot understands messages written in Indonesian. Commands, sheet names, and column names are also in Indonesian and are shown here exactly as they appear in the application.

## Getting Started

### Prerequisites

- Node.js 24 or later
- A Telegram account
- A Google Cloud project with the Google Sheets API enabled

### Setup

1. **Telegram bot.** In [@BotFather](https://t.me/BotFather), run `/newbot` and save the token. Then run `/setprivacy`, select the bot, and choose **Disable** so that the bot can read group messages.
2. **Telegram group.** Create a group and add the bot. If the bot was added before you changed the privacy setting, remove it and add it again.
3. **Google Sheet.** Create an empty spreadsheet. Its ID is the part of the URL between `/d/` and `/edit`.
4. **Service account.** In the [Google Cloud Console](https://console.cloud.google.com), create a project, enable the **Google Sheets API**, create a service account, and download its JSON key to `secrets/service-account.json`. Share the spreadsheet with the service account's email address as an **Editor**.
5. **Environment variables.** Copy `.env.example` to `.env` and fill in the values. `ALLOWED_CHAT_ID` can be left empty for now.

Install the dependencies:

```bash
npm install
```

Create the required sheets:

```bash
npm run setup
```

Start the bot:

```bash
npm start
```

Send `/id` in the group, set `ALLOWED_CHAT_ID` in `.env` to the returned value, and restart the bot.

> **Security:** `.env` and `secrets/` are excluded from Git. Never share or commit their contents.

## Usage

### Recording Transactions and Assets

| Message | Result |
|---|---|
| `10.000 buat beli batagor` | Expense in the Food category |
| `kemarin bensin 50rb, parkir 2rb` | Two expenses dated yesterday |
| `parkir borma 2rb (masuk food)` | Expense with an explicitly specified category |
| `catat beli kado buat besok 50rb` | Recorded even though the message resembles a plan |
| `gajian 5jt` | Income |
| `nabung dana darurat 500rb` | Savings |
| `beli kulkas 3jt pakai tabungan` | Expense paid from savings, excluded from the monthly balance |
| `bensin 50rb pakai BNI` | Expense paid from the BNI account |
| `batagor 10rb, parkir 2rb pakai gopay` | Two expenses, both paid from GoPay |
| `gajian 5jt ke BNI` | Income deposited to the BNI account |
| `tabungan cash 3jt` | Asset: Dana Tabungan, held in Cash |
| `tabungan dana ketenangan 5jt di BSI` | Asset: Dana Ketenangan, held at BSI |
| `aset emas 6 gram harga 2.693.000` | Asset with its total value calculated by the bot |

### Commands

| Command | Description |
|---|---|
| `/ringkasan` | Show totals since the last payday, by category and funding source |
| `/transaksi` | Show the number of transactions today, with their totals and averages |
| `/transaksi 7 hari` | Show the same figures for a recent range, in days (`hari`), weeks (`minggu`), or months (`bulan`), up to 3 months back |
| `/transaksi 28` or `/transaksi 10-12` | Show the same figures for a specific date or date range; a month can be added, as in `10-12 nov` or `28/11 - 3/12` |
| `/transaksi coffee & hangout 25 des` | Show and list the transactions of one budget category; accepts the same dates and ranges as above, and defaults to today |
| `/transaksi jajan 26 des` | Same as above, using an alias: `jajan` for Coffee & Hangout, `makan` for Food, `belanja` for Groceries, `pegangan piscki` for Others |
| `/transaksi cash 28 des` | Show and list the transactions of one funding source, using a name or keyword from the `Rekening` sheet |
| `/anggaran` | Show the remaining budget for each category |
| `/anggaran food 1,5jt` | Set a category budget, effective from the current period |
| `/alokasi` | Show the salary allocation by recipient, with buttons to mark completed transfers |
| `/aset` | List assets and totals by location |
| `/bantuan` | Show usage examples |
| `/id` | Show the ID of the current chat |

`/transaksi` also shows the budget that was set, the amount used, and the amount remaining. These figures always cover the full payday-to-payday period containing the last date of the report, not just the selected dates. Without a category, they show the total expense budget. Reports for a funding source omit them, because budgets are set per category.

### Categories

Categories can be added or modified in the `Kategori` sheet. The bot selects a category by matching the comma-separated keywords in the `kata_kunci` column, so add the terms you use most often. Changes take effect within one minute.

If no keyword matches, the transaction is assigned to `Others` and the bot immediately displays the category options. Your selection is remembered for future transactions with the same description.

### Funding Sources

Bank accounts and e-wallets are listed in the `Rekening` sheet. Add rows as needed. If you omit the funding source, use the **💳 Sumber** button in the bot's reply. You can also set a default source for a category in the `rekening` column of the `Kategori` sheet.

Balance top-ups, cash withdrawals, and transfers between your own accounts are not recorded, which prevents double counting. If such a message is an actual expense, prefix it with `catat`.

### Budgets

Enter amounts in the `jumlah` column of the `Anggaran` sheet, or use the `/anggaran` command. Budgets carry over to subsequent periods until a row with a later `berlaku_mulai` (effective date) is added.

- A category can have multiple budget items with the same `berlaku_mulai`.
- `/anggaran food 1,5jt` only works for categories with a single budget item. Edit categories with multiple items directly in the sheet.
- The `rekening`, `penerima`, and `kantong` columns are optional and are used in the allocation tables.
- The `/alokasi` buttons update the `transfer_terakhir` column. The transfer status resets automatically in the next pay period.

For budgeted categories, the bot includes the remaining budget in its replies and sends warnings at 80% and 100% usage. Expenses paid from savings do not reduce the budget.

### Assets

Each asset message records the **current value**, not an increment. To update an asset, send a new message with the same name and location. To record multiple assets at once, start the message with a line containing `aset`, followed by one asset per line. Savings transactions (`nabung …`) do not change asset values.

### Dashboard

The `Ringkasan` sheet is calculated automatically.

- To view another period, enter any date within that period in cell `B3`.
- To set an asset target, enter the amount in cell `I3`.
- Do not add your own content to this sheet, as it may be overwritten.

Do not modify the `id` column in the `Transaksi` and `Aset` sheets.

### Pay Periods

Reporting periods run from one payday to the next, based on the `Gajian` sheet, which is prefilled through December 2027. If your salary arrives on a different date, update the sheet accordingly.

Add the 2028 dates once the official collective leave calendar is published. Months without an entry default to the 25th, or to the preceding Friday if the 25th falls on a weekend.

## Development

Run the test suite:

```bash
npm test
```

Run static type checking:

```bash
npm run typecheck
```

Validate the message parser against 20 sample messages, without connecting to Telegram or Google Sheets:

```bash
npm run sample-check
```

## Optional AI Integration

AI is disabled by default. To enable it, set `PAKAI_AI=ya` and provide an `ANTHROPIC_API_KEY` in `.env`. This is a paid service, and group messages will be sent to the Claude API for processing.

## Deployment

When run locally, the bot uses long polling and stops when the host shuts down. Telegram retains undelivered messages for up to 24 hours.

For Google Cloud Run, deploy the provided `Dockerfile` in webhook mode with the following configuration:

- **Environment variables:** Use the same variables as in `.env`, and add `WEBHOOK_URL` (the service URL) and `WEBHOOK_SECRET` (a random string of 16–256 characters, limited to letters, digits, `_`, and `-`). Store tokens and secrets in Secret Manager.
- **Authentication:** Leave `GOOGLE_APPLICATION_CREDENTIALS` unset. Share the spreadsheet with the service account attached to the Cloud Run service.
- **Ingress:** Allow public access so that Telegram can reach the service. Webhook requests without a valid `WEBHOOK_SECRET` are rejected.
- **Scaling:** Set the maximum number of instances to 1 to keep spreadsheet updates sequential.

> **Important:** Do not run `npm start` locally with the production bot token. Long polling removes the active webhook, and the deployed bot will stop receiving messages.
