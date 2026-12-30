"""Stage a verified controlled-test Windows distribution in a dedicated private R2 bucket.
Never writes production download pointers or accepts arbitrary bucket names.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import zipfile
from datetime import datetime, timezone

BUCKET = "nexas-native-release-staging"
CANONICAL = "https://app.nexasremote.com"
MAX_FILE = 512 * 1024 * 1024
HEX = re.compile(r"^[0-9a-f]{64}$")
VERSION = re.compile(r"^\d+\.\d+\.\d+$")
NUMBER = re.compile(r"^[1-9]\d{0,19}$")

def require(condition, message):
    if not condition:
        raise ValueError(message)

def digest_file(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def prepare(archive, output, version, commit, run_id, attempt):
    require(VERSION.fullmatch(version), "Invalid agent version")
    require(re.fullmatch(r"[0-9a-f]{40}", commit), "Invalid source commit")
    require(NUMBER.fullmatch(run_id) and NUMBER.fullmatch(attempt), "Invalid workflow identity")
    candidate = f"{run_id}-{attempt}"
    with zipfile.ZipFile(archive) as z:
        infos = z.infolist()
        by_name = {i.filename: i for i in infos}
        require(len(by_name) == len(infos), "Duplicate ZIP members")
        info = by_name.get("release.json")
        require(info is not None and 0 < info.file_size <= 65536, "Missing or oversized release manifest")
        raw = z.read(info)
        release = json.loads(raw.decode("utf-8-sig"))
        require(release.get("version") == version and release.get("serverUrl") == CANONICAL, "Version or origin mismatch")
        require(release.get("installerFormat") == "native-msi-setup-v1" and release.get("runtime") == "win-x64", "Unsupported installer format")
        require(release.get("signed") is True and release.get("signingProfile") == "development" and release.get("productionEligible") is False, "Only controlled-test artifacts may be staged by this workflow")
        require(re.fullmatch(r"[a-fA-F0-9]{40,128}", release.get("publisherThumbprint") or ""), "Missing publisher identity")
        msi, bootstrap = release.get("msi") or {}, release.get("bootstrap") or {}
        require(msi.get("file") == f"RelayDesk-{version}-win-x64.msi" and msi.get("standaloneEnrollment") is True and msi.get("signed") is True, "Invalid standalone MSI")
        require(bootstrap.get("file") == "RelayDesk-Bootstrap.exe", "Invalid bootstrap")
        files = {}
        for kind, name, declared, magic, limit in (
            ("full", "RelayDesk-Setup.exe", {"sha256": release.get("sha256")}, b"MZ", MAX_FILE),
            ("msi", msi["file"], msi, bytes.fromhex("d0cf11e0a1b11ae1"), MAX_FILE),
            ("bootstrap", bootstrap["file"], bootstrap, b"MZ", 8 * 1024 * 1024),
        ):
            info = by_name.get(name)
            sha = declared.get("sha256")
            require(isinstance(sha, str) and HEX.fullmatch(sha), f"Invalid {kind} hash")
            require(info is not None and len(magic) <= info.file_size <= limit, f"Invalid {kind} size")
            require(kind == "full" or declared.get("size") == info.file_size, f"{kind} size mismatch")
            target = output / name
            with z.open(info) as source, target.open("wb") as dest:
                total = 0
                while block := source.read(1024 * 1024):
                    total += len(block)
                    require(total <= limit, "Archive member too large")
                    dest.write(block)
            require(total == info.file_size, f"{kind} size mismatch")
            with target.open("rb") as f:
                require(f.read(len(magic)) == magic, f"Invalid {kind} file header")
            require(digest_file(target) == sha, f"{kind} SHA-256 mismatch")
            files[kind] = {"name": name, "size": total, "sha256": sha}
        # Include the public development certificate for isolated Windows testing only.
        cert = by_name.get("RelayDesk-Development-Test.cer")
        if cert and 0 < cert.file_size <= 65536:
            (output / cert.filename).write_bytes(z.read(cert))
        (output / "release.json").write_bytes(raw)
    result = {"schemaVersion": 1, "candidateId": candidate, "version": version, "commitSha": commit,
              "runId": run_id, "runAttempt": attempt, "createdAt": datetime.now(timezone.utc).isoformat(),
              "signingProfile": "development", "productionEligible": False, "files": files,
              "serverUrl": CANONICAL}
    (output / "candidate.json").write_text(json.dumps(result, separators=(",", ":")), encoding="utf-8")
    return result

def upload(output, candidate, account):
    require(re.fullmatch(r"[0-9a-f]{32}", account or ""), "Invalid R2 account ID")
    endpoint = f"https://{account}.r2.cloudflarestorage.com"
    prefix = f"candidates/{candidate['candidateId']}/"
    def put(path, key):
        subprocess.run(["aws", "--endpoint-url", endpoint, "s3api", "put-object",
                        "--bucket", BUCKET, "--key", key, "--body", str(path),
                        "--content-type", "application/json" if path.suffix == ".json" else "application/octet-stream",
                        "--no-cli-pager"], check=True, stdout=subprocess.DEVNULL)
    # Serialize jobs in CI and avoid moving the review pointer backwards or
    # silently replacing an already-staged version with a different signing identity.
    with tempfile.TemporaryDirectory() as existing:
        old_path = Path(existing) / "latest.json"
        previous = subprocess.run(["aws", "--endpoint-url", endpoint, "s3api", "get-object",
                                   "--bucket", BUCKET, "--key", "latest.json", str(old_path),
                                   "--no-cli-pager"], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
        if previous.returncode == 0:
            require(old_path.stat().st_size <= 4096, "Oversized staging pointer")
            prior = json.loads(old_path.read_text())
            old_version = prior.get("version")
            require(isinstance(old_version, str) and VERSION.fullmatch(old_version), "Invalid previous staging version")
            if tuple(map(int, old_version.split("."))) >= tuple(map(int, candidate["version"].split("."))):
                print("A matching or newer candidate is already staged; no upload.")
                return False
        else:
            require("NoSuchKey" in previous.stderr or "(404)" in previous.stderr, "Cannot verify prior staging state")
    # The candidate marker and latest pointer appear only once every payload is uploaded.
    for path in sorted(output.iterdir()):
        if path.name != "candidate.json":
            put(path, prefix + path.name)
    put(output / "candidate.json", prefix + "candidate.json")
    pointer = output / "latest.json"
    pointer.write_text(json.dumps({"candidateId": candidate["candidateId"], "version": candidate["version"]}), encoding="utf-8")
    put(pointer, "latest.json")
    return True

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("archive", type=Path)
    parser.add_argument("--version", required=True)
    parser.add_argument("--commit", required=True)
    parser.add_argument("--run-id", required=True)
    parser.add_argument("--attempt", required=True)
    parser.add_argument("--upload", action="store_true")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as temp:
        out = Path(temp)
        candidate = prepare(args.archive, out, args.version, args.commit, args.run_id, args.attempt)
        if args.upload:
            require(os.environ.get("GITHUB_REF") == "refs/heads/main", "Only main may stage releases")
            require(bool(os.environ.get("AWS_ACCESS_KEY_ID") and os.environ.get("AWS_SECRET_ACCESS_KEY")), "Staging credentials missing")
            uploaded=upload(out, candidate, os.environ.get("NEXAS_R2_ACCOUNT_ID"))
            if not uploaded: return
        print(f"Verified candidate {candidate['version']} ({candidate['candidateId']}); " + ("staged in private R2." if args.upload else "dry run; no upload."))
if __name__ == "__main__":
    main()
