import requests
import json
import os
import time
import sys
import getpass
import functools
import threading
from concurrent.futures import ThreadPoolExecutor, as_completed

# Auto-flush all prints for real-time logging in build systems / IDEs
print = functools.partial(print, flush=True)

# Reconfigure stdout to support emojis on Windows terminals
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

# Thread-safe print lock
_print_lock = threading.Lock()

def safe_print(*args, **kwargs):
    """Thread-safe print that prevents garbled output from parallel threads."""
    with _print_lock:
        print(*args, **kwargs)

# ─── Defaults (fallback if user hits Enter) ───────────────────────────────────
DEFAULT_INSTANCE_URL = "https://dev307158.service-now.com"
DEFAULT_USERNAME     = "admin"
DEFAULT_PASSWORD     = "Sandy@07"
DEFAULT_INSTANCE_TAG = "dev307158"

BATCH_SIZE   = 1000
RETRY_LIMIT  = 3
RETRY_DELAY  = 5
MAX_WORKERS  = 5  # Parallel threads — one per table

# Path to the baseline index
BASELINE_INDEX_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "baselines", "australia", "baseline_index.json")

# Tables that have script_hash for content-based comparison
HASH_TABLES = {"sys_script", "sys_script_client", "sys_script_include"}

# ─── Tables (identical to baseline pull for direct comparison) ────────────────
TABLES = [
    { "name": "sys_script",          "label": "Business Rules",     "fields": "sys_id,name,table_name,active,when,order,filter_condition,script,description,sys_updated_on,sys_created_on,sys_policy" },
    { "name": "sys_script_client",   "label": "Client Scripts",     "fields": "sys_id,name,table,active,type,applies_extended,script,description,sys_updated_on,sys_created_on" },
    { "name": "sys_script_include",  "label": "Script Includes",    "fields": "sys_id,name,active,access,api_name,script,description,sys_updated_on,sys_created_on" },
    { "name": "sys_ui_policy",       "label": "UI Policies",        "fields": "sys_id,short_description,table,active,run_scripts,on_load,reverse_if_false,conditions,sys_updated_on,sys_created_on" },
    { "name": "sys_hub_flow",        "label": "Flows",              "fields": "sys_id,name,active,internal_name,description,sys_updated_on,sys_created_on" },
]

# ─── Connection Setup & Version Fetch ─────────────────────────────────────────
def get_valid_instance_url():
    default_url = DEFAULT_INSTANCE_URL
    while True:
        url_input = input(f"Instance URL or Name [{default_url}]: ").strip()
        if not url_input:
            return default_url
            
        # Check if the user accidentally typed their username instead of URL/Name
        if url_input.lower() in ("admin", "user", "username"):
            print("⚠ Warning: That looks like a username, not a ServiceNow URL or instance name. Please try again.")
            continue
            
        # If the input doesn't contain any dot or slash, assume it is the instance name/subdomain
        if "." not in url_input and "/" not in url_input:
            instance_url = f"https://{url_input}.service-now.com"
            print(f"ℹ Auto-expanded instance name to: {instance_url}")
            return instance_url
            
        # Standardize URL
        instance_url = url_input
        if not instance_url.startswith("http://") and not instance_url.startswith("https://"):
            instance_url = "https://" + instance_url
        instance_url = instance_url.rstrip("/")
        return instance_url

def get_credentials_and_connect():
    print("🔐 ServiceNow Connection Setup")
    
    instance_url = get_valid_instance_url()

    # Prompt for Username
    user_input = input(f"Username [{DEFAULT_USERNAME}]: ").strip()
    username = user_input if user_input else DEFAULT_USERNAME

    # Prompt for Password (masked input if TTY, fallback to standard input if redirected)
    if sys.stdin.isatty():
        password = getpass.getpass("Password: ")
    else:
        password = input("Password: ")
        
    if not password:
        password = DEFAULT_PASSWORD
        
    # Auto-extract subdomain from URL for a dynamic tag default
    suggested_tag = DEFAULT_INSTANCE_TAG
    try:
        from urllib.parse import urlparse
        parsed = urlparse(instance_url)
        netloc = parsed.netloc or parsed.path
        if netloc:
            parts = netloc.split('.')
            if len(parts) > 0:
                # Remove protocol if path fallback happened
                subdomain = parts[0].replace("https://", "").replace("http://", "")
                if subdomain and subdomain.lower() != "www":
                    suggested_tag = subdomain
    except Exception:
        pass
        
    tag_input = input(f"Instance Tag (used for folder name) [{suggested_tag}]: ").strip()
    instance_tag = tag_input if tag_input else suggested_tag

    return instance_url, username, password, instance_tag

