#!/usr/bin/env python3
"""Build and exercise an isolated macOS application, using real native windows."""
import json
import os
import plistlib
import shutil
import subprocess
import tempfile
import time
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def run(*args, **kwargs):
    return subprocess.run(args, check=True, timeout=kwargs.pop("timeout", 120), **kwargs)


def output(*args):
    return run(*args, capture_output=True, text=True).stdout.strip()


def check_sdk(exe):
    fields = dict(line.split() for line in output("xcrun", "vtool", "-show-build", exe).splitlines()
                  if line.strip().startswith(("sdk ", "minos ")))
    sdk = output("xcrun", "--sdk", "macosx", "--show-sdk-version")
    assert fields["sdk"].split(".")[:2] == sdk.split(".")[:2], (fields, sdk)
    assert fields["minos"] == "13.0", fields


class AppTest:
    def __init__(self, temp):
        self.temp = temp
        self.id = "com.gnote.regression.t" + uuid.uuid4().hex
        self.bundle = temp / "GNote.app"
        self.notes = temp / "Notes"
        self.notes.mkdir()
        self.launch = None

    def prepare(self):
        # Build the working or staged sources without touching dist/GNote.app.
        project = self.temp / "project"
        project.mkdir()
        # Reuse only the compiler cache. Every run still rebuilds the executable.
        cache = Path(os.environ.get("CLANG_MODULE_CACHE_PATH", ROOT / ".build/module-cache")).resolve()
        cache.mkdir(parents=True, exist_ok=True)
        for name in ("Sources", "Resources", "scripts", "updates"):
            shutil.copytree(ROOT / name, project / name)
        for name in ("Package.swift", "Package.resolved", "version.json"):
            shutil.copy2(ROOT / name, project / name)
        env = dict(os.environ, AD_HOC_RELEASE="1", PREVIEW="0", CLANG_MODULE_CACHE_PATH=str(cache))
        # Exercise the default release path that previously linked the legacy SDK.
        env.pop("SPARKLE_SDK", None)
        # Only this copy gets the observer. Run after normal launch and restoration.
        shutil.copy2(ROOT / "tests/app-ui.swift", project / "Sources/GNote/AppRegression.swift")
        main = project / "Sources/GNote/main.swift"
        source = main.read_text()
        entry = "app.run()"
        if source.count(entry) != 1:
            raise RuntimeError("Cannot locate the test launch point")
        main.write_text(source.replace(entry, "startRegressionTests()\n" + entry))
        run("bash", project / "scripts/build.sh", env=env, timeout=300)
        self.built = project / "dist/GNote.app"
        exe = self.built / "Contents/MacOS/GNote"
        check_sdk(exe)
        run("defaults", "write", self.id, "notesFolder", "-string", self.notes)
        run("defaults", "write", self.id, "NSCloseAlwaysConfirmsChanges", "-bool", "true")
        print("PASS packaged executable uses the current macOS UI SDK", flush=True)

    def install(self, generation):
        if self.bundle.exists():
            shutil.rmtree(self.bundle)
        run("ditto", self.built, self.bundle)
        info = self.bundle / "Contents/Info.plist"
        plist = plistlib.loads(info.read_bytes())
        # Two build numbers on the same path and defaults domain model a local update.
        plist.update(CFBundleIdentifier=self.id, CFBundleVersion=str(generation),
                     CFBundleShortVersionString=f"1.0.{generation}", GNotePreview=True)
        plist["CFBundleDocumentTypes"][0]["LSHandlerRank"] = "None"
        info.write_bytes(plistlib.dumps(plist))
        run("codesign", "-fs", "-", self.bundle)

    def start(self, phase):
        result = self.temp / "result"
        result.unlink(missing_ok=True)
        (self.temp / "phase").write_text(phase)
        # Launch by exact path and keep the PID for bounded waits and cleanup.
        self.launch = subprocess.Popen([self.bundle / "Contents/MacOS/GNote"])
        deadline = time.monotonic() + 45
        while not result.exists():
            if self.launch.poll() is not None or time.monotonic() >= deadline:
                raise AssertionError(f"{phase}: test app exited or timed out")
            time.sleep(0.1)
        if result.read_text() != "PASS":
            raise AssertionError(f"{phase}: {result.read_text()}")

    def quit(self, saving=""):
        run("osascript", "-e", f'tell application id "{self.id}" to quit{saving}', timeout=25)
        self.launch.wait(timeout=15)

    def exercise(self):
        self.install(1)
        self.start("setup")
        (self.temp / "review-action").write_text("Cancel")
        cancelled = subprocess.run(["osascript", "-e", f'tell application id "{self.id}" to quit'],
                                   capture_output=True, text=True, timeout=25)
        assert (self.temp / "cancelled").exists() and self.launch.poll() is None, cancelled.stderr
        (self.temp / "review-action").write_text("Save")
        self.quit()
        assert (self.temp / "reviewed").exists(), "Quit bypassed the native Save sheet"
        self.install(2)
        self.start("updated")
        self.quit(" saving yes")
        self.start("reopened")
        self.quit()
        (self.notes / "Charlie.gnote").unlink()
        self.start("missing")
        self.quit()
        # Frozen 1.2.2 defaults format. Separate groups catch regressions that
        # flatten windows or select the first tab of every group during upgrade.
        paths = [self.notes / f"Legacy-{i}.gnote" for i in range(4)]
        for path in paths:
            path.write_text(path.stem)
        groups = [{"paths": [str(p) for p in paths[:2]], "selected": 1},
                  {"paths": [str(p) for p in paths[2:]], "selected": 0}]
        data = json.dumps({"groups": groups}).encode().hex()
        run("defaults", "write", self.id, "openDocumentSession", "-data", data)
        self.start("legacy")
        self.quit()
        print("PASS native toolbar, Settings, shortcut guide, first save and autosave")
        print("PASS update with Cancel and Save, closed and missing notes, legacy windows and selected tabs")

    def clean(self):
        if self.launch and self.launch.poll() is None:
            self.launch.kill()
            self.launch.wait(timeout=10)
        subprocess.run(["defaults", "delete", self.id], capture_output=True)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="GNote-regression-") as directory:
        test = AppTest(Path(directory))
        try:
            test.prepare()
            test.exercise()
        finally:
            test.clean()
