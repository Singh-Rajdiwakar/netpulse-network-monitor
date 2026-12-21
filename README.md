# NetPulse Network Monitor

[![Live Demo](https://img.shields.io/badge/LIVE_DEMO-Click_to_Try-2ea44f?style=for-the-badge)](https://raw.githack.com/Singh-Rajdiwakar/netpulse-network-monitor/refs/heads/main/NetPulse-Mint-Preview.html)

[![Portfolio](https://img.shields.io/badge/PORTFOLIO-Visit-2563eb?style=for-the-badge)](https://www.rajdiwakar.tech/)
[![LinkedIn](https://img.shields.io/badge/LINKEDIN-Connect-0A66C2?style=for-the-badge)](https://www.linkedin.com/in/rajdiwakar-singh-b46a762b4/)
[![Email](https://img.shields.io/badge/EMAIL-Contact-D14836?style=for-the-badge)](mailto:rajdiwakar5982@gmail.com)
[![GitHub](https://img.shields.io/badge/GITHUB-Follow-181717?style=for-the-badge)](https://github.com/Singh-Rajdiwakar)

## ![Windows update](https://img.shields.io/badge/WINDOWS-UPDATE-2563eb?style=flat-square) Update the existing Windows version

If you already use NetPulse-Sow, **keep its folder unchanged** and extract this ZIP separately. Open Docker Desktop, wait for the engine, then run **Update-Windows.bat** in the newly extracted NetPulseCombined folder. The default destination is `%USERPROFILE%\Downloads\NetPulse-Sow\NetPulseCombined`. Press Enter to use that path or enter the path of the existing installation containing your .env. Confirm with **y**. Wait for the rebuild and sign in with your existing operator login. Press **Ctrl+F5** at https://127.0.0.1:8543/console.

The updater backs up the files it replaces in a `NetPulse-backup-` folder alongside the original installation. It leaves `.env`, `snmp.env`, TLS files and Docker volumes in place. **It does not back up the database**; keep separate, regular database backups. For rollback, copy the backed-up files back to the original folder and run its **Start-Windows.bat**. Use that same original folder for future starts and stops. **Avoid deleting data volumes.** The older NetPulseRail installation on port 8443 is a separate project.

## ![Features](https://img.shields.io/badge/PROJECT-HIGHLIGHTS-7c3aed?style=flat-square) What's inside

- **Unified dashboard:** Overview, Devices, Topology, Incidents and Reports share the same location and data source. Inspect a device to see its upstream, history and downstream impact. Explore large deployments with host grouping, pan and zoom.
- **Safe simulator:** The local `Preview.html` opens a 100-device training lab. Examples stay in browser storage if available and receive no probes. Use sample names and addresses; the preview has no connection to the installed database.
- **Live and simulation modes:** Switch between Live network and Simulator from the badge beside the title. Adding a device switches to Live network. **Only monitor individual addresses you are authorized to check.** Training events never enter live history.
- **Incident replay and metrics:** The 60-second training replay plays a supplied failure sequence. Downtime and incident totals are calculated from the selected time window and may differ from the reference art.

## ![Setup](https://img.shields.io/badge/GETTING-STARTED-0891b2?style=flat-square) First-time setup on Windows

1. **Extract the ZIP into a new folder** using **Extract All**. Leave the existing project and its `.env` file unchanged. The Combined app uses its own database and port `8543`.
2. In Docker Desktop, select **Linux containers** and make sure the Engine is running. Python and an internet connection are required. Double-click **Start-Windows.bat**. The first build may take a few minutes.
3. To copy the password to the clipboard, press **y** and Enter. The browser opens https://127.0.0.1:8543/console with a local self-signed certificate. **Compare the browser's SHA-256 certificate fingerprint with the one shown in the terminal. Proceed only if they match.**
4. Sign in as `operator` and paste the password with Ctrl+V. Alternatively, find it in the `VIEW_KEY` entry in this folder's `.env` file. **Clear the clipboard; do not share secrets or screenshots.**
5. The Live network is empty initially. Choose **Live network > Simulator** beside the page title to view samples. You can also open `Preview.html` from the ZIP without setup. **The Simulator does not poll devices.**

## ![Devices](https://img.shields.io/badge/ADD-YOUR_DEVICES-059669?style=flat-square) Add your router and laptop

- **Find your local addresses:** Double-click **Show-My-IPs.bat**. Under the active Wi-Fi or Ethernet connection, **Default Gateway** is your router's address and **IPv4 Address** is your laptop's address. This command only displays your PC's network details.
- Choose **Live network → Add device**. Enter the name `Home-Router`, type **Router**, location **Home**, your Default Gateway as the IP, **Independent** as the upstream, and **Ping** as the method. Check the permission box only for a device you are authorized to monitor, then click **Save device**.
- To add your laptop, enter the name `My-Laptop`, type **Laptop**, use your IPv4 Address as the IP, and select `Home-Router` as the upstream.
- Select a device on the map or in the device list to view its details, edit it, or retire it. Change the child devices' links before retiring a parent. Retired names remain reserved for history.
- View activity with the bell button. In-app alerts appear while the tab is open. Optional desktop notifications require trusted HTTPS and browser permission. For production, install your own internal certificate.
- **Understand device status:** Live checks run from the collector container. Ping may be blocked by your firewall, VPN, Docker routing, or router policy. **Down means no reply was received from the monitoring point**; check the equipment and uplink to confirm a physical failure.
- **Manage the app:** Run Docker Compose commands from this new folder. Use `docker compose stop` to stop and `docker compose start` to resume. **Preserve the database volume.** View logs with `docker compose logs app`.

## ![Monitoring](https://img.shields.io/badge/ADVANCED-MONITORING-d97706?style=flat-square) Multiple sites and SNMPv3

Each location needs authorized IP connectivity from the collector, for example an existing site VPN. **Only individually entered RFC1918 addresses ending in 1–254 are accepted.** There is one IP per inventory and one upstream per node. **No scanning, subnet discovery or device configuration.** There is no fixed device-count cap. The single collector reads batches of 48 devices, runs up to 12 checks concurrently, and saves each batch as it finishes. Inventory size, timeouts, device response times, available memory and database speed determine practical capacity. Time the full sweep on your network before adding more sites. **Sweeps of 180 seconds or longer can leave earlier observations stale.** Overlapping address spaces, redundant paths and distributed collectors are outside this build.

For a **read-only SNMPv3 profile** named `HQ`, set `HQ_AUTH` and `HQ_PRIV` in `snmp.env` using separate passphrases from your network administrator. Use Docker env-file syntax and single quotes for literal values. **Protect this file and `.env`.** After changes, run `docker compose up -d --force-recreate app`. In Add device, choose SNMPv3 and enter the device's SNMP user and `HQ` as the profile alias. It uses UDP 161, SHA-256 and AES-128 authPriv for `sysUpTime.0`. **The browser does not receive secrets.** Unreachable or silently rejected requests can time out; explicit errors become Unknown.

A full sweep of the non-empty inventory is followed by a 12-second pause. **Three consecutive missed rounds indicate Down; one successful response restores Up.** An error or a check older than 180 seconds displays Unknown. PostgreSQL stores transitions and the latest check. Open outages accrue until the next stored state change, including monitoring gaps. Editing resets a device to Unknown. A location filter limits correlation to that site's visible graph; select all locations for cross-site dependencies.

Timeline displays up to 250 recent changes. The chart counts starts and recoveries in 12 intervals. Device time sums overlapping downtime independently. Peak volume counts outages overlapping one interval, not simultaneous devices. **JSON exports include names and addresses; treat them as private.** Graph evidence uses the existing 60-second rule. The secondary logistic ranking was trained on synthetic data and is not calibrated for your network. **The app takes no action on equipment.**

## ![Deployment](https://img.shields.io/badge/FILES-DEPLOYMENT-475569?style=flat-square) Files and deployment

The new console uses console.html with locally embedded Inter and Montserrat fonts from Fontsource, Lucide UI icons and original SVG hardware illustrations. Everything needed for the console is bundled. After editing web/ sources, run `python build_ui.py` to rebuild console.html and Preview.html, then rebuild the Docker app. The script uses the Python standard library. Design.md explains the reference choices. combined.py, probe.py, monitor.sql and console_server.py provide the extension. The original service.py, main.py, ranking.py and /snapshot, /events, / and /demo remain separate. Original event ingestion uses topology.json, not the console inventory. No automatic migration. The console uses /console/data and /console/inventory. Only the combined package adds these features.

Use Docker Compose v2 with Linux containers and **keep the default loopback binding**. Local TLS expires after 90 days. For site TLS, provide `site-tls/cert.pem`, `key.pem` and `ca.pem`, readable by UID 10001; include `localhost` and `127.0.0.1` in subject alternative names. On a fresh site installation, run `python setup_keys.py` once, then `docker compose -f compose.yaml -f site.yaml up -d --build --wait` instead of `start.py`. **This is a single-operator deployment. Do not expose the local app to the public internet.** Before wider rollout, add per-user access controls, trusted HTTPS, retention, backups, audit, monitoring of the monitor itself, and site-specific capacity tests.

## ![License](https://img.shields.io/badge/LICENSE-MIT-16a34a?style=flat-square) License

Original project code is licensed under the MIT License; see [LICENSE](LICENSE). Bundled third-party assets, including Lucide icons and the Inter and Montserrat fonts, remain under their respective licenses. See `Lucide-LICENSE.txt`, `inter-LICENSE.txt` and `montserrat-LICENSE.txt`.

## ![Verification](https://img.shields.io/badge/TESTING-VERIFIED-0f766e?style=flat-square) Verification record

Tested on Linux with FastAPI, an isolated PostgreSQL database and headless Chromium. Tests covered 1,000 authenticated device additions with simulated responses, batched reads and writes, duplicate IP handling, cycle checks, outage correlation, recovery and retirement. Browser checks covered the dashboard, inventory, filters, replay, topology controls, reports and exports. We checked six layouts at widths of 360, 390, 768, 1024, 1440, 1584 and 1920 pixels. A separate loopback run used the extracted package with a temporary TLS directory and test port. It verified certificate trust, the protected console, authenticated HTML and empty inventory, and an encrypted SNMPv3 sysUpTime read against a local agent. The installer copy and backup logic was exercised against a copy of the earlier release. Docker Compose configuration was validated. The Windows batch files and full stack on Windows were not run here. Actual site capacity, connectivity, notification delivery and network access require local validation.

Run `python -m unittest` for graph tests. check_console.py and check_capacity.py require an empty disposable test DB with init.sh and monitor.sql applied, DATABASE_URL, distinct VIEW_KEY and INGEST_KEY of at least 32 characters and TEST_DISPOSABLE=yes. Never run test traffic against an operational deployment.