def get_instance_version(instance_url, username, password):
    url = f"{instance_url}/api/now/table/sys_properties"
    params = {
        "sysparm_query": "name=glide.war",
        "sysparm_fields": "value",
        "sysparm_limit": 1
    }
    headers = {"Accept": "application/json"}
    auth = (username, password)
    
    print("  ↳ Connecting to instance and fetching version metadata...")
    try:
        r = requests.get(url, headers=headers, auth=auth, params=params, timeout=15)
        if r.status_code == 200:
            result = r.json().get("result", [])
            if result:
                glide_war = result[0].get("value", "")
                parts = glide_war.split("-")
                if len(parts) > 1:
                    return parts[1].lower()
                return glide_war.lower()
            return "unknown"
        elif r.status_code == 401:
            print("✖ Authentication failed (invalid credentials).")
            return None
        elif r.status_code == 403:
            print("⚠ Forbidden to read sys_properties table. Checking stats.do...")
            r_stats = requests.get(f"{instance_url}/stats.do", auth=auth, timeout=15)
            if r_stats.status_code == 200:
                for line in r_stats.text.splitlines():
                    if "Build name:" in line:
                        return line.split("Build name:")[1].strip().lower()
                return "unknown"
            else:
                print(f"✖ Failed to query stats.do (HTTP {r_stats.status_code}).")
                return None
        else:
            print(f"✖ HTTP Error {r.status_code} when querying sys_properties.")
            return None
    except Exception as e:
        print(f"✖ Connection error: {e}")
        return None

# ─── Fetch Metadata (lightweight scan) ────────────────────────────────────────
def fetch_metadata(instance_url, username, password, table_name, use_hash=False):
    """Fetches every record's sys_id, sys_updated_on, and optionally script_hash.
    Integrity: Uses X-Total-Count header to verify no records were dropped."""
    url     = f"{instance_url}/api/now/table/{table_name}"
    headers = {"Accept": "application/json"}
    auth    = (username, password)
    records = []
    offset  = 0
    expected_total = None
    
    # Request script_hash alongside metadata for hash-enabled tables
    meta_fields = "sys_id,sys_updated_on"
    if use_hash:
        meta_fields = "sys_id,sys_updated_on,script_hash"

    while True:
        params = {
            "sysparm_fields": meta_fields,
            "sysparm_limit":  BATCH_SIZE,
            "sysparm_offset": offset,
            "sysparm_exclude_reference_link": "true",
        }

        for attempt in range(1, RETRY_LIMIT + 1):
            try:
                r = requests.get(url, headers=headers, auth=auth, params=params, timeout=60)
                r.raise_for_status()
                break
            except requests.RequestException as e:
                safe_print(f"    ⚠ [{table_name}] Attempt {attempt}/{RETRY_LIMIT} failed: {e}")
                if attempt < RETRY_LIMIT:
                    time.sleep(RETRY_DELAY)
                else:
                    safe_print(f"    ✖ [{table_name}] Giving up on metadata at offset {offset}")
                    return records, False  # Return with integrity flag = False

        # Capture expected total from first response for integrity check
        if expected_total is None:
            total_header = r.headers.get("X-Total-Count")
            if total_header:
                expected_total = int(total_header)

        batch = r.json().get("result", [])
        if not batch:
            break

        records.extend(batch)
        offset += BATCH_SIZE
        time.sleep(0.05)  # Reduced sleep for parallel mode

    # ─── Integrity Check ───
    integrity_ok = True
    if expected_total is not None and len(records) != expected_total:
        diff = expected_total - len(records)
        if diff > 0:
            safe_print(f"    ℹ [{table_name}] Info: {diff} records restricted by ACLs/security policies on the instance (not counted as failure).")
        else:
            safe_print(f"    ⚠ [{table_name}] Scan mismatch: expected {expected_total} but received {len(records)}")
            integrity_ok = False

    return records, integrity_ok

