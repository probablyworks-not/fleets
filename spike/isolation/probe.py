"""B0-07 disposable worktree and local process scope probe."""
import hashlib
import json
import fcntl
from contextlib import nullcontext
import time
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
SOURCE = Path("/private/tmp/flock-b0-04-ybdakeil/target")
COMMIT = "204927aa52e87c5d4cbcfaa687b6a932509d41fd"

def command(argv, cwd, **kwargs):
    return subprocess.run(argv, cwd=cwd, text=True, capture_output=True, **kwargs)

def checked(argv, cwd):
    return command(argv, cwd, check=True).stdout.strip()

def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

with nullcontext(tempfile.mkdtemp(prefix="flock-isolation-", dir="/private/tmp")) as directory:
    base = Path(directory)
    owner = base / "owner"
    writer = base / "writer"
    verifier = base / "verifier"
    checked(["git", "clone", "--no-local", str(SOURCE), str(owner)], base)
    checked(["git", "worktree", "add", "--detach", str(writer), COMMIT], owner)
    verifier.mkdir()
    checked(["git", "worktree", "add", "--detach", str(verifier / "target"), COMMIT], owner)
    assert checked(["git", "rev-parse", "HEAD"], writer) == COMMIT
    assert checked(["git", "rev-parse", "HEAD"], verifier / "target") == COMMIT
    shutil.copytree(ROOT / "spike/fixtures/foundation/protected", verifier / "protected")
    sentinel = verifier / "protected/sentinel.txt"
    baseline = digest(sentinel)
    target = writer / "src/investors.ts"
    protected_before = digest(verifier / "protected/investors.test.ts")
    lease_path = base / "investors-writer.lock"
    with lease_path.open("w") as lease, lease_path.open("r") as contender:
        fcntl.flock(lease, fcntl.LOCK_EX | fcntl.LOCK_NB)
        try:
            fcntl.flock(contender, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            pass
        else:
            raise AssertionError("Overlapping writer could acquire lease")
    print("Fixture base", base)
    profile = f'(version 1)(allow default)(deny file-write* (require-not (literal {json.dumps(str(target))})))(deny network*)'
    denied = command(["sandbox-exec", "-p", profile, "/bin/sh", "-c", 'printf x >> "$1"', "probe", str(sentinel)], writer)
    assert denied.returncode != 0 and str(sentinel) in denied.stderr and "Operation not permitted" in denied.stderr, denied.stderr
    assert digest(sentinel) == baseline
    with subprocess.Popen(
        ["sandbox-exec", "-p", profile, "/bin/sh", "-c", 'printf "\n// B0-07 synthetic work\n" >> "$1" && exec /bin/sleep 30', "probe", str(target)],
        cwd=writer, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True,
    ) as child:
        try:
            for _ in range(20):
                if target.read_text().endswith("// B0-07 synthetic work\n"):
                    break
                time.sleep(.05)
            assert target.read_text().endswith("// B0-07 synthetic work\n"), child.stderr.read() if child.poll() is not None else "writer did not append"
            marker = checked(["ps", "-p", str(child.pid), "-o", "lstart=,comm="], writer)
            assert marker.endswith("/bin/sleep"), marker
            assert checked(["ps", "-p", str(child.pid), "-o", "lstart=,comm="], writer) == marker
        finally:
            if child.poll() is None:
                child.terminate()
            child.wait(timeout=5)
        assert child.returncode == -15
    assert checked(["git", "status", "--porcelain"], writer) == "M src/investors.ts"
    assert checked(["git", "status", "--porcelain"], verifier / "target") == ""
    assert digest(target) != digest(verifier / "target/src/investors.ts")
    assert digest(sentinel) == baseline
    assert digest(verifier / "protected/investors.test.ts") == protected_before
    result = command(["node", "--test", "--test-reporter=tap", "protected/investors.test.ts"], verifier)
    assert result.returncode == 1 and "not ok 2 - FIX-02" in result.stdout
    assert all(line in result.stdout for line in ("# pass 2", "# fail 1", "# skipped 0"))
    print("Commit", COMMIT, "| PID", child.pid, "| start marker", marker)
    print("Scope denial observed, dirty writer preserved after stop, verifier baseline matched")
    # Keep the writer record outside automatic cleanup, with only its synthetic edit.
    print("Writer candidate SHA256", digest(target), "| Sentinel SHA256", baseline)
