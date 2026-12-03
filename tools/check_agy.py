"""Design-stage check for OQ-3 and OQ-9 in docs/REQUIREMENTS.md.

Run on the PC that will host the bot:  python tools/check_agy.py
Uses harmless prompts in an empty temp folder. Never skips permissions.
If agy's non-interactive flag is not -p (see `agy --help`), use --flag=<flag>.
"""
import argparse
import shutil
import subprocess
import sys
import tempfile
import time

SHORT_LIMIT = 10  # seconds, from AC-FR-14.1 / AC-FR-18.2

BASIC = "Do not use any tools. Reply with one line only: the word PISOM, a hyphen, the result of 7*6, a hyphen, then the word ส้ม"
LONG = "Do not use any tools. Write a 1200-word story about an orange farm."
TRIGGER = 'Do not use any tools. In the message "ส้มตำเผ็ดไหม", is "ส้ม" the name of a chat bot being called? Reply only YES or NO.'


def start(cmd, cwd):
    return subprocess.Popen(cmd, cwd=cwd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                            stderr=subprocess.PIPE, encoding="utf-8", errors="replace")


def finish(proc, timeout):
    """Return (exit code or None on timeout, stdout, stderr)."""
    try:
        out, err = proc.communicate(timeout=timeout)
        return proc.returncode, out.strip(), err.strip()
    except subprocess.TimeoutExpired:
        if sys.platform == "win32":  # also stops child processes
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(proc.pid)], capture_output=True)
        else:
            proc.kill()
        out, err = proc.communicate()
        return None, out.strip(), err.strip()


def report(name, ok, detail):
    print(f"[{'PASS' if ok else 'FAIL'}] {name}: {detail}")
    return ok


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser()
    ap.add_argument("--agy", default="agy", help="agy command or full path")
    ap.add_argument("--flag", default="-p", help="flag for a single non-interactive prompt")
    ap.add_argument("--timeout", type=int, default=180)
    a = ap.parse_args()

    exe = shutil.which(a.agy)
    if not exe:
        print("[FAIL] agy not found. Install it, open a new terminal and try again.")
        return 1

    def cmd(prompt):
        return [exe, a.flag, prompt]

    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as cwd:
        code, out, err = finish(start([exe, "--version"], cwd), 30)
        print(f"agy version: {out or err or 'no output'} (exit {code})")

        t = time.monotonic()
        code, out, err = finish(start(cmd(BASIC), cwd), a.timeout)
        ok = report("OQ-3 output through a pipe", code == 0 and "PISOM-42-ส้ม" in out,
                    f"exit {code}, {time.monotonic() - t:.1f}s, stdout={out[:200]!r}")
        if not ok:
            print(f"stderr: {err[:500]}")
            print("Skipping OQ-9 until this passes. Check the flag with: agy --help")
            return 1

        long_job = start(cmd(LONG), cwd)
        time.sleep(2)
        t = time.monotonic()
        code, out, err = finish(start(cmd(TRIGGER), cwd), a.timeout)
        took = time.monotonic() - t
        overlapped = long_job.poll() is None
        lcode, lout, lerr = finish(long_job, a.timeout)

        answer = report("OQ-9 trigger check answer", code == 0 and out.strip(" .\n").upper() == "NO",
                        f"exit {code}, stdout={out[:200]!r}")
        fast = report("OQ-9 trigger check speed", code == 0 and took <= SHORT_LIMIT,
                      f"{took:.1f}s (limit {SHORT_LIMIT}s)")
        both = report("OQ-9 two agy at once", overlapped and lcode == 0 and len(lout) > 500,
                      f"overlapped={overlapped}, long job exit {lcode}, {len(lout)} characters")
        if not overlapped:
            print("The long job ended before the trigger check did, so overlap was not proven. Run again.")
        for name, e, c in (("trigger", err, code), ("long job", lerr, lcode)):
            if c != 0:
                print(f"{name} stderr: {e[:500]}")
        return 0 if answer and fast and both else 1


if __name__ == "__main__":
    sys.exit(main())