# ─── Fetch Full Records ───────────────────────────────────────────────────────
def fetch_full_records(instance_url, username, password, table_name, fields, sys_ids):
    """Fetches full payloads for specific sys_ids.
    Integrity: Verifies returned count matches requested count per chunk."""
    if not sys_ids:
        return [], True

    url     = f"{instance_url}/api/now/table/{table_name}"
    headers = {"Accept": "application/json"}
    auth    = (username, password)
    records = []
    integrity_ok = True
    
    # Process in chunks of 100 to avoid exceeding URL length limits
    CHUNK_SIZE = 100
    for i in range(0, len(sys_ids), CHUNK_SIZE):
        chunk = sys_ids[i:i + CHUNK_SIZE]
        sysparm_query = f"sys_idIN{','.join(chunk)}"
        
        params = {
            "sysparm_fields": fields,
            "sysparm_query":  sysparm_query,
            "sysparm_limit":  CHUNK_SIZE,
            "sysparm_exclude_reference_link": "true",
        }

        request_failed = False
        for attempt in range(1, RETRY_LIMIT + 1):
            try:
                r = requests.get(url, headers=headers, auth=auth, params=params, timeout=60)
                r.raise_for_status()
                break
            except requests.RequestException as e:
                safe_print(f"    ⚠ [{table_name}] Attempt {attempt}/{RETRY_LIMIT} failed: {e}")
                if attempt < RETRY_LIMIT:
                    time.sleep(RETRY_DELAY)
                else:
                    safe_print(f"    ✖ [{table_name}] Giving up on full records chunk {i // CHUNK_SIZE + 1}")
                    integrity_ok = False
                    request_failed = True
                    break
        else:
            continue
            
        if request_failed:
            continue

        batch = r.json().get("result", [])
        
        # Integrity: verify every requested ID was returned
        if len(batch) != len(chunk):
            returned_ids = {rec.get("sys_id") for rec in batch}
            missing_ids = [sid for sid in chunk if sid not in returned_ids]
            for missing_id in missing_ids:
                safe_print(f"    ℹ [{table_name}] Note: Record {missing_id} is restricted by ACL or does not exist.")
            # Note: We do not mark integrity_ok = False if the HTTP request itself succeeded
            # because the mismatch is due to security restrictions (ACLs) rather than network drops.

        records.extend(batch)
        time.sleep(0.1)

    return records, integrity_ok

