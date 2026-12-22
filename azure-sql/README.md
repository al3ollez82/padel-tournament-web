# Azure SQL for JVT Padel Community

> **Superseded (26de).** The app moves to Azure Database for **PostgreSQL**: see `azure/` and `docs/AZURE_MIGRATION.md`. Do not use this folder.

| File | What it is |
| --- | --- |
| `01_schema.sql` | Creates every table, index, view and procedure in Azure SQL. Safe to run twice. |
| `tools/cli.mjs` | Copies the data from Supabase Postgres to Azure SQL and checks the copy. |
| `tools/test.mjs` | Tests the copy logic (needs no database server). |

## Copy the data (Phase 3 of the plan)

You need Node 20 or newer, the Supabase connection string, and a way to reach Azure SQL.
The plan turns off public access to Azure SQL, so either add your own IP under the server's Networking page for the day of the copy and remove it afterwards,
or run the tool from a machine inside the Azure network (Cloud Shell does not qualify unless it is on the VNet).

```bash
cd azure-sql/tools
npm install
# Supabase: Project Settings > Database > Connection string > URI (use the one with your database password)
export PG_URL='postgresql://postgres:<password>@db.<ref>.supabase.co:5432/postgres'
# Azure: Database > Connection strings > ADO.NET (SQL authentication)
export AZURE_SQL_CONNECTION='Server=tcp:<server>.database.windows.net,1433;Database=<db>;User ID=<user>;Password=<password>;Encrypt=true;'

node cli.mjs check            # reads Postgres only: row counts and any bad data. Nothing is written.
node cli.mjs load             # copies into EMPTY Azure tables, one transaction: all or nothing.
node cli.mjs verify           # compares both sides row by row, rebuilds every array in order, lists orphan rows.
node cli.mjs load --replace   # wipes the Azure data tables and copies again (the re-sync before cutover).
```

Each command stops with a clear message and a non-zero exit code if anything is wrong. `load` writes nothing when its pre-checks fail
(unknown column, text longer than its column, a date that is not `YYYY-MM-DD`, a time that is not `HH:MM`).
The passwords are read from environment variables so they are never saved in a file.

**What `verify` prints**
- `ok` lines: the table or array matches exactly.
- `FAIL` lines: something differs. Do not cut over.
- `warn` lines: orphan rows (for example a team that lists a player who no longer exists). The old Postgres arrays had no foreign keys, so these may already exist in the source; they were copied as they were.

## Tests

```bash
cd azure-sql/tools && npm install && node test.mjs     # 49 checks; set PGLITE if you want it to use the copy in supabase/tests
```
The test builds the real Supabase schema in an in-memory Postgres, fills it with sample data, and runs the copy and verify logic against an in-memory stand-in for Azure SQL.
It does not run T-SQL, so the first real run against Azure SQL is the true test; that is why `check` and `verify` exist.
