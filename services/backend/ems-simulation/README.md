# EMS Simulation Server

Mock and simulation service for Nexacro-based EMS APIs.

## Demo control page

Open `http://<host>:9000/ui` (`/` redirects there) for a manual demo:

- **APIs in use**: which catalog APIs the ops-workflow workflows (and ems-auth sign-in) call, how each is
  answered, calls since start; turn an API off; workflow calls the simulator does not know.
- **SSO user**: who is logged in on the simulated PC; add or delete users.
- **Items & stock**: the one item list of the simulator. stock-status stock, item-detail detail, target-stock/target-stock detail target,
  price-by-site prices, PO interlocks and the item popup are built from it with every column of the real EMS;
  prices, buyer and lead time are sample values derived from the item code.
- **Work orders**, **Purchase requests**: what the simulated EMS holds (APIs not used yet).
- **Scenarios**: turn sample scenarios on or off.
- **Faults**: make one API, or every API (`*`), slow (`delay`), fail (`error`), answer with no rows
  (`empty`) or be unavailable (`down`, HTTP 503). Kept in memory until restart.
- **Try an API**: run an API through the engine and see its datasets and XML.
- **Call log**: every call procurement-web made, with request and answer.
- **Reset to seed**: data, scenarios, faults and the SSO user back as at start.

The page uses `/admin/demo/*` (see `/docs`).

## Simulated FDM (Windchill drawings)

Behind the simulated SSO, as ops-workflow's FDM client (`opsflow.fdm`) calls the real FDM: start page
`/fdm/app/`, search `POST /fdm/drawing/search`
(JSON `drawings`, CAD rows included), detail page `/fdm/drawing/detail` with its `viewContent` link,
and the file (a PNG drawing sheet). Without the SSO cookie each answers the SSO login page.
Set `FDM_BASE_URL` to the simulator (same host as `EDMS_SSO_HOST`), `FDM_SEARCH_PATH` and
`FDM_LOGIN_PATH` as in `.env.example`. The items' `fdmUrl` opens `/fdm/drawing/qcode?qcode=` here
(`EMS_SIM_PUBLIC_URL`). About one Q-code in five has no drawing; the demo page (tab FDM drawings)
shows them and sets the number of drawings of a Q-code until restart.

## Sample scenarios captured from the real EMS

`ems-sim samples` turns real EMS answers into simulator scenarios (`catalog/scenarios/*.sample.*.yaml`),
through ops-workflow (its EMS login, allow-list and rate limits):

1. `ems-sim samples workflow` writes `ops-workflow/workflows/ems-sample-capture.yml` from `catalog/apis`:
   one call step per read API. APIs that write or count (`WRITE_APIS` in `sample_capture.py`) are left out.
   Reload workflows in ops-workflow afterwards.
2. Copy `catalog/samples/plan.example.yaml`, fill in the requests, and run
   `ems-sim samples collect <plan> --opsflow-url http://127.0.0.1:8000 --api-key <key>` (scopes
   `runs:trigger`, `runs:read`; `--dry-run` writes nothing).

Every value goes through the anonymizer before it is written (people's names, e-mails, phones, ids,
URL hosts, IPs); a scenario that still holds an e-mail, IP or foreign host is not written. Read the
files before committing them.