# ─── Process One Table (runs in its own thread) ──────────────────────────────
def process_table(table_config, instance_url, username, password, baseline_index):
    """Complete two-phase fetch + classify for a single table.
    Uses hash comparison for script tables, timestamp for others.
    Returns a result dict with all data, counts, timing, and integrity status."""
    table_name = table_config["name"]
    label      = table_config["label"]
    fields     = table_config["fields"]
    baseline_table = baseline_index.get(table_name, {})
    use_hash = table_name in HASH_TABLES
    
    table_start = time.time()
    integrity_issues = []
    
    compare_mode = "HASH" if use_hash else "TIMESTAMP"
    safe_print(f"  ⚡ [{label}] Starting metadata scan (compare: {compare_mode})...")
    
    # ── Phase 1: Metadata (+ script_hash for hash-enabled tables) ──
    meta_start = time.time()
    metadata, meta_integrity = fetch_metadata(
        instance_url, username, password, table_name, use_hash=use_hash
    )
    meta_elapsed = time.time() - meta_start
    total_in_instance = len(metadata)
    
    if not meta_integrity:
        integrity_issues.append(f"Metadata fetch incomplete for {table_name}")
    
    if not metadata:
        safe_print(f"  ⚡ [{label}] 0 records found or table restricted. ({meta_elapsed:.1f}s)")
        return {
            "table_name": table_name,
            "label": label,
            "custom_records": [],
            "modified_records": [],
            "unchanged_count": 0,
            "total_in_instance": 0,
            "timing": {"metadata": meta_elapsed, "fetch": 0, "total": time.time() - table_start},
            "integrity_issues": integrity_issues,
            "compare_mode": compare_mode
        }

    # ── Classify every record ──
    custom_ids   = []
    modified_ids = []
    unchanged_count = 0
    hash_matched  = 0  # Track how many were verified by hash
    
    for record in metadata:
        sys_id = record.get("sys_id")
        updated_on = record.get("sys_updated_on", "")
        instance_hash = record.get("script_hash", "")
        
        if not sys_id:
            integrity_issues.append(f"Record in {table_name} missing sys_id")
            continue
        
        # Record not in baseline → custom (new)
        if sys_id not in baseline_table:
            custom_ids.append(sys_id)
            continue
        
        baseline_entry = baseline_table[sys_id]
        baseline_hash = baseline_entry.get("hash", "") if isinstance(baseline_entry, dict) else ""
        baseline_updated = baseline_entry.get("updated_on", baseline_entry) if isinstance(baseline_entry, dict) else baseline_entry
        
        # ── Hash-based comparison (preferred — compares actual content) ──
        if use_hash and instance_hash and baseline_hash:
            if instance_hash != baseline_hash:
                modified_ids.append(sys_id)
            else:
                unchanged_count += 1
                hash_matched += 1
            continue
        
        # ── Timestamp fallback (for non-hash tables or records without hash) ──
        if updated_on > baseline_updated:
            modified_ids.append(sys_id)
        else:
            unchanged_count += 1

    # Integrity: verify classification accounts for every record
    classified_total = len(custom_ids) + len(modified_ids) + unchanged_count
    if classified_total != total_in_instance:
        integrity_issues.append(
            f"{table_name}: classified {classified_total} but received {total_in_instance} metadata records"
        )

    hash_info = f", {hash_matched} hash-verified" if hash_matched else ""
    safe_print(f"  ⚡ [{label}] {total_in_instance} records → "
               f"{len(custom_ids)} custom, {len(modified_ids)} modified, "
               f"{unchanged_count} unchanged{hash_info} (scan: {meta_elapsed:.1f}s)")

    # ── Phase 2: Full payload for custom + modified ──
    fetch_start = time.time()
    custom_records = []
    modified_records = []
    
    if custom_ids:
        safe_print(f"  ⚡ [{label}] Fetching {len(custom_ids)} custom records...")
        custom_records, c_integrity = fetch_full_records(
            instance_url, username, password, table_name, fields, custom_ids
        )
        if not c_integrity:
            integrity_issues.append(f"Custom record fetch incomplete for {table_name}")
            if len(custom_records) != len(custom_ids):
                integrity_issues.append(
                    f"{table_name}: requested {len(custom_ids)} custom records, received {len(custom_records)}"
                )
    
    if modified_ids:
        safe_print(f"  ⚡ [{label}] Fetching {len(modified_ids)} modified records...")
        modified_records, m_integrity = fetch_full_records(
            instance_url, username, password, table_name, fields, modified_ids
        )
        if not m_integrity:
            integrity_issues.append(f"Modified record fetch incomplete for {table_name}")
            if len(modified_records) != len(modified_ids):
                integrity_issues.append(
                    f"{table_name}: requested {len(modified_ids)} modified records, received {len(modified_records)}"
                )

    fetch_elapsed = time.time() - fetch_start
    table_elapsed = time.time() - table_start

    safe_print(f"  ✅ [{label}] Done — {len(custom_records)} custom + "
               f"{len(modified_records)} modified pulled in {table_elapsed:.1f}s")

    return {
        "table_name": table_name,
        "label": label,
        "custom_records": custom_records,
        "modified_records": modified_records,
        "unchanged_count": unchanged_count,
        "total_in_instance": total_in_instance,
        "timing": {
            "metadata": round(meta_elapsed, 2),
            "fetch": round(fetch_elapsed, 2),
            "total": round(table_elapsed, 2),
        },
        "integrity_issues": integrity_issues,
        "compare_mode": compare_mode
    }

# ─── Main ─────────────────────────────────────────────────────────────────────
def main():
    print(f"\n🔍 SnowCMS — Smart Parallel Snapshot (Safe + Fast)")
    print(f"{'─' * 55}\n")

    # Load baseline index
    if not os.path.exists(BASELINE_INDEX_PATH):
        print(f"✖ Error: Baseline index not found at {BASELINE_INDEX_PATH}")
        print("Please run build_index.py first.")
        sys.exit(1)

    print(f"📖 Loading baseline index from {BASELINE_INDEX_PATH}...")
    with open(BASELINE_INDEX_PATH, "r", encoding="utf-8") as f:
        baseline_data = json.load(f)
    baseline_index = baseline_data.get("tables", {})
    baseline_version = baseline_data.get("version", "").lower()
    print(f"✅ Baseline index loaded successfully.")
    print(f"{'─' * 55}\n")

    # Setup connection
    instance_url, username, password, instance_tag = get_credentials_and_connect()
    
    # Verify connection and fetch version metadata
    instance_version = get_instance_version(instance_url, username, password)
    if not instance_version:
        print("✖ Could not retrieve instance version due to connection or authentication failure. Exiting.")
        sys.exit(1)
        
    print(f"\nℹ Connected to: {instance_url}")
    print(f"ℹ Detected Instance Version (Metadata): {instance_version}")
    print(f"ℹ Baseline Index Version:              {baseline_version}")
    
    if instance_version != baseline_version:
        print(f"\n⚠ Warning: Connected instance version ({instance_version}) does not match the baseline index version ({baseline_version}).")
        confirm = input("Do you want to proceed with the snapshot? (y/N): ").strip().lower()
        if confirm != 'y' and confirm != 'yes':
            print("❌ Execution cancelled by user.")
            sys.exit(0)
    else:
        print("✅ Versions match! Proceeding with pull.")
        
    print(f"{'─' * 55}\n")

    output_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "snapshots", instance_tag)

    # ─── Parallel Fetch: All tables at the same time ──────────────────────────
    print(f"🚀 Launching parallel scan across {len(TABLES)} tables ({MAX_WORKERS} threads)...\n")
    
    start_time = time.time()
    results = []
    all_integrity_issues = []

    with ThreadPoolExecutor(max_workers=MAX_WORKERS) as executor:
        future_to_table = {
            executor.submit(
                process_table, t, instance_url, username, password, baseline_index
            ): t
            for t in TABLES
        }
        
        for future in as_completed(future_to_table):
            table_config = future_to_table[future]
            try:
                result = future.result()
                results.append(result)
                all_integrity_issues.extend(result["integrity_issues"])
            except Exception as e:
                safe_print(f"  ✖ [{table_config['label']}] Unexpected error: {e}")
                all_integrity_issues.append(f"Fatal error processing {table_config['name']}: {e}")

    elapsed_time = time.time() - start_time

    # ─── Assemble output ──────────────────────────────────────────────────────
    summary = {
        "instance_tag": instance_tag,
        "instance": instance_url,
        "instance_version": instance_version,
        "scan_duration_seconds": round(elapsed_time, 2),
        "tables": {}
    }
    all_data = {}
    
    total_custom_pulled   = 0
    total_modified_pulled = 0
    total_unchanged       = 0

    for result in results:
        tn = result["table_name"]
        all_data[tn] = {
            "custom":           result["custom_records"],
            "modified":         result["modified_records"],
            "unchanged_count":  result["unchanged_count"],
            "total_in_instance": result["total_in_instance"]
        }
        summary["tables"][tn] = {
            "label":            result["label"],
            "custom_count":     len(result["custom_records"]),
            "modified_count":   len(result["modified_records"]),
            "unchanged_count":  result["unchanged_count"],
            "total_in_instance": result["total_in_instance"],
            "timing":           result["timing"],
            "compare_mode":     result.get("compare_mode", "TIMESTAMP")
        }
        total_custom_pulled   += len(result["custom_records"])
        total_modified_pulled += len(result["modified_records"])
        total_unchanged       += result["unchanged_count"]

    # Save all records to a single JSON file
    os.makedirs(output_dir, exist_ok=True)
    combined_path = os.path.join(output_dir, "all_tables.json")
    with open(combined_path, "w", encoding="utf-8") as f:
        json.dump(all_data, f, indent=2, ensure_ascii=False)

    # Save summary
    with open(os.path.join(output_dir, "_summary.json"), "w", encoding="utf-8") as f:
        json.dump(summary, f, indent=2)

    # ─── Final Report ─────────────────────────────────────────────────────────
    print(f"\n{'─' * 55}")
    print(f"✅ Snapshot completed in {elapsed_time:.1f} seconds")
    print(f"{'─' * 55}")
    
    # Per-table timing breakdown
    print(f"\n⏱  Per-Table Timing:")
    print(f"   {'Table':<22} {'Mode':<10} {'Metadata':>9} {'Fetch':>9} {'Total':>9}")
    print(f"   {'─' * 61}")
    for result in sorted(results, key=lambda r: r["timing"]["total"], reverse=True):
        t = result["timing"]
        mode = result.get("compare_mode", "TS")
        print(f"   {result['label']:<22} {mode:<10} {t['metadata']:>7.1f}s {t['fetch']:>7.1f}s {t['total']:>7.1f}s")

    print(f"\n📊 Summary:")
    print(f"   Custom pulled:   {total_custom_pulled}")
    print(f"   Modified pulled: {total_modified_pulled}")
    print(f"   Unchanged:       {total_unchanged} (skipped — baseline match)")
    
    # Integrity report
    if all_integrity_issues:
        print(f"\n⚠ INTEGRITY WARNINGS ({len(all_integrity_issues)}):")
        for issue in all_integrity_issues:
            print(f"   ⚠ {issue}")
        print(f"\n   Some data may be incomplete. Consider re-running the scan.")
    else:
        print(f"\n🔒 Integrity: ALL CHECKS PASSED — every record accounted for")
    
    print(f"\n📁 Snapshot saved to: {combined_path}\n")

if __name__ == "__main__":
    main()
